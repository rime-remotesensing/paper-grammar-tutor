import { GRAMMAR_ANALYSIS_PROMPT_VERSION } from '../../../llm/prompts/grammarAnalysisPrompt.ts'
import { recordStageTiming } from '../../../llm/timing.ts'
import type {
  AnalyzeSentenceWithComplementVerificationOptions,
  VerifiedSentenceAnalysis,
} from './analyzeSentenceWithComplementVerification.ts'
import { analyzeGrammarTrack, resetGrammarTrackCache } from './grammarTrack.ts'
import type { CanonicalSyntax } from './syntax/canonicalSyntax.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { RejectedSyntaxElement } from './syntaxGrounding.ts'
import { analyzeSyntaxTrack, projectionSignature, resetSyntaxTrackCache } from './syntaxTrack.ts'
import type { Projection } from './textProjection.ts'

/**
 * Prototype 2.6G1 -- the ONLY call site App.tsx/AnalysisResultPanel.tsx should use. Runs the
 * existing Qwen GrammarAnalysis chain (vocabulary, reference translation, debug-only legacy
 * fields) and the local Stanza syntax authority in parallel.
 *
 * Phase 1 safety policy:
 * - The Basic Skeleton / Structure Tree syntax comes ONLY from Stanza. When Stanza yields no
 *   usable core, effectiveCore/effectiveCoreSet are EMPTY -- Qwen's S/V/O/C is never adopted
 *   as displayed syntax (the former 'legacy-qwen-fallback' path is removed). Qwen's own core
 *   stays available only as `rawCore`/`rawCoreSet`/`analysis` for debug inspection.
 * - `syntaxAuthority.status` separates the outcomes the UI must word differently:
 *   'ok' | 'no-main-predicate' (a normal parse of e.g. a title) | 'service-unavailable' |
 *   'validation-failed' (the parse-derived core failed structural or grounding checks).
 * - Every displayable core element must pass the grounding invariants (syntaxGrounding.ts).
 *   Any rejection makes the whole core 'validation-failed' (undetermined) instead of dropping
 *   one slot and re-deriving a five-pattern label that would assert a different structure.
 *
 * Phase 2B: whenever Stanza returned a parse, the Canonical Syntax Representation (CSR,
 * syntax/canonicalSyntax.ts) is built from it, and effectiveCoreSet is the CSR's legacy
 * projection (syntax/legacyProjection.ts) -- identical to the former converter output for an
 * ordinary complete sentence; an implied or uncertain subject is projected as null. The CSR is
 * returned as `syntax` and drives the Basic Skeleton / Structure Tree display (input kind,
 * five-pattern applicability, phrase structure, uncertainty notices).
 *
 * Phase 2C: this is now only a COMPOSITION of two independent tracks -- the syntax track
 * (syntaxTrack.ts: Stanza -> CSR -> grounding, no LLM) and the grammar track (grammarTrack.ts:
 * the Qwen chain) -- for callers that want one combined result (evaluation adapters, tests).
 * The app itself (App.tsx) runs the two tracks separately and shows the syntax result as soon
 * as it resolves; a grammar-track failure never discards it there. Results are unchanged.
 */

export type SyntaxAuthoritySource = 'stanza' | 'unavailable'
export type SyntaxAuthorityStatus = 'ok' | 'no-main-predicate' | 'service-unavailable' | 'validation-failed'

export interface SyntaxAuthorityMeta {
  /** 'stanza' whenever Stanza returned a parse (whatever its status); 'unavailable' when the
   * syntax service itself could not be used. */
  source: SyntaxAuthoritySource
  status: SyntaxAuthorityStatus
  /** Human-readable detail for every non-'ok' status; null when status === 'ok'. */
  unavailableReason: string | null
  /** Elements rejected by the grounding invariants (non-empty only for 'validation-failed'
   * caused by grounding). Kept for debug display and evaluation. */
  rejectedElements: RejectedSyntaxElement[]
}

export interface VerifiedSentenceAnalysisWithSyntaxAuthority extends VerifiedSentenceAnalysis {
  syntaxAuthority: SyntaxAuthorityMeta
  /** Raw Stanza tokens whenever Stanza returned a parse (any status other than
   * 'service-unavailable'); null otherwise. The Structure Tree is built from these only when
   * status === 'ok'. */
  stanzaTokens: StanzaToken[] | null
  /** Phase 2B: the CSR, built whenever Stanza returned a parse (null when the service failed
   * or the parse was rejected structurally). */
  syntax: CanonicalSyntax | null
}

