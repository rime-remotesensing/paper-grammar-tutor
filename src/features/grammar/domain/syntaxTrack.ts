import type { SentenceCore, SentenceCoreSet } from '../schemas/grammarAnalysis.schema.ts'
import { analyzeSyntaxAuthority, SYNTAX_AUTHORITY_VERSION } from './analyzeSyntaxAuthority.ts'
import { projectPrimaryCore, validateGroundedSentenceCoreSet } from './sentenceCoreSet.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import { buildCanonicalSyntax } from './syntax/buildCanonicalSyntax.ts'
import { CSR_SCHEMA_VERSION, type CanonicalSyntax } from './syntax/canonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from './syntax/legacyProjection.ts'
import { validateCoreSetGrounding, type RejectedSyntaxElement } from './syntaxGrounding.ts'
import type { Projection } from './textProjection.ts'

/**
 * Phase 2C — the SYNTAX track: Stanza parse -> CSR -> legacy core set -> grounding validation.
 *
 * No LLM is involved anywhere on this path, so its result can be displayed (Basic Skeleton,
 * Structure Tree, source highlight) as soon as it resolves, and nothing an LLM later returns,
 * throws or times out on can change or discard it. The Qwen grammar chain is the separate
 * learning-support track (learningSupportTrack.ts, Phase 3A; the Phase 2C grammar track).
 *
 * Cache: its own in-memory promise map, keyed only on what the syntax result depends on
 * (track version, parser/model version, CSR schema version, analysis text, the projection's
 * synthetic-character layout). A transient 'service-unavailable' result or a thrown error is
 * evicted, so it is never replayed as a normal analysis; every other status (ok,
 * no-main-predicate, validation-failed) is a deterministic parse outcome and is reused.
 */
export type SyntaxAuthoritySource = 'stanza' | 'unavailable'
export type SyntaxAuthorityStatus = 'ok' | 'no-main-predicate' | 'service-unavailable' | 'validation-failed'

/** Phase 3A: moved here unchanged from analyzeSentenceWithSyntaxAuthority.ts (removed with the
 * Qwen GrammarAnalysis chain it composed). */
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

export const SYNTAX_TRACK_VERSION = 'phase5-syntax-1'

export interface SyntaxTrackOptions {
  /** The analysis text (the Projection's text). */
  sentence: string
  projection?: Projection | null
}

export interface SyntaxTrackResult {
  /** The text every span below is relative to (== options.sentence). */
  analysisText: string
  syntaxAuthority: SyntaxAuthorityMeta
  /** Stanza-derived core set (the CSR's legacy projection); EMPTY unless status === 'ok'. */
  coreSet: SentenceCoreSet
  /** projectPrimaryCore(coreSet): the core every display / ReadingGuide input uses. */
  core: SentenceCore
  stanzaTokens: StanzaToken[] | null
  syntax: CanonicalSyntax | null
}

const EMPTY_CORE_SET: SentenceCoreSet = { subject: null, subjectHead: null, predicateCores: [] }

export function projectionSignature(projection: Projection | null | undefined): string {
  if (!projection) return '-'
  const synthetic: number[] = []
  projection.sourceIndexOf.forEach((index, i) => { if (index === null) synthetic.push(i) })
  const runs = (projection.syntheticRunSourceRanges ?? []).map((r) => `${r.kind ?? 'math-run'}:${r.analysisStart}-${r.analysisEnd}:${r.sourceStart}-${r.sourceEnd}`)
  return `${synthetic.join(',')}/${runs.join(',')}`
}

export interface ResolvedSyntax {
  meta: SyntaxAuthorityMeta
  coreSet: SentenceCoreSet
  tokens: StanzaToken[] | null
  syntax: CanonicalSyntax | null
}

/**
 * Stanza -> CSR -> legacy core-set projection -> validation. Phase 5: every status is decided here,
 * once, from the CSR (the parse used to be converted to a core set a second time in
 * analyzeSyntaxAuthority.ts, with the same converter):
 *  - 'no-main-predicate': the primary unit has no main-clause predicate (title, heading, phrase);
 *  - 'validation-failed': the projected core set breaks a structural invariant (order / overlap of
 *    predicates, connector placement) or a grounding invariant -- nothing is shown partially;
 *  - 'ok' otherwise.
 */
