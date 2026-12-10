import { CancelledError } from '../../../llm/abortableCache.ts'
import { TranslationModelMissingError, type Translator } from '../../../llm/types.ts'
import { restoreInventedPlaceholders, restoreSourceFormulas } from './formulaFidelity.ts'
import { containsSimplifiedChineseCharacters } from './japaneseLanguagePurity.ts'
import { translationProblems, type LearningSupportResult } from './LearningSupportAnalyzer.ts'

/**
 * Phase 7 — the translation model (PLaMo 3 Translate) beside the learning-support call (Qwen).
 *
 * On the Phase 7 term set the translation model rendered technical terms correctly far more often
 * than Qwen (dev 20/22 vs 15/22, final 22/24 vs 14/24, new 15/15 vs 12/15) and kept every formula,
 * so it writes:
 *  - the reference translation (started at once, in parallel with the Qwen call);
 *  - the meaning of every vocabulary item Qwen marked as a technical term (the term translated with
 *    its sentence as context, after the Qwen call).
 * Qwen still chooses the vocabulary items and their kinds, and writes the general meanings, notes and
 * expressions. Every translation-model output is checked like Qwen's own (formulas restored to the
 * source text, placeholders, Chinese characters); one that fails, or a failed / unreachable
 * translation model, leaves Qwen's text in place -- the result is then exactly the Qwen result.
 */
export const TRANSLATION_MODEL_VERSION = 1

/** A term meaning longer than this is a sentence or an explanation, not a term rendering. */
const MAX_TERM_CHARS = 40
const JAPANESE = /[぀-ヿ㐀-鿿]/

/** A translation-model call: its text, or null and whether the failure was temporary. */
export interface TranslationAttempt {
  text: string | null
  /** The service was unreachable, timed out (e.g. still loading after a start) or failed: the same
   * sentence may well succeed later. A model that is not installed (TranslationModelMissingError) is
   * not temporary. */
  temporaryFailure: boolean
}

function attempt(call: Promise<string>): Promise<TranslationAttempt> {
  return call.then(
    (text) => ({ text, temporaryFailure: false }),
    (error: unknown) => ({ text: null, temporaryFailure: !(error instanceof TranslationModelMissingError) }),
  )
}

/** Starts the sentence translation (never rejects). */
export function startSentenceTranslation(translator: Translator, sentence: string, signal?: AbortSignal): Promise<TranslationAttempt> {
  return attempt(translator.translate({ input: sentence, signal, callLabel: 'translation.sentence' }))
}

/** The translation-model sentence translation if it passes the reference-translation checks. */
export function acceptSentenceTranslation(sentence: string, raw: string | null): string | null {
  if (!raw || !JAPANESE.test(raw)) return null
  const text = restoreSourceFormulas(restoreInventedPlaceholders(raw, sentence), sentence)
  return translationProblems(sentence, { vocabulary: [], referenceTranslation: text }).length === 0 ? text : null
}

/** The translation-model rendering of a term if it is a short Japanese term rendering. */
export function acceptTermTranslation(raw: string | null): string | null {
  if (!raw) return null
  const text = raw.split('\n')[0].trim().replace(/[。．]$/, '')
  if (!text || text.length > MAX_TERM_CHARS || !JAPANESE.test(text) || containsSimplifiedChineseCharacters(text)) return null
  return text
}

/** The display name of the translation model (PLaMo 3 Translate is shown as "Built with PLaMo"). */
export const TRANSLATION_MODEL_DISPLAY_NAME = 'PLaMo 3 Translate'

/** Which model wrote the reference translation, for the 参考訳 area: the translation model, or Qwen
 * (`learningModel`) -- either because no translation model is configured or because it could not be
 * used for this sentence (not downloaded, unreachable, still loading, or its output failed a check). */
export function translationSourceLabel(meta: LearningSupportResult['meta'], learningModel: string | null): string {
  const qwen = learningModel ?? '学習支援モデル'
  if (meta.translationSource === 'translation-model') return `翻訳モデル: ${TRANSLATION_MODEL_DISPLAY_NAME}（${meta.translationModel ?? ''}、Built with PLaMo）`
  if (meta.translationSource === 'learning-support') return `翻訳モデル: ${qwen}（${TRANSLATION_MODEL_DISPLAY_NAME}を利用できなかったため自動で切り替えました）`
  return `翻訳モデル: ${qwen}`
}

export interface ApplyTranslationModelOptions {
  translator: Translator
  /** The normalized sentence (the text the learning-support call received). */
  sentence: string
  /** From startSentenceTranslation. */
  sentenceTranslation: Promise<TranslationAttempt>
  signal?: AbortSignal
}

export async function applyTranslationModel(result: LearningSupportResult, options: ApplyTranslationModelOptions): Promise<LearningSupportResult> {
  const { translator, sentence, signal } = options
  if (!result.meta.schemaValid) {
    await options.sentenceTranslation
    return { ...result, meta: { ...result.meta, translationSource: 'learning-support', translatedTermCount: 0 } }
  }
  const vocabulary = result.analysis.vocabulary
  const termIndices = vocabulary.flatMap((v, i) => (v.kind === 'technicalTerm' ? [i] : []))
  const [sentenceAttempt, termAttempts] = await Promise.all([
    options.sentenceTranslation,
    Promise.all(termIndices.map((i) => attempt(translator.translate({ input: vocabulary[i].word, context: sentence, signal, callLabel: 'translation.term' })))),
  ])
  if (signal?.aborted) throw new CancelledError()

  const termMeaning = new Map<number, string>()
  termIndices.forEach((index, k) => {
    const text = acceptTermTranslation(termAttempts[k].text)
    if (text !== null) termMeaning.set(index, text)
  })
  const translation = acceptSentenceTranslation(sentence, sentenceAttempt.text)
  // a part left to Qwen only because the translation model was temporarily unavailable: the result is
  // not cached (learningSupportTrack.ts), so the next analysis of the sentence asks the translation model again
  const translationRetryable = sentenceAttempt.temporaryFailure || termAttempts.some((a) => a.temporaryFailure)
  return {
    analysis: {
      ...result.analysis,
      vocabulary: vocabulary.map((v, i) => (termMeaning.has(i) ? { ...v, contextualMeaning: termMeaning.get(i)! } : v)),
      referenceTranslation: translation ?? result.analysis.referenceTranslation,
    },
    meta: {
      ...result.meta,
      translationSource: translation !== null ? 'translation-model' : 'learning-support',
      ...(translation !== null ? { translationModel: translator.model } : {}),
      translatedTermCount: termMeaning.size,
      ...(translationRetryable ? { translationRetryable: true } : {}),
    },
  }
}