export type AnalyzeWithSyntaxAuthorityOutcome =
  | { success: true; result: VerifiedSentenceAnalysisWithSyntaxAuthority; recoveryUsed: boolean }
  | { success: false; error: string }

export interface AnalyzeSentenceWithSyntaxAuthorityOptions extends AnalyzeSentenceWithComplementVerificationOptions {
  /** Projection of `sentence` back to the user's source text. Enables the synthetic-only
   * grounding check (an element made only of characters with no source counterpart). */
  projection?: Projection | null
}

/** Bumped whenever this pipeline's result semantics change, so no in-memory entry produced by
 * an older policy (e.g. a Qwen-fallback core) can be replayed. */
// Phase 2A: bumped -- the normalization (display-equation surrogate, synthetic-range kinds) and
// the grounding invariants changed, so results cached under the Phase 1 pipeline are not reused.
// Phase 2B: bumped -- the displayed core is now the CSR's legacy projection (implied/uncertain
// subjects projected as null) and results carry the CSR.
// Phase 2C: bumped -- composed from the separately cached syntax / grammar tracks.
const SENTENCE_ANALYSIS_PIPELINE_VERSION = 'phase2c-tracks-1'

/**
 * In-memory cache for the whole pipeline (Qwen chain + Stanza authority), keyed on pipeline
 * version, grammar prompt version, model, temperature, sentence, and the projection's
 * synthetic-character layout (which the grounding check depends on). Values are promises so
 * concurrent requests share one run. Evicted: any failed outcome, and any result whose syntax
 * status is 'service-unavailable' -- a transient service outage must never stick to a
 * sentence after the service recovers.
 */
let cache = new Map<string, Promise<AnalyzeWithSyntaxAuthorityOutcome>>()

/** Resets this combined cache AND both track caches (tests / evaluation). */
export function resetSentenceAnalysisCache(): void {
  cache = new Map()
  resetSyntaxTrackCache()
  resetGrammarTrackCache()
}

function cacheKey(options: AnalyzeSentenceWithSyntaxAuthorityOptions): string {
  return `${SENTENCE_ANALYSIS_PIPELINE_VERSION}|v${GRAMMAR_ANALYSIS_PROMPT_VERSION}|${options.model}|${options.temperature}|${options.sentence}|${projectionSignature(options.projection)}`
}

export async function analyzeSentenceWithSyntaxAuthority(
  options: AnalyzeSentenceWithSyntaxAuthorityOptions,
): Promise<AnalyzeWithSyntaxAuthorityOutcome> {
  const key = cacheKey(options)
  const cached = cache.get(key)
  if (cached) return cached

  const promise = runAnalyzeSentenceWithSyntaxAuthority(options)
  cache.set(key, promise)
  const result = await promise
  const transientSyntaxFailure = result.success && result.result.syntaxAuthority.status === 'service-unavailable'
  if ((!result.success || transientSyntaxFailure) && cache.get(key) === promise) cache.delete(key)
  return result
}

async function runAnalyzeSentenceWithSyntaxAuthority(
  options: AnalyzeSentenceWithSyntaxAuthorityOptions,
): Promise<AnalyzeWithSyntaxAuthorityOutcome> {
  const startedAt = performance.now()
  // The two tracks are independent; they run concurrently.
  const [outcome, syntax] = await Promise.all([analyzeGrammarTrack(options), analyzeSyntaxTrack(options)])
  recordStageTiming('analyzeSentenceWithSyntaxAuthority (grammar+stanza, parallel)', performance.now() - startedAt)
  if (!outcome.success) return outcome
  return {
    success: true,
    recoveryUsed: outcome.recoveryUsed,
    result: {
      ...outcome.result,
      effectiveCoreSet: syntax.coreSet,
      effectiveCore: syntax.core,
      syntaxAuthority: syntax.syntaxAuthority,
      stanzaTokens: syntax.stanzaTokens,
      syntax: syntax.syntax,
    },
  }
}
