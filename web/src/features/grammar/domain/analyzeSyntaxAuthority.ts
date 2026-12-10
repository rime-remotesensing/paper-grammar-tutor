import { recordStageTiming } from '../../../llm/timing.ts'
import { STANZA_SYNTAX_MODEL } from '../../../config/settings.ts'
import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from './stanzaSyntaxClient.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'

/**
 * Single entry point for the Stanza syntax service: text in, dependency tokens out, cached.
 *
 * Phase 5: this module only fetches and caches the parse. Everything derived from it -- the CSR,
 * the core set of the Basic Skeleton, 'no-main-predicate', validation -- is computed ONCE, from the
 * CSR, by syntaxTrack.ts (it used to build the core set here a second time with the same converter).
 * A transient failure is never cached and never replaced by a plausible-looking result.
 */
export type SyntaxAuthorityResult =
  | { status: 'ok'; tokens: StanzaToken[] }
  | { status: 'unavailable'; reasonCode: 'service-unavailable'; reason: string; tokens: null }

/** Identity of the parser whose output is cached: Stanza version + model configuration of the syntax
 * service (services/stanza_syntax/main.py STANZA_VERSION / STANZA_MODEL). Part of every syntax cache
 * key, so a parse of one model is never served as another model's. */
export const SYNTAX_AUTHORITY_VERSION = `stanza-1.14.0-${STANZA_SYNTAX_MODEL}`

/** Separate from every LLM cache. Values are promises so concurrent requests share one HTTP call. */
let cache = new Map<string, Promise<SyntaxAuthorityResult>>()

export function resetSyntaxAuthorityCache(): void {
  cache = new Map()
}

function cacheKey(text: string): string {
  return `${SYNTAX_AUTHORITY_VERSION}${text}`
}

async function runSyntaxAuthority(text: string): Promise<SyntaxAuthorityResult> {
  const startedAt = performance.now()
  try {
    const { tokens } = await fetchStanzaAnalysis(text)
    recordStageTiming('stanza syntax', performance.now() - startedAt)
    if (tokens.length === 0) return { status: 'unavailable', reasonCode: 'service-unavailable', reason: 'Stanza returned no tokens', tokens: null }
    return { status: 'ok', tokens }
  } catch (error) {
    recordStageTiming('stanza syntax (failed)', performance.now() - startedAt)
    const reason = error instanceof StanzaSyntaxUnavailableError ? error.message : 'Stanza syntax service call failed'
    return { status: 'unavailable', reasonCode: 'service-unavailable', reason, tokens: null }
  }
}

export async function analyzeSyntaxAuthority(text: string): Promise<SyntaxAuthorityResult> {
  const key = cacheKey(text)
  const cached = cache.get(key)
  if (cached) return cached

  const promise = runSyntaxAuthority(text)
  cache.set(key, promise)
  const result = await promise
  // A failed lookup must not be cached: the next request retries the service.
  if (result.status === 'unavailable' && cache.get(key) === promise) cache.delete(key)
  return result
}
