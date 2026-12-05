import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/grammar/domain/stanzaSyntaxClient.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/grammar/domain/stanzaSyntaxClient.ts')>(
    '../../src/features/grammar/domain/stanzaSyntaxClient.ts',
  )
  return { ...actual, fetchStanzaAnalysis: vi.fn() }
})

import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import { resetSyntaxAuthorityCache } from '../../src/features/grammar/domain/analyzeSyntaxAuthority.ts'
import {
  analyzeSentenceWithSyntaxAuthority,
  resetSentenceAnalysisCache,
} from '../../src/features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts'
import { resetFocusedSubjectVerbRepairCache } from '../../src/features/grammar/domain/focusedSubjectVerbRepairService.ts'
import type {
  GenerateStructuredRequest,
  GenerateStructuredResult,
  HealthStatus,
  LLMProvider,
  ModelInfo,
} from '../../src/llm/types.ts'

/**
 * Phase 1 safety policy of the top-level pipeline:
 * - Qwen's S/V/O/C is never adopted as displayed syntax (no 'legacy-qwen-fallback');
 * - "no main-clause predicate" and "syntax service unavailable" are distinct statuses;
 * - a null Qwen subject/verb never starts the complete-sentence forced-core call;
 * - a transient service outage is never cached.
 */

const mockedFetch = vi.mocked(fetchStanzaAnalysis)

const TITLE = 'Bayesian logistic regression for risk models.'
const TITLE_TOKENS = [
  { id: 1, text: 'Bayesian', lemma: 'Bayesian', upos: 'ADJ', head: 3, deprel: 'amod', start: 0, end: 8 },
  { id: 2, text: 'logistic', lemma: 'logistic', upos: 'ADJ', head: 3, deprel: 'amod', start: 9, end: 17 },
  { id: 3, text: 'regression', lemma: 'regression', upos: 'NOUN', head: 0, deprel: 'root', start: 18, end: 28 },
  { id: 4, text: 'for', lemma: 'for', upos: 'ADP', head: 6, deprel: 'case', start: 29, end: 32 },
  { id: 5, text: 'risk', lemma: 'risk', upos: 'NOUN', head: 6, deprel: 'compound', start: 33, end: 37 },
  { id: 6, text: 'models', lemma: 'model', upos: 'NOUN', head: 3, deprel: 'nmod', start: 38, end: 44 },
  { id: 7, text: '.', lemma: '.', upos: 'PUNCT', head: 3, deprel: 'punct', start: 44, end: 45 },
]

const SENTENCE = 'It works.'
const SENTENCE_TOKENS = [
  { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
  { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8 },
  { id: 3, text: '.', lemma: '.', upos: 'PUNCT', head: 2, deprel: 'punct', start: 8, end: 9 },
]

function analysisJson(core: { subject: unknown; subjectHead: unknown; verb: unknown }) {
  return JSON.stringify({
    sentenceCoreSet: {
      subject: core.subject,
      subjectHead: core.subjectHead,
      predicateCores: [{ connector: null, verb: core.verb, indirectObject: null, object: null, complement: null }],
    },
    modifiers: [], clauses: [], phrases: [],
    vocabulary: [{ word: 'regression', contextualMeaning: '回帰', partOfSpeech: 'noun' }],
    confidence: 0.9, uncertainties: [], needsMoreContext: false, referenceTranslation: '参考訳',
  })
}

/** Routes by callLabel; a forced-core call would hand back a fabricated "is used" predicate. */
class RecordingProvider implements LLMProvider {
  labels: string[] = []
  private readonly grammarResponse: string
  constructor(grammarResponse: string) {
    this.grammarResponse = grammarResponse
  }
  async listModels(): Promise<ModelInfo[]> { return [] }
  async healthCheck(): Promise<HealthStatus> { return { ok: true, message: 'ok' } }
  async generateStructured(request: GenerateStructuredRequest): Promise<GenerateStructuredResult> {
    this.labels.push(request.callLabel ?? '')
    if ((request.callLabel ?? '').startsWith('forced-core')) {
      return {
        rawText: JSON.stringify({
          subject: { text: 'Bayesian logistic regression', start: 0, end: 28 },
          subjectHead: { text: 'regression', start: 18, end: 28 },
          predicateCores: [{ connector: null, verb: { text: 'is used', start: -1, end: -1 }, indirectObject: null, object: null, complement: null }],
        }),
        elapsedMs: 1,
      }
    }
    return { rawText: this.grammarResponse, elapsedMs: 1 }
  }
}

beforeEach(() => {
  resetSentenceAnalysisCache()
  resetSyntaxAuthorityCache()
  resetFocusedSubjectVerbRepairCache()
  mockedFetch.mockReset()
})

describe('Phase 1: paper title (no main-clause predicate)', () => {
  it('reports no-main-predicate, exposes an EMPTY effective core, and never calls forced-core', async () => {
    mockedFetch.mockResolvedValue({ tokens: TITLE_TOKENS })
    const provider = new RecordingProvider(analysisJson({ subject: null, subjectHead: null, verb: null }))
    const outcome = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: TITLE, temperature: 0.1 })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    const { syntaxAuthority, effectiveCore, effectiveCoreSet, stanzaTokens } = outcome.result
    expect(syntaxAuthority.source).toBe('stanza')
    expect(syntaxAuthority.status).toBe('no-main-predicate')
    expect(effectiveCoreSet.predicateCores).toEqual([])
    expect(effectiveCore.subject).toBeNull()
    expect(effectiveCore.verb).toBeNull()
    expect(stanzaTokens).toEqual(TITLE_TOKENS)
    expect(provider.labels.some((l) => l.startsWith('forced-core'))).toBe(false)
    // syntax-independent results stay available
    expect(outcome.result.analysis.vocabulary).toHaveLength(1)
    expect(outcome.result.analysis.referenceTranslation).toBe('参考訳')
  })
})

