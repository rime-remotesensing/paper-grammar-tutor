import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/grammar/domain/stanzaSyntaxClient.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/grammar/domain/stanzaSyntaxClient.ts')>(
    '../../src/features/grammar/domain/stanzaSyntaxClient.ts',
  )
  return { ...actual, fetchStanzaAnalysis: vi.fn() }
})

import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import { analyzeSyntaxAuthority, resetSyntaxAuthorityCache } from '../../src/features/grammar/domain/analyzeSyntaxAuthority.ts'
import { resolveSyntax } from '../../src/features/grammar/domain/syntaxTrack.ts'

const mockedFetch = vi.mocked(fetchStanzaAnalysis)

describe('analyzeSyntaxAuthority failure policy', () => {
  beforeEach(() => {
    resetSyntaxAuthorityCache()
    mockedFetch.mockClear()
  })

  // Phase 5: analyzeSyntaxAuthority only fetches and caches; the core set and every status derived
  // from the parse are computed once, from the CSR, by resolveSyntax (syntaxTrack.ts).
  it('returns status "ok" with the tokens; resolveSyntax derives the canonical core set', async () => {
    mockedFetch.mockResolvedValue({
      tokens: [
        { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
        { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8 },
        { id: 3, text: '.', lemma: '.', upos: 'PUNCT', head: 2, deprel: 'punct', start: 8, end: 9 },
      ],
    })
    const result = await analyzeSyntaxAuthority('It works.')
    expect(result.status).toBe('ok')
    if (result.status === 'ok') expect(result.tokens).toHaveLength(3)
    const resolved = await resolveSyntax({ sentence: 'It works.' })
    expect(resolved.meta.status).toBe('ok')
    expect(resolved.coreSet.predicateCores).toHaveLength(1)
    expect(resolved.coreSet.predicateCores[0]!.verb?.text).toBe('works')
  })

  it('never fabricates a plausible result when the service is unreachable', async () => {
    mockedFetch.mockRejectedValue(new StanzaSyntaxUnavailableError('Stanza syntax service is unreachable'))
    const result = await analyzeSyntaxAuthority('It works.')
    expect(result.status).toBe('unavailable')
    if (result.status === 'unavailable') expect(result.reasonCode).toBe('service-unavailable')
  })

  it('reports unavailable when Stanza returns no tokens', async () => {
    mockedFetch.mockResolvedValue({ tokens: [] })
    const result = await analyzeSyntaxAuthority('...')
    expect(result.status).toBe('unavailable')
    if (result.status === 'unavailable') expect(result.reasonCode).toBe('service-unavailable')
  })

  // Phase 1 spec change (replaces "reports unavailable when no main-clause predicate is found"):
  // a successful parse without a main-clause predicate (a title, heading, noun phrase) is a
  // normal result and must never be conflated with a service failure.
  it('reports no-main-predicate (not unavailable) for a successful parse with no predicate-like root', async () => {
    const tokens = [
      { id: 1, text: 'Bayesian', lemma: 'Bayesian', upos: 'ADJ', head: 3, deprel: 'amod', start: 0, end: 8 },
      { id: 2, text: 'logistic', lemma: 'logistic', upos: 'ADJ', head: 3, deprel: 'amod', start: 9, end: 17 },
      { id: 3, text: 'regression', lemma: 'regression', upos: 'NOUN', head: 0, deprel: 'root', start: 18, end: 28 },
      { id: 4, text: '.', lemma: '.', upos: 'PUNCT', head: 3, deprel: 'punct', start: 28, end: 29 },
    ]
    mockedFetch.mockResolvedValue({ tokens })
    const resolved = await resolveSyntax({ sentence: 'Bayesian logistic regression.' })
    expect(resolved.meta.status).toBe('no-main-predicate')
    expect(resolved.meta.source).toBe('stanza')
    expect(resolved.tokens).toEqual(tokens)
    expect(resolved.syntax?.units[0]?.kind).toBe('nounPhrase')
  })

  it('caches a no-main-predicate result like any other deterministic parse', async () => {
    mockedFetch.mockResolvedValue({
      tokens: [{ id: 1, text: 'Nothing', lemma: 'nothing', upos: 'PRON', head: 0, deprel: 'dep', start: 0, end: 7 }],
    })
    expect((await resolveSyntax({ sentence: 'Nothing' })).meta.status).toBe('no-main-predicate')
    expect((await resolveSyntax({ sentence: 'Nothing' })).meta.status).toBe('no-main-predicate')
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })

  it('caches a successful result: repeat calls for the same text make exactly one HTTP call', async () => {
    mockedFetch.mockResolvedValue({
      tokens: [
        { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
        { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8 },
      ],
    })
    await analyzeSyntaxAuthority('It works.')
    await analyzeSyntaxAuthority('It works.')
    await analyzeSyntaxAuthority('It works.')
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })

  it('never caches a failed lookup: a later call retries the service', async () => {
    mockedFetch.mockRejectedValueOnce(new StanzaSyntaxUnavailableError('temporarily down'))
    const first = await analyzeSyntaxAuthority('It works.')
    expect(first.status).toBe('unavailable')

    mockedFetch.mockResolvedValueOnce({
      tokens: [
        { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
        { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8 },
      ],
    })
    const second = await analyzeSyntaxAuthority('It works.')
    expect(second.status).toBe('ok')
    expect(mockedFetch).toHaveBeenCalledTimes(2)
  })
})
