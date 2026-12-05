import { beforeEach, describe, expect, it } from 'vitest'
import { analyzeSentenceWithAutoRecovery } from '../../src/features/grammar/domain/analyzeSentenceWithAutoRecovery'
import { resetFocusedSubjectVerbRepairCache } from '../../src/features/grammar/domain/focusedSubjectVerbRepairService'
import type { LlmGrammarAnalysis } from '../../src/features/grammar/schemas/grammarAnalysis.schema'
import type {
  GenerateStructuredRequest,
  GenerateStructuredResult,
  HealthStatus,
  LLMProvider,
  ModelInfo,
} from '../../src/llm/types'
import { SAMPLE_SENTENCE, validAnalysisFixture, withSingleCoreFixture } from '../fixtures/validAnalysisFixture'

class StubProvider implements LLMProvider {
  callCount = 0
  private readonly responses: string[]

  constructor(responses: string[]) {
    this.responses = responses
  }

  async listModels(): Promise<ModelInfo[]> {
    return []
  }

  async healthCheck(): Promise<HealthStatus> {
    return { ok: true, message: 'ok' }
  }

  async generateStructured(_request: GenerateStructuredRequest): Promise<GenerateStructuredResult> {
    const rawText = this.responses[Math.min(this.callCount, this.responses.length - 1)]
    this.callCount += 1
    return { rawText, elapsedMs: 1 }
  }
}

function span(text: string, start: number, end: number) {
  return { text, start, end }
}

beforeEach(() => {
  resetFocusedSubjectVerbRepairCache()
})

describe('analyzeSentenceWithAutoRecovery — normal valid core', () => {
  it('makes exactly 1 GrammarAnalysis call and 0 forced-core calls, and does not run recovery', async () => {
    const provider = new StubProvider([JSON.stringify(validAnalysisFixture)])
    const phases: string[] = []
    const outcome = await analyzeSentenceWithAutoRecovery({
      provider,
      model: 'test-model',
      sentence: SAMPLE_SENTENCE,
      temperature: 0.1,
      onPhaseChange: (p) => phases.push(p),
    })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.recoveryUsed).toBe(false)
    expect(outcome.coreRepair).toEqual({ failureReason: 'NONE', strategy: 'none', status: 'not-needed' })
    expect(provider.callCount).toBe(1)
    expect(phases).toEqual(['analyzing'])
    expect(outcome.result.analysis.sentenceCore.verb?.text).toBe('indicate')
  })
})

// Phase 1 spec change (replaces "automatically recovers with exactly 1 forced-core call"):
// a null subject/verb is NOT evidence that the input is a complete sentence -- for a title or a
// noun phrase it is the CORRECT answer. The forced-core call (whose prompt asserts a confirmed
// complete sentence) is therefore never started automatically; the raw analysis is returned
// with coreRepair.status 'skipped'. A forced-core response queued on the stub proves it is
// never consumed, so a fabricated predicate such as "is used" can never be adopted.
describe('analyzeSentenceWithAutoRecovery — null subject/verb never auto-starts forced-core (Phase 1)', () => {
  const emptyCore = { subject: null, subjectHead: null, verb: null, indirectObject: null, object: null, complement: null }
  const fabricatedForcedCore = JSON.stringify({
    subject: span('Bayesian logistic regression', 0, 28),
    subjectHead: span('regression', 18, 28),
    predicateCores: [{ connector: null, verb: span('is used', -1, -1), indirectObject: null, object: null, complement: null }],
  })

  it('returns the raw analysis after exactly 1 call when the Qwen core has no subject and no verb', async () => {
    const provider = new StubProvider([JSON.stringify(withSingleCoreFixture(validAnalysisFixture, emptyCore)), fabricatedForcedCore])
    const phases: string[] = []
    const outcome = await analyzeSentenceWithAutoRecovery({
      provider,
      model: 'test-model',
      sentence: 'Adaptive spectral unmixing for automatic correction of land cover maps.',
      temperature: 0.1,
      onPhaseChange: (p) => phases.push(p),
    })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(provider.callCount).toBe(1)
    expect(phases).toEqual(['analyzing'])
    expect(outcome.recoveryUsed).toBe(false)
    expect(outcome.coreRepair).toEqual({ failureReason: 'NULL_SUBJECT', strategy: 'none', status: 'skipped' })
    expect(outcome.result.analysis.sentenceCore.subject).toBeNull()
    expect(outcome.result.analysis.sentenceCore.verb).toBeNull()
  })

  it('does not start forced-core for a null verb alone either', async () => {
    const provider = new StubProvider([
      JSON.stringify(withSingleCoreFixture(validAnalysisFixture, { ...emptyCore, subject: span('Data', 0, 4), subjectHead: span('Data', 0, 4) })),
      fabricatedForcedCore,
    ])
    const outcome = await analyzeSentenceWithAutoRecovery({ provider, model: 'test-model', sentence: 'Data preprocessing and feature extraction', temperature: 0.1 })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(provider.callCount).toBe(1)
    expect(outcome.coreRepair).toEqual({ failureReason: 'NULL_VERB', strategy: 'none', status: 'skipped' })
  })
})