describe('Phase 1: no Qwen syntax fallback', () => {
  it('when the syntax service is unavailable, a complete Qwen core is NOT adopted as the effective core', async () => {
    mockedFetch.mockRejectedValue(new StanzaSyntaxUnavailableError('Stanza syntax service is unreachable'))
    const provider = new RecordingProvider(analysisJson({
      subject: { text: 'It', start: 0, end: 2 },
      subjectHead: { text: 'It', start: 0, end: 2 },
      verb: { text: 'works', start: 3, end: 8 },
    }))
    const outcome = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: SENTENCE, temperature: 0.1 })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.result.syntaxAuthority).toMatchObject({ source: 'unavailable', status: 'service-unavailable' })
    expect(outcome.result.effectiveCoreSet.predicateCores).toEqual([])
    expect(outcome.result.effectiveCore.verb).toBeNull()
    expect(outcome.result.stanzaTokens).toBeNull()
    // Qwen's own core remains only as debug data
    expect(outcome.result.rawCore.verb?.text).toBe('works')
  })

  it('a successful Stanza parse is the effective core even when the Qwen core is empty', async () => {
    mockedFetch.mockResolvedValue({ tokens: SENTENCE_TOKENS })
    const provider = new RecordingProvider(analysisJson({ subject: null, subjectHead: null, verb: null }))
    const outcome = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: SENTENCE, temperature: 0.1 })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.result.syntaxAuthority.status).toBe('ok')
    expect(outcome.result.effectiveCore.subject?.text).toBe('It')
    expect(outcome.result.effectiveCore.verb?.text).toBe('works')
    expect(provider.labels.some((l) => l.startsWith('forced-core'))).toBe(false)
  })
})

describe('Phase 1: cache never sticks to a transient syntax-service outage', () => {
  it('re-runs after a service-unavailable result, and then serves the recovered parse', async () => {
    const provider = new RecordingProvider(analysisJson({
      subject: { text: 'It', start: 0, end: 2 }, subjectHead: { text: 'It', start: 0, end: 2 }, verb: { text: 'works', start: 3, end: 8 },
    }))
    mockedFetch.mockRejectedValueOnce(new StanzaSyntaxUnavailableError('temporarily down'))
    const first = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: SENTENCE, temperature: 0.1 })
    expect(first.success && first.result.syntaxAuthority.status).toBe('service-unavailable')

    mockedFetch.mockResolvedValueOnce({ tokens: SENTENCE_TOKENS })
    const second = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: SENTENCE, temperature: 0.1 })
    expect(second.success && second.result.syntaxAuthority.status).toBe('ok')
    expect(second.success && second.result.effectiveCore.verb?.text).toBe('works')
  })

  it('caches a no-main-predicate result (deterministic) for a repeat selection', async () => {
    mockedFetch.mockResolvedValue({ tokens: TITLE_TOKENS })
    const provider = new RecordingProvider(analysisJson({ subject: null, subjectHead: null, verb: null }))
    await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: TITLE, temperature: 0.1 })
    const callsAfterFirst = provider.labels.length
    await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: TITLE, temperature: 0.1 })
    expect(provider.labels.length).toBe(callsAfterFirst)
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })
})

describe('Phase 1: grounding invariants gate the Stanza core', () => {
  it('a core whose verb lands inside a word is withheld as validation-failed, never partially shown', async () => {
    // Deliberately inconsistent tokens: the verb token's offsets point INSIDE "revision".
    const text = 'The revision works.'
    mockedFetch.mockResolvedValue({
      tokens: [
        { id: 1, text: 'The', lemma: 'the', upos: 'DET', head: 2, deprel: 'det', start: 0, end: 3 },
        { id: 2, text: 'revision', lemma: 'revision', upos: 'NOUN', head: 3, deprel: 'nsubj', start: 4, end: 12 },
        { id: 3, text: 'is', lemma: 'be', upos: 'AUX', head: 0, deprel: 'root', start: 7, end: 9 },
      ],
    })
    const provider = new RecordingProvider(analysisJson({ subject: null, subjectHead: null, verb: null }))
    const outcome = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: text, temperature: 0.1 })

    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.result.syntaxAuthority.status).toBe('validation-failed')
    expect(outcome.result.syntaxAuthority.rejectedElements.length).toBeGreaterThan(0)
    expect(outcome.result.effectiveCore.verb).toBeNull()
    expect(outcome.result.effectiveCore.pattern).toBe('other')
  })
})
