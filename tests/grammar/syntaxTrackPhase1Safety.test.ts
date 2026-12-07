import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/grammar/domain/stanzaSyntaxClient.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/grammar/domain/stanzaSyntaxClient.ts')>(
    '../../src/features/grammar/domain/stanzaSyntaxClient.ts',
  )
  return { ...actual, fetchStanzaAnalysis: vi.fn() }
})

import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import { resetSyntaxAuthorityCache } from '../../src/features/grammar/domain/analyzeSyntaxAuthority.ts'
import { analyzeSyntaxTrack, resetSyntaxTrackCache } from '../../src/features/grammar/domain/syntaxTrack.ts'

/**
 * Phase 1 safety policy of the syntax pipeline (ported in Phase 3A from the removed combined
 * analyzer analyzeSentenceWithSyntaxAuthority.ts; the syntax track never receives LLM output, so
 * the former "no Qwen syntax fallback" checks reduce to: no parse -> EMPTY core):
 * - "no main-clause predicate" and "syntax service unavailable" are distinct statuses;
 * - an unavailable syntax service yields an EMPTY core (nothing else can fill it);
 * - a transient service outage is never cached; a deterministic no-main-predicate result is;
 * - grounding invariants withhold a whole inconsistent core.
 */

const mockedFetch = vi.mocked(fetchStanzaAnalysis)

const TITLE = 'Bayesian logistic regression for risk models.'
const TITLE_TOKENS = [
  { id: 1, text: 'Bayesian', lemma: 'Bayesian', upos: 'ADJ', head: 3, deprel: 'amod', start: 0, end: 8 },
  { id: 2, text: 'logistic', lemma: 'logistic', upos: 'ADJ', head: 3, deprel: 'amod', start: 9, end: 17 },
  { id: 3, text: 'regression', lemma: 'regression', upos: 'NOUN', head: 0, deprel: 'root', start: 18, end: 28 },
  { id: 4, text: 'for', lemma: 'for', upos: 'ADP', head: 6, deprel: 'case', start: 29, end: 32 },
  { id: 5, text: 'risk', lemma: 'risk', upos: 'NOUN', head: 6, deprel: 'compound', start: 33, end: 37 },
  { id: 6, text: 'models', lemma: 'model', upos: 'NOUN', head: 3, deprel: 'nmod', start: 38, end: 44 },
  { id: 7, text: '.', lemma: '.', upos: 'PUNCT', head: 3, deprel: 'punct', start: 44, end: 45 },
]

const SENTENCE = 'It works.'
const SENTENCE_TOKENS = [
  { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
  { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8 },
  { id: 3, text: '.', lemma: '.', upos: 'PUNCT', head: 2, deprel: 'punct', start: 8, end: 9 },
]

beforeEach(() => {
  resetSyntaxTrackCache()
  resetSyntaxAuthorityCache()
  mockedFetch.mockReset()
})

describe('Phase 1: paper title (no main-clause predicate)', () => {
  it('reports no-main-predicate and exposes an EMPTY core with the parse tokens', async () => {
    mockedFetch.mockResolvedValue({ tokens: TITLE_TOKENS })
    const r = await analyzeSyntaxTrack({ sentence: TITLE })
    expect(r.syntaxAuthority.source).toBe('stanza')
    expect(r.syntaxAuthority.status).toBe('no-main-predicate')
    expect(r.coreSet.predicateCores).toEqual([])
    expect(r.core.subject).toBeNull()
    expect(r.core.verb).toBeNull()
    expect(r.stanzaTokens).toEqual(TITLE_TOKENS)
  })
})

describe('Phase 1: no syntax without a parse', () => {
  it('when the syntax service is unavailable, the core is EMPTY', async () => {
    mockedFetch.mockRejectedValue(new StanzaSyntaxUnavailableError('Stanza syntax service is unreachable'))
    const r = await analyzeSyntaxTrack({ sentence: SENTENCE })
    expect(r.syntaxAuthority).toMatchObject({ source: 'unavailable', status: 'service-unavailable' })
    expect(r.coreSet.predicateCores).toEqual([])
    expect(r.core.verb).toBeNull()
    expect(r.stanzaTokens).toBeNull()
  })

  it('a successful Stanza parse is the core', async () => {
    mockedFetch.mockResolvedValue({ tokens: SENTENCE_TOKENS })
    const r = await analyzeSyntaxTrack({ sentence: SENTENCE })
    expect(r.syntaxAuthority.status).toBe('ok')
    expect(r.core.subject?.text).toBe('It')
    expect(r.core.verb?.text).toBe('works')
  })
})

describe('Phase 1: cache never sticks to a transient syntax-service outage', () => {
  it('re-runs after a service-unavailable result, and then serves the recovered parse', async () => {
    mockedFetch.mockRejectedValueOnce(new StanzaSyntaxUnavailableError('temporarily down'))
    const first = await analyzeSyntaxTrack({ sentence: SENTENCE })
    expect(first.syntaxAuthority.status).toBe('service-unavailable')
    mockedFetch.mockResolvedValueOnce({ tokens: SENTENCE_TOKENS })
    const second = await analyzeSyntaxTrack({ sentence: SENTENCE })
    expect(second.syntaxAuthority.status).toBe('ok')
    expect(second.core.verb?.text).toBe('works')
  })

  it('caches a no-main-predicate result (deterministic) for a repeat selection', async () => {
    mockedFetch.mockResolvedValue({ tokens: TITLE_TOKENS })
    await analyzeSyntaxTrack({ sentence: TITLE })
    await analyzeSyntaxTrack({ sentence: TITLE })
    expect(mockedFetch).toHaveBeenCalledTimes(1)
  })
})

describe('Phase 1: grounding invariants gate the Stanza core', () => {
  it('a core whose verb lands inside a word is withheld as validation-failed, never partially shown', async () => {
    // Deliberately inconsistent tokens: the verb token's offsets point INSIDE "revision".
    const text = 'The revision works.'
    mockedFetch.mockResolvedValue({
      tokens: [
        { id: 1, text: 'The', lemma: 'the', upos: 'DET', head: 2, deprel: 'det', start: 0, end: 3 },
        { id: 2, text: 'revision', lemma: 'revision', upos: 'NOUN', head: 3, deprel: 'nsubj', start: 4, end: 12 },
        { id: 3, text: 'is', lemma: 'be', upos: 'AUX', head: 0, deprel: 'root', start: 7, end: 9 },
      ],
    })
    const r = await analyzeSyntaxTrack({ sentence: text })
    expect(r.syntaxAuthority.status).toBe('validation-failed')
    expect(r.syntaxAuthority.rejectedElements.length).toBeGreaterThan(0)
    expect(r.core.verb).toBeNull()
    expect(r.core.pattern).toBe('other')
  })
})
