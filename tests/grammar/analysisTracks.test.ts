import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/grammar/domain/stanzaSyntaxClient.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/grammar/domain/stanzaSyntaxClient.ts')>(
    '../../src/features/grammar/domain/stanzaSyntaxClient.ts',
  )
  return { ...actual, fetchStanzaAnalysis: vi.fn() }
})

import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import { resetSyntaxAuthorityCache } from '../../src/features/grammar/domain/analyzeSyntaxAuthority.ts'
import { analyzeSentenceWithSyntaxAuthority, resetSentenceAnalysisCache } from '../../src/features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts'
import { analyzeGrammarTrack, grammarTrackCacheKey, resetGrammarTrackCache } from '../../src/features/grammar/domain/grammarTrack.ts'
import { analyzeSyntaxTrack, resetSyntaxTrackCache, syntaxTrackCacheKey } from '../../src/features/grammar/domain/syntaxTrack.ts'
import { CSR_SCHEMA_VERSION } from '../../src/features/grammar/domain/syntax/canonicalSyntax.ts'
import { GRAMMAR_ANALYSIS_PROMPT_VERSION } from '../../src/llm/prompts/grammarAnalysisPrompt.ts'
import { LLMProviderError, type GenerateStructuredResult, type LLMProvider } from '../../src/llm/types.ts'

const mockedFetch = vi.mocked(fetchStanzaAnalysis)
const TOKENS = [
  { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2, feats: 'Case=Nom' },
  { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8, feats: 'Mood=Ind|VerbForm=Fin' },
  { id: 3, text: '.', lemma: '.', upos: 'PUNCT', head: 2, deprel: 'punct', start: 8, end: 9 },
]
const GRAMMAR_JSON = JSON.stringify({
  sentenceCoreSet: { subject: { text: 'It', start: 0, end: 2 }, subjectHead: { text: 'It', start: 0, end: 2 }, predicateCores: [{ connector: null, verb: { text: 'works', start: 3, end: 8 }, indirectObject: null, object: null, complement: null }] },
  modifiers: [], clauses: [], phrases: [], vocabulary: [], confidence: 0.9, uncertainties: [], needsMoreContext: false, referenceTranslation: 'それは機能する。',
})

class ScriptedProvider implements LLMProvider {
  calls = 0
  private readonly behave: (call: number) => Promise<GenerateStructuredResult>
  constructor(behave: (call: number) => Promise<GenerateStructuredResult>) { this.behave = behave }
  async listModels() { return [] }
  async healthCheck() { return { ok: true, message: 'ok' } }
  generateStructured() { this.calls++; return this.behave(this.calls) }
}
const ok = () => Promise.resolve({ rawText: GRAMMAR_JSON, elapsedMs: 1 })
const timeout = () => Promise.reject(new LLMProviderError('Ollama did not respond in time (timeout)'))

beforeEach(() => {
  resetSentenceAnalysisCache()
  resetSyntaxAuthorityCache()
  resetSyntaxTrackCache()
  resetGrammarTrackCache()
  mockedFetch.mockReset()
  mockedFetch.mockResolvedValue({ tokens: TOKENS })
})

describe('Phase 2C syntax track', () => {
  it('never needs an LLM and caches a normal parse', async () => {
    const a = await analyzeSyntaxTrack({ sentence: 'It works.' })
    const b = await analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(a.syntaxAuthority.status).toBe('ok')
    expect(a.syntax?.units[0]?.kind).toBe('clause')
    expect(b).toBe(a)
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })

  it('does not cache a transient service outage', async () => {
    mockedFetch.mockRejectedValueOnce(new StanzaSyntaxUnavailableError('down'))
    const down = await analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(down.syntaxAuthority.status).toBe('service-unavailable')
    const up = await analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(up.syntaxAuthority.status).toBe('ok')
  })

  it('the cache key carries the track, parser and CSR schema versions', () => {
    const key = syntaxTrackCacheKey({ sentence: 'It works.' })
    expect(key).toContain('phase2c-syntax-1')
    expect(key).toContain('stanza-1.14.0-default')
    expect(key).toContain(`csr${CSR_SCHEMA_VERSION}`)
  })
})

describe('Phase 2C grammar track', () => {
  it('converts a provider timeout into a failure outcome (never throws) and does not cache it', async () => {
    const provider = new ScriptedProvider((n) => (n === 1 ? timeout() : ok()))
    const failed = await analyzeGrammarTrack({ provider, model: 'm', sentence: 'It works.', temperature: 0.1 })
    expect(failed).toEqual({ success: false, error: 'Ollama did not respond in time (timeout)' })
    const retried = await analyzeGrammarTrack({ provider, model: 'm', sentence: 'It works.', temperature: 0.1 })
    expect(retried.success).toBe(true)
  })

  it('a grammar retry re-runs the Qwen chain only: Stanza is not parsed again', async () => {
    await analyzeSyntaxTrack({ sentence: 'It works.' })
    const provider = new ScriptedProvider((n) => (n === 1 ? timeout() : ok()))
    await analyzeGrammarTrack({ provider, model: 'm', sentence: 'It works.', temperature: 0.1 })
    await analyzeGrammarTrack({ provider, model: 'm', sentence: 'It works.', temperature: 0.1 })
    await analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })

  it('the cache key carries the track and prompt versions, model and temperature', () => {
    const key = grammarTrackCacheKey({ provider: {} as LLMProvider, model: 'qwen', sentence: 'It works.', temperature: 0.1 })
    expect(key).toBe(`phase2c-grammar-1|v${GRAMMAR_ANALYSIS_PROMPT_VERSION}|qwen|0.1|It works.`)
  })
})

describe('Phase 2C: a Qwen failure does not invalidate the syntax result', () => {
  it('after a failed grammar track the cached syntax result is reused as is', async () => {
    const syntax = await analyzeSyntaxTrack({ sentence: 'It works.' })
    const provider = new ScriptedProvider(() => timeout())
    const combined = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: 'It works.', temperature: 0.1 })
    expect(combined.success).toBe(false) // the combined (legacy) result needs both
    expect(await analyzeSyntaxTrack({ sentence: 'It works.' })).toBe(syntax)
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })

  it('the combined result is unchanged: effective core and CSR come from the syntax track', async () => {
    const provider = new ScriptedProvider(() => ok())
    const combined = await analyzeSentenceWithSyntaxAuthority({ provider, model: 'm', sentence: 'It works.', temperature: 0.1 })
    const syntax = await analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(combined.success).toBe(true)
    if (!combined.success) return
    expect(combined.result.effectiveCoreSet).toBe(syntax.coreSet)
    expect(combined.result.effectiveCore).toBe(syntax.core)
    expect(combined.result.syntax).toBe(syntax.syntax)
    expect(combined.result.analysis.referenceTranslation).toBe('それは機能する。')
  })
})
