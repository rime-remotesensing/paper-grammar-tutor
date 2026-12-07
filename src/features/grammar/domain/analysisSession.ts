import type { LearningSupportResult } from './LearningSupportAnalyzer.ts'
import type { LearningSupportTrackOutcome } from './learningSupportTrack.ts'
import type { SyntaxTrackResult } from './syntaxTrack.ts'
import type { Projection } from './textProjection.ts'

/**
 * Phase 2C — state of ONE analysis request, progressively filled by two independent tracks:
 *
 *   start ──► projected ──► syntax: loading ──► ready | error      (Stanza / CSR; no LLM)
 *                       └─► grammar: loading ──► ready | error     (Qwen chain)
 *
 * Each track has its own status, value and error: the syntax result is shown as soon as it is
 * ready, and a grammar failure (exception, timeout, malformed output) only marks the grammar
 * track as failed -- it can never replace, change or discard a ready syntax result, and vice
 * versa.
 *
 * Stale-result protection is enforced HERE, centrally: every action except `start` / `clear`
 * carries the `requestId` it belongs to and is ignored unless it matches the current session
 * (and a grammar result must also match the current grammar `attempt`, so an older retry that
 * settles late cannot overwrite a newer one). After `clear` the state is null and every late
 * action is ignored. App.tsx additionally checks its request guard before dispatching, but
 * correctness does not depend on that.
 */
export type TrackStatus = 'loading' | 'ready' | 'error'

export interface TrackState<T> {
  status: TrackStatus
  value: T | null
  error: string | null
}

export interface AnalysisSessionTimings {
  /** performance.now() values (ms) for the evaluation; null until reached. */
  startedAt: number
  syntaxSettledAt: number | null
  grammarSettledAt: number | null
}

export interface AnalysisSession {
  requestId: number
  /** The trimmed source sentence the user selected / typed (shown in the 英文 panel). */
  sourceText: string
  /** Null until the analysis projections are chosen (a Stanza-based step for display equations). */
  projection: Projection | null
  /** Phase 3C: the LLM input text of this request (llmInputProjection.ts). */
  llmProjection: Projection | null
  syntax: TrackState<SyntaxTrackResult>
  grammar: TrackState<LearningSupportResult>
  /** Incremented by every grammar (re)start; a grammar result for an older attempt is ignored. */
  grammarAttempt: number
  /** The learner's own note. Kept across re-analysis of the SAME source sentence and across
   * progressive updates; reset when a different sentence is analysed. */
  note: string
  timings: AnalysisSessionTimings
}

export type AnalysisSessionAction =
  | { type: 'start'; requestId: number; sourceText: string; at: number }
  | { type: 'projected'; requestId: number; projection: Projection; llmProjection: Projection }
  | { type: 'syntaxSettled'; requestId: number; at: number; outcome: { ok: true; value: SyntaxTrackResult } | { ok: false; error: string } }
  | { type: 'grammarStarted'; requestId: number; attempt: number }
  | { type: 'grammarSettled'; requestId: number; attempt: number; at: number; outcome: LearningSupportTrackOutcome }
  | { type: 'note'; requestId: number; note: string }
  | { type: 'clear' }

const loading = <T,>(): TrackState<T> => ({ status: 'loading', value: null, error: null })

export function reduceAnalysisSession(state: AnalysisSession | null, action: AnalysisSessionAction): AnalysisSession | null {
  if (action.type === 'clear') return null
  if (action.type === 'start') {
    return {
      requestId: action.requestId,
      sourceText: action.sourceText,
      projection: null,
      llmProjection: null,
      syntax: loading(),
      grammar: loading(),
      grammarAttempt: 0,
      note: state && state.sourceText === action.sourceText ? state.note : '',
      timings: { startedAt: action.at, syntaxSettledAt: null, grammarSettledAt: null },
    }
  }
  if (!state || action.requestId !== state.requestId) return state

  switch (action.type) {
    case 'projected':
      return { ...state, projection: action.projection, llmProjection: action.llmProjection }
    case 'syntaxSettled':
      if (state.syntax.status !== 'loading') return state
      return {
        ...state,
        syntax: action.outcome.ok
          ? { status: 'ready', value: action.outcome.value, error: null }
          : { status: 'error', value: null, error: action.outcome.error },
        timings: { ...state.timings, syntaxSettledAt: action.at },
      }
    case 'grammarStarted':
      // attempts start at 1 for each request; an attempt that is not newer is ignored
      if (action.attempt <= state.grammarAttempt) return state
      return { ...state, grammarAttempt: action.attempt, grammar: loading(), timings: { ...state.timings, grammarSettledAt: null } }
    case 'grammarSettled':
      if (action.attempt !== state.grammarAttempt || state.grammar.status !== 'loading') return state
      return {
        ...state,
        grammar: action.outcome.success
          ? { status: 'ready', value: action.outcome.result, error: null }
          : { status: 'error', value: null, error: action.outcome.error },
        timings: { ...state.timings, grammarSettledAt: action.at },
      }
    case 'note':
      return { ...state, note: action.note }
  }
}

/** The input button's phase: busy only while the syntax result is pending. LLM work continues
 * in the result areas and never blocks starting another analysis or clearing. */
export function isSyntaxPending(session: AnalysisSession | null): boolean {
  return session !== null && session.syntax.status === 'loading'
}
