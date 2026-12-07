import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/grammar/domain/stanzaSyntaxClient.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/grammar/domain/stanzaSyntaxClient.ts')>(
    '../../src/features/grammar/domain/stanzaSyntaxClient.ts',
  )
  return { ...actual, fetchStanzaAnalysis: vi.fn() }
})

import { fetchStanzaAnalysis, StanzaSyntaxUnavailableError } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import { resetSyntaxAuthorityCache } from '../../src/features/grammar/domain/analyzeSyntaxAuthority.ts'
import {
  chooseEquationRepresentation,
  selectGrammarAnalysisProjections,
  sourceWordsWithChangedPos,
} from '../../src/features/grammar/domain/equationRepresentationSelection.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { withoutEquationSurrogates } from '../../src/features/grammar/domain/scientificTextShielding.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'

const mockedFetch = vi.mocked(fetchStanzaAnalysis)

/** Builds tokens over `text` from [word, upos, head, deprel, feats?] in order (offsets by
 * sequential position, like a real tokenizer). */
function tokens(text: string, spec: Array<[string, string, number, string, string?]>): StanzaToken[] {
  let cursor = 0
  return spec.map(([word, upos, head, deprel, feats], i) => {
    const start = text.indexOf(word, cursor)
    if (start < 0) throw new Error(`"${word}" not found in "${text}"`)
    cursor = start + word.length
    return { id: i + 1, text: word, lemma: word.toLowerCase(), upos, head, deprel, start, end: cursor, feats: feats ?? null }
  })
}

describe('withoutEquationSurrogates', () => {
  it('removes the surrogate by its recorded range and records the source equation as not analyzed', () => {
    const source = 'The update rule [式 (6)] converges for small step sizes.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('The update rule the formula converges for small step sizes.')
    const d = withoutEquationSurrogates(p)
    expect(d.text).toBe('The update rule converges for small step sizes.')
    expect(d.syntheticRunSourceRanges ?? []).toEqual([])
    const removed = (d.removedSourceRanges ?? []).filter((r) => r.kind === 'equation-not-analyzed')
    expect(removed.map((r) => source.slice(r.sourceStart, r.sourceEnd))).toEqual(['[式 (6)]'])
    // every copied character still maps to the same source character
    for (let i = 0; i < d.text.length; i++) {
      const s = d.sourceIndexOf[i]
      if (s !== null && s !== undefined) expect(source[s]).toBe(d.text[i])
    }
  })

  it('leaves no space before following punctuation', () => {
    expect(withoutEquationSurrogates(projectSentenceForGrammarAnalysis('The estimator is [式 (5)].')).text).toBe('The estimator is.')
    expect(withoutEquationSurrogates(projectSentenceForGrammarAnalysis('The score, defined by [式 (3)], approaches unity.')).text)
      .toBe('The score, defined by, approaches unity.')
  })

  it('keeps a source that itself says "the formula" (works from ranges, not spelling)', () => {
    const p = projectSentenceForGrammarAnalysis('We rewrite the formula in [式 (3)] as a sum.')
    expect(withoutEquationSurrogates(p).text).toBe('We rewrite the formula in as a sum.')
  })

  it('is the identity when there is no surrogate', () => {
    const p = projectSentenceForGrammarAnalysis('The proposed index improves separability.')
    expect(withoutEquationSurrogates(p)).toBe(p)
  })
})

