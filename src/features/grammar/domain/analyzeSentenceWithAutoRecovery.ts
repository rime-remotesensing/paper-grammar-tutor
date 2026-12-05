import type { LLMProvider } from '../../../llm/types.ts'
import { analyzeSentence, type AnalyzeSentenceResult } from './GrammarAnalyzer.ts'
import { classifySentenceCoreFailure, type SentenceCoreFailureReason } from './sentenceCoreFailureReason.ts'
import { getFocusedSubjectVerbRepair } from './focusedSubjectVerbRepairService.ts'
import { mergeFocusedSubjectVerbRepair } from './mergeFocusedSubjectVerbRepair.ts'
import { projectPrimaryCore, replacePrimaryCoreFromRepair } from './sentenceCoreSet.ts'

/** 'confirmingCore' is no longer emitted (automatic forced-core recovery was removed in
 * Phase 1); it stays in the union only so existing phase-label consumers keep compiling. */
export type AnalyzeWithAutoRecoveryPhase = 'analyzing' | 'confirmingCore' | 'repairingSubjectVerb'

export type CoreRepairStrategy = 'none' | 'focused-sv'

export interface CoreRepairMeta {
  failureReason: SentenceCoreFailureReason
  strategy: CoreRepairStrategy
  /** 'skipped': the Qwen core is incomplete but no repair is attempted (Phase 1: a null
   * subject/verb is NOT evidence that the input is a complete sentence). 'failed': a focused
   * repair was attempted and failed technically; the raw core is kept and the analysis
   * continues (the Qwen core is never displayed as syntax, so this is not fatal). */
  status: 'not-needed' | 'repaired' | 'skipped' | 'failed'
}

export type AnalyzeWithAutoRecoveryOutcome =
  | { success: true; result: AnalyzeSentenceResult; recoveryUsed: boolean; coreRepair: CoreRepairMeta }
  | { success: false; error: string }

export interface AnalyzeSentenceWithAutoRecoveryOptions {
  provider: LLMProvider
  model: string
  sentence: string
  temperature: number
  /** Called right before each underlying LLM call starts, so the caller can show a
   * phase-appropriate loading message without needing its own copy of this orchestration
   * logic. */
  onPhaseChange?: (phase: AnalyzeWithAutoRecoveryPhase) => void
}

/**
 * Prototype 2.2: what used to be a user-triggered second click was made fully automatic
 * and internal to "骨格を見る" — the user only ever presses one button. This file calls the
 * SAME, unmodified analyzeSentence() (GrammarAnalysis, prompt/schema untouched).
 *
 * Prototype 2.3L: recovery is no longer a single blanket strategy gated on one boolean —
 * sentenceCoreFailureReason.ts's classifySentenceCoreFailure() determines WHY the core is
 * unusable, and each reason routes to the repair mechanism validated for that exact shape
 * (Prototype 2.3G/H/J/K):
 *   - NONE                 -> no repair call at all (zero extra latency, the overwhelming
 *                              majority of sentences land here).
 *   - SUBJECT_VERB_OVERLAP  -> Focused Subject-Verb Repair (FocusedSubjectVerbRepairer.ts).
 *                              Existing forced-core recovery was measured structurally
 *                              unsuited to this exact shape (0/30 correct on the primary
 *                              target "We found the sensor operating normally."); Focused
 *                              S/V Repair reached 61/61 correct on every actual routed case
 *                              found across target + controls + a natural-overlap corpus
 *                              (Prototype 2.3K). It NEVER regenerates indirectObject/
 *                              object/complement itself — those are preserved from the raw
 *                              core only when mechanically safe (see
 *                              mergeFocusedSubjectVerbRepair.ts), never guessed.
 *   - everything else       -> NO repair call (Phase 1). Forced-core recovery used to run here
 *                              automatically, but its prompt asserts "the input is a confirmed
 *                              complete sentence" and its schema forces non-null S/V -- for a
 *                              title, heading, or noun phrase (where null S/V is the CORRECT
 *                              answer) it fabricated predicates such as "is used". A null
 *                              subject/verb alone never justifies that assumption, so the raw
 *                              analysis is returned with coreRepair.status 'skipped'.
 *                              (recoverSentenceCore itself is kept for later removal.)
 * A Focused Subject-Verb Repair technical failure is NOT fatal any more: the Qwen core is
 * never displayed as syntax (Stanza is the only syntax authority), so failing the whole
 * analysis would only throw away an otherwise valid Stanza result, vocabulary, and translation.
 */
export async function analyzeSentenceWithAutoRecovery(
  options: AnalyzeSentenceWithAutoRecoveryOptions,
): Promise<AnalyzeWithAutoRecoveryOutcome> {
  const { provider, model, sentence, temperature, onPhaseChange } = options

  onPhaseChange?.('analyzing')
  const grammarResult = await analyzeSentence({ provider, model, sentence, temperature })
  const failureReason = classifySentenceCoreFailure(grammarResult.analysis.sentenceCore)

  if (failureReason === 'NONE') {
    return {
      success: true,
      result: grammarResult,
      recoveryUsed: false,
      coreRepair: { failureReason, strategy: 'none', status: 'not-needed' },
    }
  }

  if (failureReason === 'SUBJECT_VERB_OVERLAP') {
    onPhaseChange?.('repairingSubjectVerb')
    const rawCore = grammarResult.analysis.sentenceCore
    const keepRaw: AnalyzeWithAutoRecoveryOutcome = {
      success: true,
      result: grammarResult,
      recoveryUsed: false,
      coreRepair: { failureReason, strategy: 'focused-sv', status: 'failed' },
    }
    let focused: Awaited<ReturnType<typeof getFocusedSubjectVerbRepair>>
    try {
      focused = await getFocusedSubjectVerbRepair({
        provider,
        model,
        temperature,
        originalText: grammarResult.analysis.normalizedText,
        rawSubject: rawCore.subject,
        rawSubjectHead: rawCore.subjectHead,
        rawVerb: rawCore.verb,
      })
    } catch {
      return keepRaw
    }

    if (!focused.success) {
      return keepRaw
    }

    const { core: repairedCore } = mergeFocusedSubjectVerbRepair(rawCore, focused.result)
    const sentenceCoreSet = replacePrimaryCoreFromRepair(grammarResult.analysis.sentenceCoreSet, repairedCore)
    const mergedAnalysis = { ...grammarResult.analysis, sentenceCoreSet, sentenceCore: projectPrimaryCore(sentenceCoreSet) }
    return {
      success: true,
      result: { analysis: mergedAnalysis, meta: grammarResult.meta },
      recoveryUsed: true,
      coreRepair: { failureReason, strategy: 'focused-sv', status: 'repaired' },
    }
  }

  return {
    success: true,
    result: grammarResult,
    recoveryUsed: false,
    coreRepair: { failureReason, strategy: 'none', status: 'skipped' },
  }
}
