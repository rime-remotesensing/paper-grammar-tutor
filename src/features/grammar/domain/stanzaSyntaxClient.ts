import { STANZA_SYNTAX_ANALYZE_TIMEOUT_MS, STANZA_SYNTAX_MODEL, STANZA_SYNTAX_SERVICE_URL } from '../../../config/settings.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'

/**
 * Prototype 2.6G1 -- HTTP client for the local Stanza syntax authority service
 * (services/stanza_syntax). Local-only, no cloud fallback. On any failure this
 * throws StanzaSyntaxUnavailableError rather than returning something that
 * looks like a successful parse, so a caller's failure-policy decision (see
 * analyzeSyntaxAuthority.ts) is made in exactly one place, not guessed at here.
 */

export interface StanzaAnalyzeResult {
  tokens: StanzaToken[]
}

/**
 * Phase 2A -- the Stanza service is Python: its token `start`/`end` count Unicode code points.
 * TypeScript strings index UTF-16 code units. The two agree only while every character before a
 * token is in the Basic Multilingual Plane; one astral character (e.g. a PDF's mathematical
 * italic "𝑥", U+1D465) shifted every later offset by one (live-verified: "as" came back as
 * text.slice -> " a"), and the grounding invariants then rejected the whole analysis.
 *
 * Converts each token's offsets from code points to UTF-16 units of `text` -- by position only
 * (never by searching for the token's text) -- and leaves a token unchanged when the converted
 * slice would not reproduce its own text, so a token is never moved onto different characters.
 * A no-op for BMP-only text.
 */
export function convertCodePointOffsetsToUtf16(text: string, tokens: StanzaToken[]): StanzaToken[] {
  if (!/[\uD800-\uDBFF]/.test(text)) return tokens
  const utf16At: number[] = []
  let unit = 0
  for (const ch of text) {
    utf16At.push(unit)
    unit += ch.length
  }
  utf16At.push(unit)
  return tokens.map((token) => {
    if (text.slice(token.start, token.end) === token.text) return token
    const start = utf16At[token.start]
    const end = utf16At[token.end]
    if (start === undefined || end === undefined || text.slice(start, end) !== token.text) return token
    return { ...token, start, end }
  })
}

export class StanzaSyntaxUnavailableError extends Error {
  readonly cause?: unknown
  constructor(message: string, cause?: unknown) {
    super(message)
    this.name = 'StanzaSyntaxUnavailableError'
    this.cause = cause
  }
}

export async function fetchStanzaAnalysis(text: string, baseUrl: string = STANZA_SYNTAX_SERVICE_URL, expectedModel: string = STANZA_SYNTAX_MODEL): Promise<StanzaAnalyzeResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), STANZA_SYNTAX_ANALYZE_TIMEOUT_MS)
  try {
    const response = await fetch(`${baseUrl}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new StanzaSyntaxUnavailableError(`Stanza syntax service returned HTTP ${response.status}`)
    }
    const body: unknown = await response.json()
    if (!body || typeof body !== 'object' || !Array.isArray((body as { tokens?: unknown }).tokens)) {
      throw new StanzaSyntaxUnavailableError('Stanza syntax service returned a malformed response')
    }
    // Phase 5: a parse of another model configuration is never accepted (it would be cached under
    // this app's parser identity). A service that predates the field runs the 'default' model.
    const model = (body as { parser?: { model?: unknown } }).parser?.model ?? 'default'
    if (model !== expectedModel) {
      throw new StanzaSyntaxUnavailableError(`Stanza syntax service runs model "${String(model)}", the app expects "${expectedModel}"`)
    }
    return { tokens: convertCodePointOffsetsToUtf16(text, (body as { tokens: StanzaToken[] }).tokens) }
  } catch (error) {
    if (error instanceof StanzaSyntaxUnavailableError) throw error
    throw new StanzaSyntaxUnavailableError('Stanza syntax service is unreachable', error)
  } finally {
    clearTimeout(timeout)
  }
}

export interface StanzaHealth {
  status: string
  modelReady: boolean
  stanzaVersion?: string
  package?: string
}

export async function fetchStanzaHealth(baseUrl: string = STANZA_SYNTAX_SERVICE_URL): Promise<StanzaHealth | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)
    const response = await fetch(`${baseUrl}/health`, { signal: controller.signal })
    clearTimeout(timeout)
    if (!response.ok) return null
    return (await response.json()) as StanzaHealth
  } catch {
    return null
  }
}
