import { SYNTAX_AUTHORITY_VERSION } from './analyzeSyntaxAuthority.ts'
import { LEARNING_SUPPORT_PROMPT_VERSION } from '../../../llm/prompts/learningSupportPrompt.ts'
import { AbortableCache, isCancellation } from '../../../llm/abortableCache.ts'
import { LLMProviderError, type LLMProvider } from '../../../llm/types.ts'
import { analyzeLearningSupport, type LearningSupportResult } from './LearningSupportAnalyzer.ts'

/**
 * Phase 3A — the LEARNING-SUPPORT (LLM) track: vocabulary + reference translation, one LLM call
 * (+ one schema repair at most). It replaces the Phase 2C grammar track, whose Qwen
 * GrammarAnalysis chain also produced the sentence structure and ran Qwen-core repair calls
 * (focused S/V repair, copular / passive core repair, complement verification) whose results
 * were debug-only.
 *
 * Independent of the syntax track (syntaxTrack.ts) in execution, state and cache, as in Phase 2C:
 *  - it never receives Stanza output, and its output never reaches the Basic Skeleton /
 *    Structure Tree;
 *  - a thrown provider error or timeout becomes `{ success: false, error }`, so the panel shows
 *    the failure in the vocabulary / translation area alone;
 *  - its own in-memory promise cache, keyed on what the call depends on (track version, prompt
 *    version, model, temperature, the exact LLM input text); failures are evicted so a retry
 *    really re-runs the call (and never re-parses with Stanza); so is an output that is still
 *    schema-invalid after the repair.
 */
export const LEARNING_SUPPORT_TRACK_VERSION = 'phase3-learning-1'

export interface LearningSupportTrackOptions {
  provider: LLMProvider
  model: string
  /** The exact text sent to the LLM. */
  sentence: string
  temperature: number
  /** Phase 3E: the caller's cancellation (a newer analysis, a clear). When every caller waiting
   * for the same call has cancelled, the LLM request itself is aborted (llm/abortableCache.ts). */
  signal?: AbortSignal
  /** Phase 3B: candidate vocabulary units from the parse; part of the cache key. */
  candidates?: readonly string[]
}

export type LearningSupportTrackOutcome =
  | { success: true; result: LearningSupportResult }
  | { success: false; error: string }

const cache = new AbortableCache<LearningSupportTrackOutcome>()

export function resetLearningSupportCache(): void {
  cache.clear()
}

/** Phase 3E: started / shared / cancelled counts (evaluation). */
export function learningSupportCacheStats() {
  return cache.stats
}

export function learningSupportCacheKey(options: LearningSupportTrackOptions): string {
  const candidates = options.candidates && options.candidates.length > 0 ? `|c:${options.candidates.join('␞')}` : ''
  // Phase 5: the candidate units come from this parser's analysis
  return `${LEARNING_SUPPORT_TRACK_VERSION}|v${LEARNING_SUPPORT_PROMPT_VERSION}|${SYNTAX_AUTHORITY_VERSION}|${options.model}|${options.temperature}|${options.sentence}${candidates}`
}

export const LEARNING_SUPPORT_GENERIC_ERROR = '解析中に予期しないエラーが発生しました。Ollamaの接続状態を確認してください。'
/** The outcome a cancelled caller receives (never shown: the request is no longer current). */
export const LEARNING_SUPPORT_CANCELLED = 'cancelled'

async function runLearningSupportTrack(options: LearningSupportTrackOptions, signal: AbortSignal): Promise<LearningSupportTrackOutcome> {
  try {
    return { success: true, result: await analyzeLearningSupport({ ...options, signal }) }
  } catch (error) {
    if (isCancellation(error)) return { success: false, error: LEARNING_SUPPORT_CANCELLED }
    return { success: false, error: error instanceof LLMProviderError ? error.message : LEARNING_SUPPORT_GENERIC_ERROR }
  }
}

/** The learning-support track. Never throws; never touches syntax display state. */
export async function analyzeLearningSupportTrack(options: LearningSupportTrackOptions): Promise<LearningSupportTrackOutcome> {
  const key = learningSupportCacheKey(options)
  try {
    // a failure, or output still invalid after the repair, is not remembered: 再試行 really re-runs
    return await cache.run(key, (signal) => runLearningSupportTrack(options, signal), options.signal, (outcome) => outcome.success && outcome.result.meta.schemaValid)
  } catch (error) {
    if (isCancellation(error)) return { success: false, error: LEARNING_SUPPORT_CANCELLED }
    return { success: false, error: LEARNING_SUPPORT_GENERIC_ERROR }
  }
}
