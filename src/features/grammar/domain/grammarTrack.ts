import { GRAMMAR_ANALYSIS_PROMPT_VERSION } from '../../../llm/prompts/grammarAnalysisPrompt.ts'
import { LLMProviderError } from '../../../llm/types.ts'
import {
  analyzeSentenceWithComplementVerification,
  type AnalyzeSentenceWithComplementVerificationOptions,
  type VerifiedSentenceAnalysis,
} from './analyzeSentenceWithComplementVerification.ts'

/**
 * Phase 2C — the GRAMMAR (LLM) track: the existing Qwen GrammarAnalysis chain (vocabulary,
 * reference translation, debug-only legacy fields; plus its own S/V repair and focused
 * complement / copular / passive checks), unchanged in prompts and calls.
 *
 * It is independent of the syntax track (syntaxTrack.ts) in execution, state and cache:
 *  - it never receives Stanza output and its output never reaches the Basic Skeleton /
 *    Structure Tree (Qwen's core, `verification`, repairs are debug information only);
 *  - a thrown provider error or timeout is converted to `{ success: false, error }` here, so a
 *    caller can show the failure in the vocabulary / translation area alone;
 *  - its own in-memory promise cache, keyed on what the Qwen chain depends on (track version,
 *    grammar prompt version, model, temperature, analysis text); failures are evicted so a
 *    retry really re-runs the chain (and never re-parses with Stanza).
 */
export const GRAMMAR_TRACK_VERSION = 'phase2c-grammar-1'

export type GrammarTrackOutcome =
  | { success: true; result: VerifiedSentenceAnalysis; recoveryUsed: boolean }
  | { success: false; error: string }

let cache = new Map<string, Promise<GrammarTrackOutcome>>()

export function resetGrammarTrackCache(): void {
  cache = new Map()
}

export function grammarTrackCacheKey(options: AnalyzeSentenceWithComplementVerificationOptions): string {
  return `${GRAMMAR_TRACK_VERSION}|v${GRAMMAR_ANALYSIS_PROMPT_VERSION}|${options.model}|${options.temperature}|${options.sentence}`
}

export const GRAMMAR_TRACK_GENERIC_ERROR = '解析中に予期しないエラーが発生しました。Ollamaの接続状態を確認してください。'

async function runGrammarTrack(options: AnalyzeSentenceWithComplementVerificationOptions): Promise<GrammarTrackOutcome> {
  try {
    return await analyzeSentenceWithComplementVerification(options)
  } catch (error) {
    return { success: false, error: error instanceof LLMProviderError ? error.message : GRAMMAR_TRACK_GENERIC_ERROR }
  }
}

/** The grammar (Qwen) track. Never throws; never touches syntax display state. */
export async function analyzeGrammarTrack(options: AnalyzeSentenceWithComplementVerificationOptions): Promise<GrammarTrackOutcome> {
  const key = grammarTrackCacheKey(options)
  const cached = cache.get(key)
  if (cached) return cached
  const promise = runGrammarTrack(options)
  cache.set(key, promise)
  const outcome = await promise
  if (!outcome.success && cache.get(key) === promise) cache.delete(key)
  return outcome
}
