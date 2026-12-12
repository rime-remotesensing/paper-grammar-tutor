import type { LLMProvider } from '../../../llm/types.ts'
import type { AnalysisSessionAction } from './analysisSession.ts'
import { restoreEquationPlaceholdersInFreeText } from './equationPlaceholder.ts'
import type { GrammarAnalysisProjections } from './equationRepresentationSelection.ts'
import { projectSentenceForGrammarAnalysis } from './grammarInputNormalization.ts'
import type { SourceRange } from './citationNormalization.ts'
import { projectSentenceForLearningSupport } from './llmInputProjection.ts'
import { LEARNING_SUPPORT_GENERIC_ERROR, type LearningSupportTrackOptions, type LearningSupportTrackOutcome } from './learningSupportTrack.ts'
import type { SyntaxTrackOptions, SyntaxTrackResult } from './syntaxTrack.ts'
import { vocabularyCandidates } from './vocabularyCandidates.ts'
import { learningSupportContextOf, type LearningSupportContext } from './learningSupportContext.ts'

/**
 * Phase 2C — runs one analysis request as two independent tracks and reports progress as
 * AnalysisSession actions (analysisSession.ts). Dependencies are injected so the ordering,
 * failure isolation and stale-result handling are unit-testable with fakes.
 *
 * Order:
 *  1. `start`;
 *  2. projections (the display-equation representation choice may parse with Stanza; never an LLM);
 *  3. the learning-support track (Qwen: vocabulary + translation; dispatched as the "grammar"
 *     actions) and the syntax track (Stanza -> CSR) start TOGETHER; each settles on its own:
 *     `syntaxSettled` is dispatched the moment the parse is ready, without waiting for the LLM,
 *     and `grammarSettled` whenever the learning-support call finishes or fails.
 *
 * Every dispatch after `start` is skipped when `isCurrent(requestId)` is false (a newer
 * request, a clear, a new selection / PDF); the reducer ignores mismatched ids as well.
 *
 * Cancellation (Phase 3E): the caller passes an AbortSignal and aborts it when the request is
 * superseded (a newer analysis, a clear, a new selection / PDF). The learning-support call then
 * gives up waiting at once, and when no other request shares the same LLM call it is aborted after
 * a short grace period (llm/abortableCache.ts) -- the HTTP request is closed so Ollama can stop
 * generating. Stale results are still discarded centrally (isCurrent + the reducer).
 */
export interface AnalysisSessionDeps {
  selectProjections: (sourceText: string, linkedCitations?: readonly SourceRange[]) => Promise<GrammarAnalysisProjections>
  analyzeSyntax: (options: SyntaxTrackOptions) => Promise<SyntaxTrackResult>
  analyzeGrammar: (options: LearningSupportTrackOptions) => Promise<LearningSupportTrackOutcome>
  now: () => number
}

export interface RunAnalysisParams {
  requestId: number
  sourceText: string
  /** The superscript runs of `sourceText` (source ranges) the PDF proves to be citations by a link
   *  to their reference (see `linkedCitationsForAnalysis`). */
  linkedCitations?: readonly SourceRange[]
  provider: LLMProvider
  model: string
  temperature: number
  dispatch: (action: AnalysisSessionAction) => void
  isCurrent: (requestId: number) => boolean
  deps: AnalysisSessionDeps
  /** Phase 3E: aborted when this request is superseded or cleared. */
  signal?: AbortSignal
}

export const SYNTAX_TRACK_ERROR = '構文解析中にエラーが発生しました。'

/** Phase 3B: how long the learning-support call waits for the parse (its candidate vocabulary
 * units) before it starts without them. The parse normally settles in ~0.2 s. */
export const CANDIDATE_WAIT_MS = 1500