describe('analyzeSentenceWithAutoRecovery — "The sensor recorded data." overlap auto-recovery (Prototype 2.3L: Focused Subject-Verb Repair, not forced-core)', () => {
  it('routes SUBJECT_VERB_OVERLAP to Focused Subject-Verb Repair and preserves the original object', async () => {
    const overlappingFixture: LlmGrammarAnalysis = withSingleCoreFixture(validAnalysisFixture, {
        subject: span('The sensor recorded data', 0, 25),
        subjectHead: span('sensor', 4, 10),
        verb: span('recorded', 11, 19),
        indirectObject: null,
        object: span('data', 20, 24),
        complement: null,
      })
    // Focused Subject-Verb Repair's schema is {subject, subjectHead, verb} ONLY — no
    // indirectObject/object/complement (item 9 of the 2.3L order), unlike forced-core's
    // full-core response shape.
    const focusedSvResponse = JSON.stringify({
      subject: 'The sensor',
      subjectHead: 'sensor',
      verb: 'recorded',
    })
    const provider = new StubProvider([JSON.stringify(overlappingFixture), focusedSvResponse])
    const phases: string[] = []
    const outcome = await analyzeSentenceWithAutoRecovery({
      provider,
      model: 'test-model',
      sentence: 'The sensor recorded data.',
      temperature: 0.1,
      onPhaseChange: (p) => phases.push(p),
    })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.recoveryUsed).toBe(true)
    expect(outcome.coreRepair).toEqual({ failureReason: 'SUBJECT_VERB_OVERLAP', strategy: 'focused-sv', status: 'repaired' })
    expect(provider.callCount).toBe(2)
    expect(phases).toEqual(['analyzing', 'repairingSubjectVerb'])
    const core = outcome.result.analysis.sentenceCore
    expect(core.subject?.text).toBe('The sensor')
    expect(core.verb?.text).toBe('recorded')
    expect(core.object?.text).toBe('data') // preserved from the raw core, never regenerated
    expect(core.pattern).toBe('SVO')
  })

  // Phase 1 spec change: a technical Focused S/V failure keeps the raw analysis instead of
  // failing the whole analysis (the Qwen core is never displayed as syntax, so failing would
  // only discard a valid Stanza result, vocabulary and translation). Still never cascades.
  it('does not cascade to forced-core and does not fail the analysis when Focused Subject-Verb Repair fails technically', async () => {
    const overlappingFixture: LlmGrammarAnalysis = withSingleCoreFixture(validAnalysisFixture, {
        subject: span('The sensor recorded data', 0, 25),
        subjectHead: span('sensor', 4, 10),
        verb: span('recorded', 11, 19),
        indirectObject: null,
        object: span('data', 20, 24),
        complement: null,
      })
    const provider = new StubProvider([JSON.stringify(overlappingFixture), 'not valid json', 'still not valid json'])
    const outcome = await analyzeSentenceWithAutoRecovery({
      provider,
      model: 'test-model',
      sentence: 'The sensor recorded data.',
      temperature: 0.1,
    })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.coreRepair).toEqual({ failureReason: 'SUBJECT_VERB_OVERLAP', strategy: 'focused-sv', status: 'failed' })
    expect(outcome.recoveryUsed).toBe(false)
    expect(outcome.result.analysis.sentenceCore.subject?.text).toBe('The sensor recorded data') // raw, unmodified
    // 1 GrammarAnalysis call + at most 1 repair attempt inside Focused S/V Repair itself
    // (MAX_REPAIR_ATTEMPTS=1) — never a further call cascading into forced-core.
    expect(provider.callCount).toBe(3)
  })
})

