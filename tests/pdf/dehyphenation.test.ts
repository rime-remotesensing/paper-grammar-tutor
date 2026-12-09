import { describe, expect, it } from 'vitest'
import { decideLineEndHyphen, documentWordsOf, replaceLigatures, type HyphenationLexicon } from '../../src/features/pdf/domain/dehyphenation.ts'
import { normalizePdfSelectionText } from '../../src/features/pdf/utils/pdfTextNormalize.ts'
import { joinFragmentTexts } from '../../src/features/pdf/domain/fragmentJoin.ts'
import { buildNuisancePredicate } from '../../src/features/pdf/domain/crossPageSelection.ts'

/** Phase 6.1 — line-end / page-end hyphens, ligatures, and the page-number filter of service text. */
const lexicon = (documentLines: string[], dictionary: string[]): HyphenationLexicon => ({
  documentWords: documentWordsOf(documentLines),
  dictionary: new Set(dictionary),
})

describe('line-end hyphen decision', () => {
  const lex = lexicon(
    ['the learned representations are stable', 'a mini-batch of examples', 'highway networks [4, 5] are compared'],
    ['accomplishes', 'retrieval', 'subproblem'],
  )
  it('joins a broken word the paper writes elsewhere', () => {
    expect(decideLineEndHyphen('rep', 'resentations', lex)).toBe('join')
    expect(decideLineEndHyphen('high', 'way', lex)).toBe('join')
  })
  it('keeps the hyphen of a compound the paper writes hyphenated', () => {
    expect(decideLineEndHyphen('mini', 'batch', lex)).toBe('keep')
  })
  it('falls back to the word list: a word joins, a non-word keeps its hyphen', () => {
    expect(decideLineEndHyphen('ac', 'complishes', lex)).toBe('join')
    expect(decideLineEndHyphen('best', 'performing', lex)).toBe('keep')
  })
  it('joins a plural / third-person form of a known word', () => {
    expect(decideLineEndHyphen('subprob', 'lems', lex)).toBe('join')
  })
  it('keeps a hyphen next to digits or symbols', () => {
    expect(decideLineEndHyphen('152', 'layer', lex)).toBe('keep')
    expect(decideLineEndHyphen('CIFAR', '10', lex)).toBe('keep')
  })
  it('without a lexicon, joins as before Phase 6.1', () => {
    expect(decideLineEndHyphen('signifi', 'cant', null)).toBe('join')
  })
  it('a word cut by the line end is not taken as evidence', () => {
    expect(documentWordsOf(['the rep-']).has('rep')).toBe(false)
  })
})

describe('normalizePdfSelectionText', () => {
  const lex = lexicon(['representations'], ['performing'])
  it('resolves each line-end hyphen and keeps digit compounds', () => {
    expect(normalizePdfSelectionText('deep rep-\nresentations of the best-\nperforming 152-\nlayer net', lex)).toBe('deep representations of the best-performing 152-layer net')
  })
  it('spells typographic ligatures as letters', () => {
    expect(normalizePdfSelectionText('classiﬁcation of ﬂows', null)).toBe('classification of flows')
    expect(replaceLigatures('eﬀect ﬃ')).toBe('effect ffi')
  })
})

describe('joinFragmentTexts across a page boundary', () => {
  const lex = lexicon(['highway networks'], [])
  it('joins a word broken over the page break when the lexicon knows it', () => {
    expect(joinFragmentTexts(['In addition, high-', 'way networks have'], lex)).toBe('In addition, highway networks have')
  })
  it('keeps the hyphen as printed without a lexicon', () => {
    expect(joinFragmentTexts(['In addition, high-', 'way networks have'])).toBe('In addition, high-way networks have')
  })
})

describe('nuisance filter of service-reconstructed text', () => {
  const classified = [{ text: '2', classification: 'PAGE_NUMBER' }, { text: 'Published as a conference paper', classification: 'REPEATED_HEADER' }]
  it('keeps a section number equal to the page number when page numbers are left to the service', () => {
    expect(buildNuisancePredicate(classified, { pageNumbers: false })('2')).toBe(false)
    expect(buildNuisancePredicate(classified)('2')).toBe(true)
  })
  it('still removes repeated headers', () => {
    expect(buildNuisancePredicate(classified, { pageNumbers: false })('published as a conference paper')).toBe(true)
  })
})