describe('chooseEquationRepresentation', () => {
  it('drops the equation when the surrogate re-tags a preceding source noun and the rest is a complete clause', () => {
    const p = projectSentenceForGrammarAnalysis('The update rule [式 (6)] converges.')
    const d = withoutEquationSurrogates(p)
    const withSurrogate = tokens(p.text, [
      ['The', 'DET', 2, 'det'], ['update', 'NOUN', 3, 'nsubj'], ['rule', 'VERB', 0, 'root'], ['the', 'DET', 5, 'det'],
      ['formula', 'NOUN', 6, 'nsubj'], ['converges', 'VERB', 3, 'ccomp'], ['.', 'PUNCT', 3, 'punct'],
    ])
    const withoutEquation = tokens(d.text, [
      ['The', 'DET', 3, 'det'], ['update', 'NOUN', 3, 'compound'], ['rule', 'NOUN', 4, 'nsubj'], ['converges', 'VERB', 0, 'root', 'Mood=Ind|Tense=Pres|VerbForm=Fin'],
      ['.', 'PUNCT', 4, 'punct'],
    ])
    expect(sourceWordsWithChangedPos({ projection: p, tokens: withSurrogate }, { projection: d, tokens: withoutEquation })).toEqual(['rule'])
    expect(chooseEquationRepresentation({ projection: p, tokens: withSurrogate }, { projection: d, tokens: withoutEquation })).toBe('without-equation')
  })

  it('keeps the surrogate when no source word changes part of speech (equation as object)', () => {
    const p = projectSentenceForGrammarAnalysis('We minimize [式 (4)] with care.')
    const d = withoutEquationSurrogates(p)
    const withSurrogate = tokens(p.text, [
      ['We', 'PRON', 2, 'nsubj'], ['minimize', 'VERB', 0, 'root'], ['the', 'DET', 4, 'det'], ['formula', 'NOUN', 2, 'obj'],
      ['with', 'ADP', 6, 'case'], ['care', 'NOUN', 2, 'obl'], ['.', 'PUNCT', 2, 'punct'],
    ])
    const withoutEquation = tokens(d.text, [
      ['We', 'PRON', 2, 'nsubj'], ['minimize', 'VERB', 0, 'root'], ['with', 'ADP', 4, 'case'], ['care', 'NOUN', 2, 'obl'], ['.', 'PUNCT', 2, 'punct'],
    ])
    expect(chooseEquationRepresentation({ projection: p, tokens: withSurrogate }, { projection: d, tokens: withoutEquation })).toBe('surrogate')
  })

  it('keeps the surrogate when leaving the equation out removes the subject (equation as subject)', () => {
    const p = projectSentenceForGrammarAnalysis('[式 (3)] gives the posterior.')
    const d = withoutEquationSurrogates(p)
    expect(d.text).toBe('gives the posterior.')
    const withSurrogate = tokens(p.text, [
      ['the', 'DET', 2, 'det'], ['formula', 'NOUN', 3, 'nsubj'], ['gives', 'VERB', 0, 'root'], ['the', 'DET', 5, 'det'],
      ['posterior', 'NOUN', 3, 'obj'], ['.', 'PUNCT', 3, 'punct'],
    ])
    const withoutEquation = tokens(d.text, [
      ['gives', 'NOUN', 0, 'root'], ['the', 'DET', 3, 'det'], ['posterior', 'NOUN', 1, 'nmod'], ['.', 'PUNCT', 1, 'punct'],
    ])
    expect(sourceWordsWithChangedPos({ projection: p, tokens: withSurrogate }, { projection: d, tokens: withoutEquation })).toEqual(['gives'])
    expect(chooseEquationRepresentation({ projection: p, tokens: withSurrogate }, { projection: d, tokens: withoutEquation })).toBe('surrogate')
  })
})

describe('selectGrammarAnalysisProjections', () => {
  beforeEach(() => {
    resetSyntaxAuthorityCache()
    mockedFetch.mockReset()
  })

  it('does not parse at all for a sentence without display equations', async () => {
    const result = await selectGrammarAnalysisProjections('The proposed index improves separability.')
    expect(result.representation).toBe('none')
    expect(result.projection.text).toBe('The proposed index improves separability.')
    expect(mockedFetch).not.toHaveBeenCalled()
  })

  it('keeps the surrogate when the parser is unavailable', async () => {
    mockedFetch.mockRejectedValue(new StanzaSyntaxUnavailableError('down'))
    const result = await selectGrammarAnalysisProjections('The update rule [式 (6)] converges.')
    expect(result.representation).toBe('surrogate')
    expect(result.projection.text).toBe('The update rule the formula converges.')
  })

  it('applies the same choice to the ReadingGuide projection', async () => {
    mockedFetch.mockImplementation(async (text: string) => {
      if (text.includes('formula')) {
        return { tokens: tokens(text, [
          ['The', 'DET', 2, 'det'], ['update', 'NOUN', 3, 'nsubj'], ['rule', 'VERB', 0, 'root'], ['the', 'DET', 5, 'det'],
          ['formula', 'NOUN', 6, 'nsubj'], ['converges', 'VERB', 3, 'ccomp'], ['.', 'PUNCT', 3, 'punct'],
        ]) }
      }
      return { tokens: tokens(text, [
        ['The', 'DET', 3, 'det'], ['update', 'NOUN', 3, 'compound'], ['rule', 'NOUN', 4, 'nsubj'], ['converges', 'VERB', 0, 'root', 'VerbForm=Fin'],
        ['.', 'PUNCT', 4, 'punct'],
      ]) }
    })
    const result = await selectGrammarAnalysisProjections('The update rule [式 (6)] converges.')
    expect(result.representation).toBe('without-equation')
    expect(result.projection.text).toBe('The update rule converges.')
    // Phase 3C: the LLM text keeps the equation (source-faithful), whatever the analysis representation
    expect(result.llmProjection.text).toBe('The update rule [EQUATION_6] converges.')
    expect(mockedFetch).toHaveBeenCalledTimes(2)
  })
})