export async function runAnalysisSession(params: RunAnalysisParams): Promise<void> {
  const { requestId, sourceText, dispatch, isCurrent, deps } = params
  const linkedCitations = params.linkedCitations ?? []
  dispatch({ type: 'start', requestId, sourceText, at: deps.now() })

  let projections: Pick<GrammarAnalysisProjections, 'projection' | 'llmProjection'>
  try {
    projections = await deps.selectProjections(sourceText, linkedCitations)
  } catch {
    // the default (surrogate) representation, exactly as when a selection parse is unavailable
    projections = { projection: projectSentenceForGrammarAnalysis(sourceText, linkedCitations), llmProjection: projectSentenceForLearningSupport(sourceText, linkedCitations) }
  }
  if (!isCurrent(requestId)) return
  const { projection, llmProjection } = projections
  dispatch({ type: 'projected', requestId, projection, llmProjection })

  const syntax = (async () => {
    let outcome: { ok: true; value: SyntaxTrackResult } | { ok: false; error: string }
    try {
      outcome = { ok: true, value: await deps.analyzeSyntax({ sentence: projection.text, projection }) }
    } catch {
      outcome = { ok: false, error: SYNTAX_TRACK_ERROR }
    }
    if (isCurrent(requestId)) dispatch({ type: 'syntaxSettled', requestId, at: deps.now(), outcome })
    return outcome
  })()
  // Phase 3B/3C: the learning-support call receives the source-faithful LLM text (never the Stanza
  // analysis text) and the parse's candidate vocabulary units. It waits for the parse at most
  // CANDIDATE_WAIT_MS; a failed or slow parse never blocks it (it then runs without candidates).
  const grammar = (async () => {
    const parsed = await Promise.race([syntax, new Promise<null>((r) => setTimeout(() => r(null), CANDIDATE_WAIT_MS))])
    const candidates = parsed && parsed.ok ? vocabularyCandidates(parsed.value, projection, llmProjection) : []
    // Phase 7: the parse's word classes and structure for the meanings and the translation
    const context = parsed && parsed.ok ? learningSupportContextOf(parsed.value, projection, llmProjection, sourceText) : undefined
    await runGrammarAttempt({ ...params, attempt: 1, analysisText: llmProjection.text, candidates, context })
  })()
  await Promise.all([syntax, grammar])
}

export interface RunGrammarAttemptParams extends Omit<RunAnalysisParams, 'sourceText'> {
  attempt: number
  analysisText: string
  /** Phase 3B: candidate vocabulary units from the parse (empty: none available). */
  candidates?: readonly string[]
  /** Phase 7: word classes of the candidates and the sentence structure from the parse. */
  context?: LearningSupportContext
}

/** One (re)run of the grammar track for the current request; also used by "再試行". */
export async function runGrammarAttempt(params: RunGrammarAttemptParams): Promise<void> {
  const { requestId, attempt, analysisText, provider, model, temperature, dispatch, isCurrent, deps } = params
  if (!isCurrent(requestId)) return
  dispatch({ type: 'grammarStarted', requestId, attempt })
  let outcome: LearningSupportTrackOutcome
  try {
    outcome = await deps.analyzeGrammar({ provider, model, sentence: analysisText, temperature, signal: params.signal, candidates: params.candidates ?? [], context: params.context })
  } catch {
    // analyzeLearningSupportTrack never throws; an injected dependency might.
    outcome = { success: false, error: LEARNING_SUPPORT_GENERIC_ERROR }
  }
  if (outcome.success) {
    // LLM free-text fields show "[式 (N)]" (never offset-derived span text; see equationPlaceholder.ts).
    // A malformed result must end the attempt as a failure, never leave it loading forever.
    try {
      outcome = { ...outcome, result: { ...outcome.result, analysis: restoreEquationPlaceholdersInFreeText(outcome.result.analysis) } }
    } catch {
      outcome = { success: false, error: LEARNING_SUPPORT_GENERIC_ERROR }
    }
  }
  if (isCurrent(requestId)) dispatch({ type: 'grammarSettled', requestId, attempt, at: deps.now(), outcome })
}

/** Phase 7: the learning-support context of a session (for 再試行: the same request as before). */
export function sessionLearningSupportContext(session: { sourceText: string; projection: import('./textProjection.ts').Projection | null; llmProjection: import('./textProjection.ts').Projection | null; syntax: { status: string; value: SyntaxTrackResult | null } }): LearningSupportContext | undefined {
  return session.syntax.status === 'ready' ? learningSupportContextOf(session.syntax.value, session.projection, session.llmProjection, session.sourceText) : undefined
}

/** Phase 3B: the candidate vocabulary units of a session (for 再試行: the same request as before). */
export function sessionVocabularyCandidates(session: { projection: import('./textProjection.ts').Projection | null; llmProjection: import('./textProjection.ts').Projection | null; syntax: { status: string; value: SyntaxTrackResult | null } }): string[] {
  return session.syntax.status === 'ready' ? vocabularyCandidates(session.syntax.value, session.projection, session.llmProjection) : []
}
