import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/grammar/domain/stanzaSyntaxClient.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/grammar/domain/stanzaSyntaxClient.ts')>(
    '../../src/features/grammar/domain/stanzaSyntaxClient.ts',
  )
  return { ...actual, fetchStanzaAnalysis: vi.fn() }
})

import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import { resetSyntaxAuthorityCache } from '../../src/features/grammar/domain/analyzeSyntaxAuthority.ts'
import { analyzeLearningSupportTrack, learningSupportCacheKey, resetLearningSupportCache } from '../../src/features/grammar/domain/learningSupportTrack.ts'
import { analyzeSyntaxTrack, resetSyntaxTrackCache, syntaxTrackCacheKey } from '../../src/features/grammar/domain/syntaxTrack.ts'
import { CSR_SCHEMA_VERSION } from '../../src/features/grammar/domain/syntax/canonicalSyntax.ts'
import { LEARNING_SUPPORT_PROMPT_VERSION } from '../../src/llm/prompts/learningSupportPrompt.ts'
import { LLMProviderError, type GenerateStructuredResult, type LLMProvider } from '../../src/llm/types.ts'

const mockedFetch = vi.mocked(fetchStanzaAnalysis)
const TOKENS = [
  { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2, feats: 'Case=Nom' },
  { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8, feats: 'Mood=Ind|VerbForm=Fin' },
  { id: 3, text: '.', lemma: '.', upos: 'PUNCT', head: 2, deprel: 'punct', start: 8, end: 9 },
]
const LEARNING_JSON = JSON.stringify({
  vocabulary: [{ word: 'works', contextualMeaning: '機能する', kind: 'general' }],
  referenceTranslation: 'それは機能する。',
})

class ScriptedProvider implements LLMProvider {
  calls = 0
  labels: string[] = []
  private readonly behave: (call: number) => Promise<GenerateStructuredResult>
  constructor(behave: (call: number) => Promise<GenerateStructuredResult>) { this.behave = behave }
  async listModels() { return [] }
  async healthCheck() { return { ok: true, message: 'ok' } }
  generateStructured(request: { callLabel?: string }) { this.calls++; this.labels.push(request.callLabel ?? ''); return this.behave(this.calls) }
}
const ok = () => Promise.resolve({ rawText: LEARNING_JSON, elapsedMs: 1 })
const malformed = () => Promise.resolve({ rawText: '{"vocabulary": [', elapsedMs: 1 })
const timeout = () => Promise.reject(new LLMProviderError('Ollama did not respond in time (timeout)'))
const run = (provider: LLMProvider, sentence = 'It works.', model = 'm') => analyzeLearningSupportTrack({ provider, model, sentence, temperature: 0.1 })

beforeEach(() => {
  resetSyntaxAuthorityCache()
  resetSyntaxTrackCache()
  resetLearningSupportCache()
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
    expect(key).toContain('phase5-syntax-1')
    expect(key).toContain('stanza-1.14.0-accurate-dep')
    expect(key).toContain(`csr${CSR_SCHEMA_VERSION}`)
  })
})

describe('Phase 3A learning-support track', () => {
  it('one LLM call returns vocabulary + translation; no structure call is made', async () => {
    const provider = new ScriptedProvider(() => ok())
    const r = await run(provider)
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.result.analysis.vocabulary).toHaveLength(1)
    expect(r.result.analysis.referenceTranslation).toBe('それは機能する。')
    expect(provider.labels).toEqual(['learning-support.initial'])
  })

  it('converts a provider timeout into a failure outcome (never throws) and does not cache it', async () => {
    const provider = new ScriptedProvider((n) => (n === 1 ? timeout() : ok()))
    expect(await run(provider)).toEqual({ success: false, error: 'Ollama did not respond in time (timeout)' })
    expect((await run(provider)).success).toBe(true)
  })

  it('repairs malformed output once; a still-invalid result is reported as invalid and not cached', async () => {
    const provider = new ScriptedProvider((n) => (n <= 2 ? malformed() : ok()))
    const invalid = await run(provider)
    expect(provider.labels).toEqual(['learning-support.initial', 'learning-support.repair.1'])
    expect(invalid.success && invalid.result.meta.schemaValid).toBe(false)
    expect(invalid.success && invalid.result.analysis.vocabulary).toEqual([])
    const retried = await run(provider)
    expect(retried.success && retried.result.meta.schemaValid).toBe(true)
  })

  it('reuses the cached result for the same text / model / temperature, not for a different one', async () => {
    const provider = new ScriptedProvider(() => ok())
    await run(provider)
    await run(provider)
    expect(provider.calls).toBe(1)
    await run(provider, 'It works.', 'm2')
    await run(provider, 'It fails.')
    expect(provider.calls).toBe(3)
  })

  it('a retry re-runs the LLM call only: Stanza is not parsed again', async () => {
    await analyzeSyntaxTrack({ sentence: 'It works.' })
    const provider = new ScriptedProvider((n) => (n === 1 ? timeout() : ok()))
    await run(provider)
    await run(provider)
    await analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })

  it('the cache key carries the track and prompt versions, model, temperature and exact text', () => {
    const key = learningSupportCacheKey({ provider: {} as LLMProvider, model: 'qwen', sentence: 'It works.', temperature: 0.1 })
    expect(key).toBe(`phase3-learning-1|v${LEARNING_SUPPORT_PROMPT_VERSION}|stanza-1.14.0-accurate-dep|qwen|0.1|It works.`) // Phase 5: + parser identity
  })
})

describe('a learning-support failure does not invalidate the syntax result', () => {
  it('after a failed learning-support call the cached syntax result is reused as is', async () => {
    const syntax = await analyzeSyntaxTrack({ sentence: 'It works.' })
    const failed = await run(new ScriptedProvider(() => timeout()))
    expect(failed.success).toBe(false)
    expect(await analyzeSyntaxTrack({ sentence: 'It works.' })).toBe(syntax)
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })
})

describe('Phase 3C: a translation that drops a display-equation placeholder is repaired once', () => {
  const withEq = (translation: string) => Promise.resolve({ rawText: JSON.stringify({ vocabulary: [], referenceTranslation: translation }), elapsedMs: 1 })
  it('repairs when [EQUATION_n] is missing, and keeps the repaired translation', async () => {
    const provider = new ScriptedProvider((n) => (n === 1 ? withEq('重みについて最小化する。') : withEq('[EQUATION_4]を重みについて最小化する。')))
    const r = await run(provider, 'We minimize [EQUATION_4] with respect to the weights.')
    expect(provider.labels).toEqual(['learning-support.initial', 'learning-support.repair.1'])
    expect(r.success && r.result.analysis.referenceTranslation).toBe('[EQUATION_4]を重みについて最小化する。')
  })
  it('a repair that still drops it keeps the valid result (vocabulary is never lost)', async () => {
    const provider = new ScriptedProvider(() => withEq('重みについて最小化する。'))
    const r = await run(provider, 'We minimize [EQUATION_4] with respect to the weights.')
    expect(provider.calls).toBe(2)
    expect(r.success && r.result.meta.schemaValid).toBe(true)
  })
  it('no placeholder in the sentence: no extra call', async () => {
    const provider = new ScriptedProvider(() => ok())
    await run(provider)
    expect(provider.calls).toBe(1)
  })
})