// Phase 1 spec change (replaces "triggers exactly 1 forced-core call"): SUBJECT_HEAD_OUTSIDE is
// also routed to no repair call; the broken Qwen core is kept only as debug data and is never
// displayed as syntax (Stanza is the sole syntax authority).
describe('analyzeSentenceWithAutoRecovery — subjectHead outside subject (Phase 1: no forced-core)', () => {
  it('makes no forced-core call when subjectHead is not contained within subject', async () => {
    const badContainmentFixture: LlmGrammarAnalysis = withSingleCoreFixture(validAnalysisFixture, {
        subject: span('sensor', 4, 10),
        subjectHead: span('The sensor recorded', 0, 20),
        verb: span('data', 21, 25),
        indirectObject: null,
        object: null,
        complement: null,
      })
    const forcedCoreResponse = JSON.stringify({
      subject: span('The sensor', 0, 10),
      subjectHead: span('sensor', 4, 10),
      predicateCores: [{ connector: null, verb: span('recorded', 11, 19), indirectObject: null, object: span('data', 20, 24), complement: null }],
    })
    const provider = new StubProvider([JSON.stringify(badContainmentFixture), forcedCoreResponse])
    const outcome = await analyzeSentenceWithAutoRecovery({
      provider,
      model: 'test-model',
      sentence: 'The sensor recorded data.',
      temperature: 0.1,
    })

    expect(provider.callCount).toBe(1)
    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.coreRepair).toEqual({ failureReason: 'SUBJECT_HEAD_OUTSIDE', strategy: 'none', status: 'skipped' })
  })
})

// Phase 1 spec change (replaces the three "forced-recovery failure" error-state tests): with no
// forced-core call there is no forced-core failure mode -- an empty Qwen core neither fails the
// analysis nor triggers a second LLM call, whatever a second response would have been.
describe('analyzeSentenceWithAutoRecovery — empty Qwen core with no forced-core (Phase 1)', () => {
  it('does not fail the analysis and makes no second call, even if a second call would throw', async () => {
    class ThrowsOnSecondCall implements LLMProvider {
      callCount = 0
      async listModels(): Promise<ModelInfo[]> {
        return []
      }
      async healthCheck(): Promise<HealthStatus> {
        return { ok: true, message: 'ok' }
      }
      async generateStructured(_request: GenerateStructuredRequest): Promise<GenerateStructuredResult> {
        this.callCount += 1
        if (this.callCount === 1) {
          return {
            rawText: JSON.stringify(withSingleCoreFixture(validAnalysisFixture,
              { subject: null, subjectHead: null, verb: null, indirectObject: null, object: null, complement: null })),
            elapsedMs: 1,
          }
        }
        throw new Error('network unreachable')
      }
    }
    const provider = new ThrowsOnSecondCall()
    const outcome = await analyzeSentenceWithAutoRecovery({
      provider,
      model: 'test-model',
      sentence: 'Data was recorded.',
      temperature: 0.1,
    })

    expect(outcome.success).toBe(true)
    expect(provider.callCount).toBe(1)
  })
})