export async function resolveSyntax(options: SyntaxTrackOptions): Promise<ResolvedSyntax> {
  const parsed = await analyzeSyntaxAuthority(options.sentence)
  if (parsed.status === 'unavailable') {
    return {
      meta: { source: 'unavailable', status: 'service-unavailable', unavailableReason: parsed.reason, rejectedElements: [] },
      coreSet: EMPTY_CORE_SET,
      tokens: null,
      syntax: null,
    }
  }
  const tokens = parsed.tokens
  const csr = buildCanonicalSyntax(options.sentence, tokens, { projection: options.projection, authorityVersion: SYNTAX_AUTHORITY_VERSION })
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  if (coreSet.predicateCores.length === 0) {
    return {
      meta: { source: 'stanza', status: 'no-main-predicate', unavailableReason: 'no main-clause predicate found in the Stanza parse', rejectedElements: [] },
      coreSet: EMPTY_CORE_SET,
      tokens,
      syntax: csr,
    }
  }
  const issues = validateGroundedSentenceCoreSet(coreSet)
  if (issues.length > 0) {
    return {
      meta: { source: 'stanza', status: 'validation-failed', unavailableReason: `Stanza-derived core set failed validation: ${issues.join('; ')}`, rejectedElements: [] },
      coreSet: EMPTY_CORE_SET,
      tokens,
      syntax: null,
    }
  }
  const rejected = validateCoreSetGrounding({ text: options.sentence, tokens, projection: options.projection }, coreSet)
  if (rejected.length > 0) {
    return {
      meta: {
        source: 'stanza',
        status: 'validation-failed',
        unavailableReason: `grounding invariants rejected ${rejected.length} element(s): ${rejected.map((r) => `${r.slot} [${r.violations.join(',')}]`).join('; ')}`,
        rejectedElements: rejected,
      },
      coreSet: EMPTY_CORE_SET,
      tokens,
      syntax: null,
    }
  }
  return { meta: { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }, coreSet, tokens, syntax: csr }
}

let cache = new Map<string, Promise<SyntaxTrackResult>>()

export function resetSyntaxTrackCache(): void {
  cache = new Map()
}

export function syntaxTrackCacheKey(options: SyntaxTrackOptions): string {
  return `${SYNTAX_TRACK_VERSION}|${SYNTAX_AUTHORITY_VERSION}|csr${CSR_SCHEMA_VERSION}|${options.sentence}|${projectionSignature(options.projection)}`
}

async function runSyntaxTrack(options: SyntaxTrackOptions): Promise<SyntaxTrackResult> {
  const resolved = await resolveSyntax(options)
  if (resolved.meta.status !== 'ok') {
    // eslint-disable-next-line no-console -- intentionally non-silent: the UI shows the status,
    // and the reason stays inspectable here.
    console.warn(`[stanzaSyntaxAuthority] ${resolved.meta.status}: ${resolved.meta.unavailableReason}`)
  }
  return {
    analysisText: options.sentence,
    syntaxAuthority: resolved.meta,
    coreSet: resolved.coreSet,
    core: projectPrimaryCore(resolved.coreSet),
    stanzaTokens: resolved.tokens,
    syntax: resolved.syntax,
  }
}

/** The syntax track. Never waits for, calls, or reads any LLM. */
export async function analyzeSyntaxTrack(options: SyntaxTrackOptions): Promise<SyntaxTrackResult> {
  const key = syntaxTrackCacheKey(options)
  const cached = cache.get(key)
  if (cached) return cached
  const promise = runSyntaxTrack(options)
  cache.set(key, promise)
  try {
    const result = await promise
    if (result.syntaxAuthority.status === 'service-unavailable' && cache.get(key) === promise) cache.delete(key)
    return result
  } catch (error) {
    if (cache.get(key) === promise) cache.delete(key)
    throw error
  }
}
