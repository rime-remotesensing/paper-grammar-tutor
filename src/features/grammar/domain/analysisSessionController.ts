import type { LLMProvider } from '../../../llm/types.ts'
import type { AnalysisSessionAction } from './analysisSession.ts'
import { restoreEquationPlaceholdersInFreeText } from './equationPlaceholder.ts'
import type { GrammarAnalysisProjections } from './equationRepresentationSelection.ts'
import { projectSentenceForGrammarAnalysis, projectSentenceForReadingGuide } from './grammarInputNormalization.ts'
import { GRAMMAR_TRACK_GENERIC_ERROR, type GrammarTrackOutcome } from './grammarTrack.ts'
import type { AnalyzeSentenceWithComplementVerificationOptions } from './analyzeSentenceWithComplementVerification.ts'
import type { SyntaxTrackOptions, SyntaxTrackResult } from './syntaxTrack.ts'

/**
 * Phase 2C — runs one analysis request as two independent tracks and reports progress as
 * AnalysisSession actions (analysisSession.ts). Dependencies are injected so the ordering,
 * failure isolation and stale-result handling are unit-testable with fakes.
 *
 * Order:
 *  1. `start`;
 *  2. projections (the display-equation representation choice may parse with Stanza; never an LLM);
 *  3. the grammar track (Qwen) and the syntax track (Stanza -> CSR) start TOGETHER; each
 *     settles on its own: `syntaxSettled` is dispatched the moment the parse is ready, without
 *     waiting for the LLM, and `grammarSettled` whenever the Qwen chain finishes or fails.
 *
 * Every dispatch after `start` is skipped when `isCurrent(requestId)` is false (a newer
 * request, a clear, a new selection / PDF); the reducer ignores mismatched ids as well.
 *
 * Cancellation: superseded requests are DISCARDED, not aborted. The LLM provider interface has
 * no cancellation and the per-service caches share in-flight promises between requests for the
 * same text, so an Ollama generation already started keeps running to completion on the
 * server; its result is simply never shown for a newer request.
 */
export interface AnalysisSessionDeps {
  selectProjections: (sourceText: string) => Promise<GrammarAnalysisProjections>
  analyzeSyntax: (options: SyntaxTrackOptions) => Promise<SyntaxTrackResult>
  analyzeGrammar: (options: AnalyzeSentenceWithComplementVerificationOptions) => Promise<GrammarTrackOutcome>
  now: () => number
}

export interface RunAnalysisParams {
  requestId: number
  sourceText: string
  provider: LLMProvider
  model: string
  temperature: number
  dispatch: (action: AnalysisSessionAction) => void
  isCurrent: (requestId: number) => boolean
  deps: AnalysisSessionDeps
}

export const SYNTAX_TRACK_ERROR = '構文解析中にエラーが発生しました。'

export async function runAnalysisSession(params: RunAnalysisParams): Promise<void> {
  const { requestId, sourceText, dispatch, isCurrent, deps } = params
  dispatch({ type: 'start', requestId, sourceText, at: deps.now() })

  let projections: Pick<GrammarAnalysisProjections, 'projection' | 'readingGuideProjection'>
  try {
    projections = await deps.selectProjections(sourceText)
  } catch {
    // the default (surrogate) representation, exactly as when a selection parse is unavailable
    projections = { projection: projectSentenceForGrammarAnalysis(sourceText), readingGuideProjection: projectSentenceForReadingGuide(sourceText) }
  }
  if (!isCurrent(requestId)) return
  const { projection, readingGuideProjection } = projections
  dispatch({ type: 'projected', requestId, projection, readingGuideProjection })

  const grammar = runGrammarAttempt({ ...params, attempt: 1, analysisText: projection.text })
  const syntax = (async () => {
    let outcome: { ok: true; value: SyntaxTrackResult } | { ok: false; error: string }
    try {
      outcome = { ok: true, value: await deps.analyzeSyntax({ sentence: projection.text, projection }) }
    } catch {
      outcome = { ok: false, error: SYNTAX_TRACK_ERROR }
    }
    if (isCurrent(requestId)) dispatch({ type: 'syntaxSettled', requestId, at: deps.now(), outcome })
  })()
  await Promise.all([syntax, grammar])
}

export interface RunGrammarAttemptParams extends Omit<RunAnalysisParams, 'sourceText'> {
  attempt: number
  analysisText: string
}

/** One (re)run of the grammar track for the current request; also used by "再試行". */
export async function runGrammarAttempt(params: RunGrammarAttemptParams): Promise<void> {
  const { requestId, attempt, analysisText, provider, model, temperature, dispatch, isCurrent, deps } = params
  if (!isCurrent(requestId)) return
  dispatch({ type: 'grammarStarted', requestId, attempt })
  let outcome: GrammarTrackOutcome
  try {
    outcome = await deps.analyzeGrammar({ provider, model, sentence: analysisText, temperature })
  } catch {
    // analyzeGrammarTrack never throws; an injected dependency might.
    outcome = { success: false, error: GRAMMAR_TRACK_GENERIC_ERROR }
  }
  if (outcome.success) {
    // LLM free-text fields show "[式 (N)]" (never offset-derived span text; see equationPlaceholder.ts).
    // A malformed result must end the attempt as a failure, never leave it loading forever.
    try {
      outcome = { ...outcome, result: { ...outcome.result, analysis: restoreEquationPlaceholdersInFreeText(outcome.result.analysis) } }
    } catch {
      outcome = { success: false, error: GRAMMAR_TRACK_GENERIC_ERROR }
    }
  }
  if (isCurrent(requestId)) dispatch({ type: 'grammarSettled', requestId, attempt, at: deps.now(), outcome })
}
