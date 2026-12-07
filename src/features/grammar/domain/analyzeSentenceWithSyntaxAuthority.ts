import { GRAMMAR_ANALYSIS_PROMPT_VERSION } from '../../../llm/prompts/grammarAnalysisPrompt.ts'
import { recordStageTiming } from '../../../llm/timing.ts'
import type { SentenceCoreSet } from '../schemas/grammarAnalysis.schema.ts'
import {
  analyzeSentenceWithComplementVerification,
  type AnalyzeSentenceWithComplementVerificationOptions,
  type AnalyzeWithComplementVerificationOutcome,
  type VerifiedSentenceAnalysis,
} from './analyzeSentenceWithComplementVerification.ts'
import { analyzeSyntaxAuthority, SYNTAX_AUTHORITY_VERSION } from './analyzeSyntaxAuthority.ts'
import { buildCanonicalSyntax } from './syntax/buildCanonicalSyntax.ts'
import type { CanonicalSyntax } from './syntax/canonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from './syntax/legacyProjection.ts'
import { projectPrimaryCore } from './sentenceCoreSet.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import { validateCoreSetGrounding, type RejectedSyntaxElement } from './syntaxGrounding.ts'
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
const SENTENCE_ANALYSIS_PIPELINE_VERSION = 'phase2b-csr-2'

const EMPTY_CORE_SET: SentenceCoreSet = { subject: null, subjectHead: null, predicateCores: [] }

/**
 * In-memory cache for the whole pipeline (Qwen chain + Stanza authority), keyed on pipeline
 * version, grammar prompt version, model, temperature, sentence, and the projection's
 * synthetic-character layout (which the grounding check depends on). Values are promises so
 * concurrent requests share one run. Evicted: any failed outcome, and any result whose syntax
 * status is 'service-unavailable' -- a transient service outage must never stick to a
 * sentence after the service recovers.
 */
let cache = new Map<string, Promise<AnalyzeWithSyntaxAuthorityOutcome>>()

export function resetSentenceAnalysisCache(): void {
  cache = new Map()
}

function projectionSignature(projection: Projection | null | undefined): string {
  if (!projection) return '-'
  const synthetic: number[] = []
  projection.sourceIndexOf.forEach((index, i) => { if (index === null) synthetic.push(i) })
  const runs = (projection.syntheticRunSourceRanges ?? []).map((r) => `${r.kind ?? 'math-run'}:${r.analysisStart}-${r.analysisEnd}:${r.sourceStart}-${r.sourceEnd}`)
  return `${synthetic.join(',')}/${runs.join(',')}`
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

interface ResolvedSyntax {
  meta: SyntaxAuthorityMeta
  coreSet: SentenceCoreSet
  tokens: StanzaToken[] | null
  syntax: CanonicalSyntax | null
}

async function resolveSyntax(options: AnalyzeSentenceWithSyntaxAuthorityOptions): Promise<ResolvedSyntax> {
  const syntax = await analyzeSyntaxAuthority(options.sentence)
  const csrOf = (tokens: StanzaToken[]) => buildCanonicalSyntax(options.sentence, tokens, { projection: options.projection, authorityVersion: SYNTAX_AUTHORITY_VERSION })
  if (syntax.status === 'no-main-predicate') {
    return {
      meta: { source: 'stanza', status: 'no-main-predicate', unavailableReason: syntax.reason, rejectedElements: [] },
      coreSet: EMPTY_CORE_SET,
      tokens: syntax.tokens,
      syntax: csrOf(syntax.tokens),
    }
  }
  if (syntax.status === 'unavailable') {
    const status: SyntaxAuthorityStatus = syntax.reasonCode === 'service-unavailable' ? 'service-unavailable' : 'validation-failed'
    return {
      meta: { source: status === 'service-unavailable' ? 'unavailable' : 'stanza', status, unavailableReason: syntax.reason, rejectedElements: [] },
      coreSet: EMPTY_CORE_SET,
      tokens: syntax.tokens,
      syntax: null,
    }
  }
  const csr = csrOf(syntax.tokens)
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  const rejected = validateCoreSetGrounding({ text: options.sentence, tokens: syntax.tokens, projection: options.projection }, coreSet)
  if (rejected.length > 0) {
    return {
      meta: {
        source: 'stanza',
        status: 'validation-failed',
        unavailableReason: `grounding invariants rejected ${rejected.length} element(s): ${rejected.map((r) => `${r.slot} [${r.violations.join(',')}]`).join('; ')}`,
        rejectedElements: rejected,
      },
      coreSet: EMPTY_CORE_SET,
      tokens: syntax.tokens,
      syntax: null,
    }
  }
  return { meta: { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }, coreSet, tokens: syntax.tokens, syntax: csr }
}

async function runAnalyzeSentenceWithSyntaxAuthority(
  options: AnalyzeSentenceWithSyntaxAuthorityOptions,
): Promise<AnalyzeWithSyntaxAuthorityOutcome> {
  const startedAt = performance.now()
  // The Stanza lookup depends only on the sentence text (never on Qwen output), so it runs
  // concurrently with the whole Qwen chain.
  const [outcome, syntax]: [AnalyzeWithComplementVerificationOutcome, ResolvedSyntax] = await Promise.all([
    analyzeSentenceWithComplementVerification(options),
    resolveSyntax(options),
  ])
  recordStageTiming('analyzeSentenceWithSyntaxAuthority (grammar+stanza, parallel)', performance.now() - startedAt)
  if (!outcome.success) return outcome

  if (syntax.meta.status !== 'ok') {
    // eslint-disable-next-line no-console -- intentionally non-silent: the UI shows the status,
    // and the reason stays inspectable here.
    console.warn(`[stanzaSyntaxAuthority] ${syntax.meta.status}: ${syntax.meta.unavailableReason}`)
  }
  return {
    success: true,
    recoveryUsed: outcome.recoveryUsed,
    result: {
      ...outcome.result,
      effectiveCoreSet: syntax.coreSet,
      effectiveCore: projectPrimaryCore(syntax.coreSet),
      syntaxAuthority: syntax.meta,
      stanzaTokens: syntax.tokens,
      syntax: syntax.syntax,
    },
  }
}
