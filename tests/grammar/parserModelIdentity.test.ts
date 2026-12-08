import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Phase 5 — the parser model identity: the app's expected model (VITE_PGT_STANZA_MODEL, the same
 * variable compose gives the syntax service) is part of every syntax-derived cache key, a response of
 * another model is rejected (and not cached), and an app configured for another model never reuses a
 * cached parse of the previous one.
 */
const TOKENS = (head: number) => [
  { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
  { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head, deprel: 'root', start: 3, end: 8 },
]

function serve(model: string | null) {
  const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ tokens: TOKENS(0), ...(model ? { parser: { stanzaVersion: '1.14.0', model } } : {}) }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function appWith(model: string | undefined) {
  vi.resetModules()
  if (model === undefined) vi.unstubAllEnvs()
  else vi.stubEnv('VITE_PGT_STANZA_MODEL', model)
  const settings = await import('../../src/config/settings.ts')
  const authority = await import('../../src/features/grammar/domain/analyzeSyntaxAuthority.ts')
  const track = await import('../../src/features/grammar/domain/syntaxTrack.ts')
  const learning = await import('../../src/features/grammar/domain/learningSupportTrack.ts')
  return { settings, authority, track, learning }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('parser model identity', () => {
  it('defaults to Bt (adopted in Phase 5); the configured model is in every syntax-derived cache key', async () => {
    const unset = await appWith(undefined)
    expect(unset.settings.STANZA_SYNTAX_MODEL).toBe('accurate-dep')
    const a = await appWith('default')
    expect(a.settings.STANZA_SYNTAX_MODEL).toBe('default')
    expect(a.authority.SYNTAX_AUTHORITY_VERSION).toBe('stanza-1.14.0-default')
    const bt = await appWith('accurate-dep')
    expect(bt.authority.SYNTAX_AUTHORITY_VERSION).toBe('stanza-1.14.0-accurate-dep')
    expect(bt.track.syntaxTrackCacheKey({ sentence: 'It works.' })).toContain('stanza-1.14.0-accurate-dep')
    expect(bt.learning.learningSupportCacheKey({ sentence: 'It works.', model: 'm', temperature: 0 } as never)).toContain('stanza-1.14.0-accurate-dep')
  })

  it('a configured app parses responses of its own model and rejects (without caching) another model', async () => {
    const bt = await appWith('accurate-dep')
    serve('accurate-dep')
    expect((await bt.track.analyzeSyntaxTrack({ sentence: 'It works.' })).syntaxAuthority.status).toBe('ok')
    const wrong = await appWith('accurate-dep')
    const fetchMock = serve('default')
    const first = await wrong.track.analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(first.syntaxAuthority.status).toBe('service-unavailable')
    expect(first.syntaxAuthority.unavailableReason).toContain('runs model "default", the app expects "accurate-dep"')
    await wrong.track.analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(fetchMock).toHaveBeenCalledTimes(2) // the rejection was not cached
  })

  it('switching the model never reuses a parse of the previous model', async () => {
    const a = await appWith('default')
    const fetchA = serve('default')
    await a.track.analyzeSyntaxTrack({ sentence: 'It works.' })
    await a.track.analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(fetchA).toHaveBeenCalledTimes(1) // cached within one model
    const keyA = a.track.syntaxTrackCacheKey({ sentence: 'It works.' })
    const bt = await appWith('accurate-dep')
    const fetchBt = serve('accurate-dep')
    const result = await bt.track.analyzeSyntaxTrack({ sentence: 'It works.' })
    expect(fetchBt).toHaveBeenCalledTimes(1) // parsed again by the new model
    expect(result.syntaxAuthority.status).toBe('ok')
    expect(bt.track.syntaxTrackCacheKey({ sentence: 'It works.' })).not.toBe(keyA)
  })
})
