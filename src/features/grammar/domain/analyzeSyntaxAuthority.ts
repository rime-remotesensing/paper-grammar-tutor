import { recordStageTiming } from '../../../llm/timing.ts'
import type { SentenceCoreSet } from '../schemas/grammarAnalysis.schema.ts'
import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from './stanzaSyntaxClient.ts'
import { buildSentenceCoreSetFromStanzaTokens, type StanzaToken } from './stanzaSyntaxAuthority.ts'
import { validateGroundedSentenceCoreSet } from './sentenceCoreSet.ts'

/**
 * Prototype 2.6G1 -- single entry point for the Stanza syntax authority.
 *
 * Direction is one-way and non-negotiable: Stanza canonical authority ->
 * legacy compatibility projection. This function never reads or is informed
 * by Qwen/GrammarAnalysis output — it takes only the sentence text. The
 * caller (analyzeSentenceWithSyntaxAuthority.ts) decides what to do with a
 * `status: 'unavailable'` result; this module never fabricates a plausible-
 * looking core set to paper over a failure.
 *
 * Phase 1: a successful parse that simply has no main-clause predicate (a paper title, a
 * heading, a noun phrase...) is a NORMAL result, `status: 'no-main-predicate'` -- never
 * conflated with a service failure. `unavailable` is reserved for the service/response
 * failing (`service-unavailable`) or the parse-derived core set failing structural
 * validation (`validation-failed`).
 */
export type SyntaxAuthorityUnavailableCode = 'service-unavailable' | 'validation-failed'

export type SyntaxAuthorityResult =
  /** Prototype 2.6G2: `tokens` are the raw Stanza dependency tokens the coreSet was built
   * from -- carried through so a Tree builder (stanzaStructureTree.ts) can construct the
   * full hierarchical Tree from the SAME authority, never re-parsing or re-deriving it. */
  | { status: 'ok'; coreSet: SentenceCoreSet; tokens: StanzaToken[] }
  | { status: 'no-main-predicate'; tokens: StanzaToken[]; reason: string }
  | { status: 'unavailable'; reasonCode: SyntaxAuthorityUnavailableCode; reason: string; tokens: StanzaToken[] | null }

/** Bump this if the pinned Stanza version/model package identity ever changes (see
 * services/stanza_syntax/main.py STANZA_VERSION/STANZA_PACKAGE) -- part of the cache key so a
 * stale entry from a previous parser/model can never masquerade as the current authority. */
export const SYNTAX_AUTHORITY_VERSION = 'stanza-1.14.0-default'

/** In-memory cache, entirely separate from every Qwen/GrammarAnalysis cache (predicateStructureService.ts,
 * readingGuideService.ts) -- a Qwen cache entry can never be read as Stanza authority, and vice versa.
 * Keyed on (exact source text, parser/model version) only, per item 20 minimum requirements. Values
 * are promises so concurrent requests for the same sentence share one HTTP call. */
let cache = new Map<string, Promise<SyntaxAuthorityResult>>()

export function resetSyntaxAuthorityCache(): void {
  cache = new Map()
}

function cacheKey(text: string): string {
  return `${SYNTAX_AUTHORITY_VERSION}${text}`
}

async function runSyntaxAuthority(text: string): Promise<SyntaxAuthorityResult> {
  const startedAt = performance.now()
  let tokens
  try {
    tokens = (await fetchStanzaAnalysis(text)).tokens
    recordStageTiming('stanza syntax', performance.now() - startedAt)
  } catch (error) {
    recordStageTiming('stanza syntax (failed)', performance.now() - startedAt)
    const reason = error instanceof StanzaSyntaxUnavailableError ? error.message : 'Stanza syntax service call failed'
    return { status: 'unavailable', reasonCode: 'service-unavailable', reason, tokens: null }
  }

  if (tokens.length === 0) {
    return { status: 'unavailable', reasonCode: 'service-unavailable', reason: 'Stanza returned no tokens', tokens: null }
  }

  const { coreSet } = buildSentenceCoreSetFromStanzaTokens(text, tokens)
  if (coreSet.predicateCores.length === 0) {
    // buildSentenceCoreSetFromStanzaTokens yields zero predicate cores exactly when the parse has
    // no main ClauseFrame, i.e. the root is not predicate-like (noun/adposition-headed input).
    return { status: 'no-main-predicate', tokens, reason: 'no main-clause predicate found in the Stanza parse' }
  }

  const issues = validateGroundedSentenceCoreSet(coreSet)
  if (issues.length > 0) {
    return { status: 'unavailable', reasonCode: 'validation-failed', reason: `Stanza-derived core set failed validation: ${issues.join('; ')}`, tokens }
  }

  return { status: 'ok', coreSet, tokens }
}

export async function analyzeSyntaxAuthority(text: string): Promise<SyntaxAuthorityResult> {
  const key = cacheKey(text)
  const cached = cache.get(key)
  if (cached) return cached

  const promise = runSyntaxAuthority(text)
  cache.set(key, promise)
  const result = await promise
  // A failed lookup must not be cached forever: a subsequent request should retry the
  // service rather than being stuck replaying the same 'unavailable' verdict indefinitely
  // (e.g. the service was mid-restart on the first attempt). 'no-main-predicate' is a
  // deterministic parse result and is cached like 'ok'.
  if (result.status === 'unavailable') cache.delete(key)
  return result
}
