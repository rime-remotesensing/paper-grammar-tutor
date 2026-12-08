import { describe, expect, it } from 'vitest'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'
import { buildClauseTree } from '../../src/features/grammar/domain/syntax/clauseTree.ts'

/**
 * Phase 5 — requirements the removed Structure Tree tests (stanzaStructureTree*.test.ts, Prototype
 * 2.6G2–2.8) protected, re-stated against the CSR-based Tree builder on small hand-written UD parses
 * (the recorded-parse invariants of clauseTree.test.ts cover single ownership, coverage, grounding,
 * order and skeleton agreement over the 96-sentence corpus and the other development inputs).
 */
type Row = [string, string, number, string, string?]
/** Tokens from [text, upos, head, deprel, feats?] rows; offsets from single spaces, punctuation attached. */
function parse(rows: Row[]): { text: string; tokens: StanzaToken[] } {
  let text = ''
  const tokens = rows.map(([w, upos, head, deprel, feats], i) => {
    if (text && !/^[.,;:)\]]$/.test(w) && !text.endsWith('(')) text += ' '
    const start = text.length
    text += w
    return { id: i + 1, text: w, lemma: w.toLowerCase(), upos, head, deprel, start, end: text.length, feats: feats ?? null }
  })
  return { text, tokens }
}
const flat = (ns: readonly StructureTreeNode[]): StructureTreeNode[] => ns.flatMap((n) => [n, ...flat(n.children)])
const shownText = (n: StructureTreeNode) => (n.presentationSpan ?? n).text

describe('Structure Tree requirements carried over from the removed Tree tests', () => {
  it('every node keeps the span contract: text is the source slice of [start, end) (presentation too)', () => {
    const { text, tokens } = parse([['The', 'DET', 2, 'det'], ['samples', 'NOUN', 5, 'nsubj:pass'], ['that', 'PRON', 4, 'nsubj'], ['remained', 'VERB', 2, 'acl:relcl'], ['were', 'AUX', 6, 'aux:pass'], ['analyzed', 'VERB', 0, 'root'], ['.', 'PUNCT', 6, 'punct']])
    for (const n of flat(buildClauseTree(text, tokens))) {
      if (n.text) expect(text.slice(n.start, n.end)).toBe(n.text)
      if (n.presentationSpan?.text) expect(text.slice(n.presentationSpan.start, n.presentationSpan.end)).toBe(n.presentationSpan.text)
    }
  })

  it('an existential "there" is one expletive row; a locative "there" stays an ordinary modifier', () => {
    const ex = parse([['There', 'PRON', 2, 'expl'], ['is', 'VERB', 0, 'root'], ['strong', 'ADJ', 4, 'amod'], ['covariance', 'NOUN', 2, 'nsubj'], ['.', 'PUNCT', 2, 'punct']])
    const exNodes = flat(buildClauseTree(ex.text, ex.tokens))
    expect(exNodes.filter((n) => n.text === 'There').map((n) => n.role)).toEqual(['expletive'])
    expect(exNodes.find((n) => n.role === 'subject')?.text).toBe('strong covariance')
    const loc = parse([['The', 'DET', 2, 'det'], ['book', 'NOUN', 4, 'nsubj'], ['is', 'AUX', 4, 'cop'], ['there', 'ADV', 0, 'root'], ['.', 'PUNCT', 4, 'punct']])
    expect(flat(buildClauseTree(loc.text, loc.tokens)).some((n) => n.role === 'expletive')).toBe(false)
  })

  it('a clause marker is shown once, on the clause, never fused into or labelled as the subject', () => {
    const { text, tokens } = parse([['If', 'SCONJ', 3, 'mark'], ['errors', 'NOUN', 3, 'nsubj'], ['grow', 'VERB', 6, 'advcl'], [',', 'PUNCT', 3, 'punct'], ['we', 'PRON', 6, 'nsubj'], ['stop', 'VERB', 0, 'root'], ['.', 'PUNCT', 6, 'punct']])
    const nodes = flat(buildClauseTree(text, tokens))
    const clause = nodes.find((n) => n.clauseType === 'adverbial')!
    expect(clause.marker?.text).toBe('If')
    expect(clause.clauseLabel).toBe('副詞節（従属節）')
    expect(nodes.filter((n) => n.role === 'subject').map(shownText)).toEqual(['errors', 'we'])
    expect(nodes.filter((n) => n.marker?.text === 'If')).toHaveLength(1)
  })

  it('a subordinate clause inside a subordinate clause nests at its own depth', () => {
    const { text, tokens } = parse([['We', 'PRON', 2, 'nsubj'], ['stopped', 'VERB', 0, 'root'], ['because', 'SCONJ', 5, 'mark'], ['errors', 'NOUN', 5, 'nsubj'], ['grew', 'VERB', 2, 'advcl'], ['when', 'SCONJ', 8, 'mark'], ['rain', 'NOUN', 8, 'nsubj'], ['fell', 'VERB', 5, 'advcl'], ['.', 'PUNCT', 2, 'punct']])
    const outer = flat(buildClauseTree(text, tokens)).find((n) => n.marker?.text === 'because')!
    expect(flat(outer.children).some((n) => n.marker?.text === 'when')).toBe(true)
  })

  it('coordinated clauses keep their connector ("but" / "or") once, as grouped branches', () => {
    for (const cc of ['but', 'or']) {
      const { text, tokens } = parse([['Rain', 'NOUN', 2, 'nsubj'], ['fell', 'VERB', 0, 'root'], [',', 'PUNCT', 7, 'punct'], [cc, 'CCONJ', 7, 'cc'], ['the', 'DET', 6, 'det'], ['slopes', 'NOUN', 7, 'nsubj'], ['held', 'VERB', 2, 'conj'], ['.', 'PUNCT', 2, 'punct']])
      const nodes = flat(buildClauseTree(text, tokens))
      expect(nodes.filter((n) => n.connector?.text === cc)).toHaveLength(1)
      expect(nodes.filter((n) => n.role === 'subject').map(shownText)).toEqual(['Rain', 'the slopes'])
    }
  })

  it('a coordinated participle without its own auxiliary shares the first predicate\'s auxiliary (reference only)', () => {
    const { text, tokens } = parse([['Data', 'NOUN', 3, 'nsubj:pass'], ['were', 'AUX', 3, 'aux:pass', 'Mood=Ind|Tense=Past|VerbForm=Fin'], ['collected', 'VERB', 0, 'root', 'Tense=Past|VerbForm=Part|Voice=Pass'], ['and', 'CCONJ', 5, 'cc'], ['converted', 'VERB', 3, 'conj', 'Tense=Past|VerbForm=Part|Voice=Pass'], ['.', 'PUNCT', 3, 'punct']])
    const conv = flat(buildClauseTree(text, tokens)).find((n) => n.role === 'coordinatedPredicate')!
    expect(conv.text).toBe('converted')
    expect(conv.connector?.text).toBe('and')
    expect(conv.sharedAuxiliarySpan?.text).toBe('were') // a passive auxiliary is shared like any auxiliary
    const modal = parse([['We', 'PRON', 3, 'nsubj'], ['can', 'AUX', 3, 'aux', 'VerbForm=Fin'], ['collect', 'VERB', 0, 'root', 'VerbForm=Inf'], ['and', 'CCONJ', 5, 'cc'], ['analyze', 'VERB', 3, 'conj', 'VerbForm=Inf'], ['data', 'NOUN', 5, 'obj'], ['.', 'PUNCT', 3, 'punct']])
    expect(flat(buildClauseTree(modal.text, modal.tokens)).find((n) => n.role === 'coordinatedPredicate')!.sharedAuxiliarySpan?.text).toBe('can')
  })

  it('an adverb inside the verb group is not repeated as its own modifier row', () => {
    const { text, tokens } = parse([['Factors', 'NOUN', 4, 'nsubj:pass'], ['were', 'AUX', 4, 'aux:pass'], ['initially', 'ADV', 4, 'advmod'], ['selected', 'VERB', 0, 'root'], ['.', 'PUNCT', 4, 'punct']])
    const nodes = flat(buildClauseTree(text, tokens))
    expect(nodes.find((n) => n.role === 'predicate')?.text).toBe('were initially selected')
    expect(nodes.some((n) => n.text === 'initially')).toBe(false)
  })

  it('a colon explanation with one item is an aside, not a list; two or more items are a list', () => {
    const one = parse([['The', 'DET', 2, 'det'], ['reason', 'NOUN', 4, 'nsubj'], ['is', 'AUX', 4, 'cop'], ['simple', 'ADJ', 0, 'root'], [':', 'PUNCT', 7, 'punct'], ['the', 'DET', 7, 'det'], ['noise', 'NOUN', 4, 'appos'], ['.', 'PUNCT', 4, 'punct']])
    const n1 = flat(buildClauseTree(one.text, one.tokens))
    expect(n1.some((n) => n.role === 'enumeration')).toBe(false)
    expect(n1.find((n) => n.text === 'the noise')?.role).toBe('supplement')
    const two = parse([['It', 'PRON', 2, 'nsubj'], ['has', 'VERB', 0, 'root'], ['two', 'NUM', 4, 'nummod'], ['parts', 'NOUN', 2, 'obj'], [':', 'PUNCT', 6, 'punct'], ['encoder', 'NOUN', 4, 'appos'], ['and', 'CCONJ', 8, 'cc'], ['decoder', 'NOUN', 6, 'conj'], ['.', 'PUNCT', 2, 'punct']])
    const list = flat(buildClauseTree(two.text, two.tokens)).find((n) => n.role === 'enumeration')!
    expect(list.children.map((m) => [m.text, m.connector?.text ?? null])).toEqual([['encoder', null], ['decoder', 'and']])
  })

  it('a parenthetical citation is left out of every row; the content around it is kept', () => {
    const { text, tokens } = parse([['Skill', 'NOUN', 2, 'nsubj'], ['depends', 'VERB', 0, 'root'], ['on', 'ADP', 4, 'case'], ['magnitude', 'NOUN', 2, 'obl'], ['(', 'PUNCT', 6, 'punct'], ['Ito', 'PROPN', 4, 'appos'], ['et', 'X', 8, 'cc'], ['al.', 'X', 6, 'conj'], ['2023', 'NUM', 6, 'nmod:tmod'], [')', 'PUNCT', 6, 'punct'], ['.', 'PUNCT', 2, 'punct']])
    const nodes = flat(buildClauseTree(text, tokens))
    expect(nodes.some((n) => /Ito|2023/.test(shownText(n)))).toBe(false)
    expect(nodes.find((n) => n.role === 'modifier')?.text).toBe('on magnitude')
  })

  it('a relative clause carries the span of the noun phrase it modifies (its antecedent)', () => {
    const { text, tokens } = parse([['The', 'DET', 2, 'det'], ['stations', 'NOUN', 6, 'nsubj:pass'], ['that', 'PRON', 4, 'nsubj'], ['recorded', 'VERB', 2, 'acl:relcl'], ['were', 'AUX', 6, 'aux:pass'], ['kept', 'VERB', 0, 'root'], ['.', 'PUNCT', 6, 'punct']])
    const nodes = flat(buildClauseTree(text, tokens))
    const rel = nodes.find((n) => n.role === 'relativeClause')!
    expect(rel.antecedentSpan?.text).toBe('The stations')
    expect(shownText(nodes.find((n) => n.role === 'subject')!)).toBe('The stations')
  })
})
