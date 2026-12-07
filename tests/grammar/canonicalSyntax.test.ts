import { describe, expect, it } from 'vitest'
import { buildCanonicalSyntax, splitUnits } from '../../src/features/grammar/domain/syntax/buildCanonicalSyntax.ts'
import { topPredicateOf } from '../../src/features/grammar/domain/syntax/canonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from '../../src/features/grammar/domain/syntax/legacyProjection.ts'
import { buildPhraseTreeForSyntax } from '../../src/features/grammar/domain/syntax/phraseStructureTree.ts'
import { checkSkeletonTreeConsistency, relabelUncertainSubjects } from '../../src/features/grammar/domain/syntax/skeletonTreeConsistency.ts'
import { buildSyntaxView } from '../../src/features/grammar/domain/syntax/syntaxView.ts'
import { buildSentenceCoreSetFromStanzaTokens, type StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import { projectPrimaryCore } from '../../src/features/grammar/domain/sentenceCoreSet.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { projectionFromSource } from '../../src/features/grammar/domain/textProjection.ts'
import type { SyntaxAuthorityMeta } from '../../src/features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts'

/** Tokens over `text` from [word, upos, head, deprel, feats?]; offsets by sequential search. */
function toks(text: string, spec: Array<[string, string, number, string, string?]>): StanzaToken[] {
  let cursor = 0
  return spec.map(([word, upos, head, deprel, feats], i) => {
    const start = text.indexOf(word, cursor)
    if (start < 0) throw new Error(`"${word}" not in "${text}"`)
    cursor = start + word.length
    return { id: i + 1, text: word, lemma: word.toLowerCase(), upos, head, deprel, start, end: cursor, feats: feats ?? null }
  })
}

const OK: SyntaxAuthorityMeta = { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }
const NMP: SyntaxAuthorityMeta = { source: 'stanza', status: 'no-main-predicate', unavailableReason: 'x', rejectedElements: [] }

function view(text: string, tokens: StanzaToken[], meta = OK) {
  const projection = projectionFromSource(text)
  const csr = buildCanonicalSyntax(text, tokens, { projection })
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  return { csr, coreSet, view: buildSyntaxView({ syntaxAuthority: meta, syntax: csr, core: projectPrimaryCore(coreSet), coreSet, coreUncertain: false, projection, sourceText: text }) }
}

// ---- shapes taken from real Stanza 1.14 parses of the evaluation inputs ------------------------
const TITLE = 'Adaptive spectral unmixing for automatic correction of land maps with accuracy guarantees.'
const TITLE_TOKENS = toks(TITLE, [
  ['Adaptive', 'ADJ', 3, 'amod'], ['spectral', 'ADJ', 3, 'amod'], ['unmixing', 'NOUN', 0, 'root'], ['for', 'ADP', 6, 'case'],
  ['automatic', 'ADJ', 6, 'amod'], ['correction', 'NOUN', 3, 'nmod'], ['of', 'ADP', 9, 'case'], ['land', 'NOUN', 9, 'compound'],
  ['maps', 'NOUN', 6, 'nmod'], ['with', 'ADP', 12, 'case'], ['accuracy', 'NOUN', 12, 'compound'], ['guarantees', 'NOUN', 3, 'nmod'],
  ['.', 'PUNCT', 3, 'punct'],
])

describe('CSR: phrase inputs (titles, headings, noun / prepositional phrases)', () => {
  it('a verbless title is a noun phrase with its head and direct modifiers; no S/V, no five pattern', () => {
    const { csr, coreSet, view: v } = view(TITLE, TITLE_TOKENS, NMP)
    const unit = csr.units[0]!
    expect(unit.kind).toBe('nounPhrase')
    expect(unit.phrase?.headWord.text).toBe('unmixing')
    expect(unit.phrase?.headPhrase.text).toBe('Adaptive spectral unmixing')
    expect(unit.phrase?.preposition).toBeNull()
    expect(unit.phrase?.dependents.map((d) => [d.relation, d.element.text])).toEqual([
      ['modifier', 'for automatic correction of land maps'],
      ['modifier', 'with accuracy guarantees'],
    ])
    expect(unit.clauses).toEqual([])
    expect(coreSet.predicateCores).toEqual([])
    expect(v.state).toBe('structure')
    expect(v.clause).toBeNull()
    expect(v.kindLabel).toContain('名詞句')
  })

  it('the phrase Tree is built from the same CSR elements (source spans only)', () => {
    const { csr } = view(TITLE, TITLE_TOKENS, NMP)
    const tree = buildPhraseTreeForSyntax(csr)
    expect(tree).toHaveLength(1)
    expect(tree[0]!.role).toBe('phraseHead')
    expect(tree[0]!.children.map((c) => c.text)).toEqual(['for automatic correction of land maps', 'with accuracy guarantees'])
    for (const n of [tree[0]!, ...tree[0]!.children]) expect(TITLE.slice(n.start, n.end)).toBe(n.text)
  })

  it('a preposition before the nominal head makes a prepositional phrase', () => {
    const text = 'For each of the 25 test tiles'
    const t = toks(text, [['For', 'ADP', 2, 'case'], ['each', 'DET', 0, 'root'], ['of', 'ADP', 7, 'case'], ['the', 'DET', 7, 'det'], ['25', 'NUM', 7, 'nummod'], ['test', 'NOUN', 7, 'compound'], ['tiles', 'NOUN', 2, 'nmod']])
    const unit = buildCanonicalSyntax(text, t).units[0]!
    expect(unit.kind).toBe('prepPhrase')
    expect(unit.phrase?.preposition?.text).toBe('For')
    expect(unit.phrase?.headWord.text).toBe('each')
    expect(unit.phrase?.headPhrase.text).toBe('each') // the preposition is never part of the head phrase
  })

  it('head word, central nominal expression and preposition are kept apart (CSR, Basic Skeleton, Tree)', () => {
    // real Stanza 1.14 shape of "Toward robust uncertainty quantification in remote sensing regression"
    const text = 'Toward robust uncertainty quantification in remote sensing regression'
    const t = toks(text, [['Toward', 'ADP', 4, 'case'], ['robust', 'ADJ', 4, 'amod'], ['uncertainty', 'NOUN', 4, 'compound'], ['quantification', 'NOUN', 0, 'root'], ['in', 'ADP', 8, 'case'], ['remote', 'ADJ', 7, 'amod'], ['sensing', 'NOUN', 8, 'compound'], ['regression', 'NOUN', 4, 'nmod']])
    const { csr, view: v } = view(text, t, NMP)
    const p = csr.units[0]!.phrase!
    expect(p.headWord.text).toBe('quantification')
    expect(p.headPhrase.text).toBe('robust uncertainty quantification')
    expect(p.preposition?.text).toBe('Toward')
    expect(p.dependents.map((d) => d.element.text)).toEqual(['in remote sensing regression'])
    expect(v.phrase).toMatchObject({ preposition: 'Toward', headPhrase: 'robust uncertainty quantification', headWord: 'quantification' })
    const tree = buildPhraseTreeForSyntax(csr)
    expect(tree.map((n) => [n.role, n.text])).toEqual([['phrasePreposition', 'Toward'], ['phraseHead', 'robust uncertainty quantification']])
    expect(tree[1]!.children.map((c) => c.text)).toEqual(['in remote sensing regression'])
    for (const n of [...tree, ...tree[1]!.children]) expect(text.slice(n.start, n.end)).toBe(n.text)
  })

  it('a section number / figure label is a separate label, merged when split by the parser', () => {
    const text = 'Fig. 3. Comparison of maps.'
    const t = toks(text, [['Fig.', 'PROPN', 4, 'discourse'], ['3', 'NUM', 4, 'discourse'], ['.', 'PUNCT', 2, 'punct'], ['Comparison', 'NOUN', 0, 'root'], ['of', 'ADP', 6, 'case'], ['maps', 'NOUN', 4, 'nmod'], ['.', 'PUNCT', 4, 'punct']])
    const csr = buildCanonicalSyntax(text, t)
    expect(csr.units).toHaveLength(1) // "Fig. 3." is attached by discourse: not a sentence boundary
    const deps = csr.units[0]!.phrase!.dependents
    expect(deps.map((d) => [d.relation, d.element.text])).toEqual([['label', 'Fig. 3'], ['modifier', 'of maps']])
  })
})

describe('CSR: clause-like inputs that are not complete main clauses', () => {
  it('an infinitive phrase is non-finite: internal V/O, no subject row, five pattern not applicable', () => {
    const text = 'To reduce the computational cost of the attention layers'
    const t = toks(text, [['To', 'PART', 2, 'mark'], ['reduce', 'VERB', 0, 'root', 'VerbForm=Inf'], ['the', 'DET', 5, 'det'], ['computational', 'ADJ', 5, 'amod'], ['cost', 'NOUN', 2, 'obj'], ['of', 'ADP', 9, 'case'], ['the', 'DET', 9, 'det'], ['attention', 'NOUN', 9, 'compound'], ['layers', 'NOUN', 5, 'nmod']])
    const { csr, view: v } = view(text, t)
    const unit = csr.units[0]!
    expect(unit.kind).toBe('nonFinitePhrase')
    const p = topPredicateOf(unit)!
    expect(p.finiteness).toBe('nonFinite')
    expect(p.verb.text).toBe('reduce')
    expect(p.object?.text).toBe('the computational cost of the attention layers')
    expect(p.fivePattern).toEqual({ applicable: false, reason: 'nonFinite', reference: 'SVO' })
    expect(v.clause?.subject.mode).toBe('notApplicable')
    expect(v.clause?.patternText).toContain('該当なし')
    expect(v.kindLabel).toContain('不定詞句')
  })

  it('a participle phrase is non-finite', () => {
    const text = 'Based on the validation results'
    const t = toks(text, [['Based', 'VERB', 0, 'root', 'Tense=Past|VerbForm=Part'], ['on', 'ADP', 5, 'case'], ['the', 'DET', 5, 'det'], ['validation', 'NOUN', 5, 'compound'], ['results', 'NOUN', 1, 'obl']])
    expect(buildCanonicalSyntax(text, t).units[0]!.kind).toBe('nonFinitePhrase')
  })

  it('a finite passive with a finite auxiliary is NOT non-finite (VerbForm=Part on the head alone is not enough)', () => {
    const text = 'The model was trained.'
    const t = toks(text, [['The', 'DET', 2, 'det'], ['model', 'NOUN', 4, 'nsubj:pass'], ['was', 'AUX', 4, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['trained', 'VERB', 0, 'root', 'VerbForm=Part'], ['.', 'PUNCT', 4, 'punct']])
    const unit = buildCanonicalSyntax(text, t).units[0]!
    expect(unit.kind).toBe('clause')
    expect(topPredicateOf(unit)!.fivePattern).toEqual({ applicable: true, pattern: 'SV' })
  })

  it('a clause introduced by a subordinator is subordinate-only: internal S/V kept, no main-clause pattern', () => {
    const text = 'Although the model was trained on a limited dataset'
    const t = toks(text, [['Although', 'SCONJ', 5, 'mark'], ['the', 'DET', 3, 'det'], ['model', 'NOUN', 5, 'nsubj:pass'], ['was', 'AUX', 5, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['trained', 'VERB', 0, 'root', 'VerbForm=Part'], ['on', 'ADP', 9, 'case'], ['a', 'DET', 9, 'det'], ['limited', 'ADJ', 9, 'amod'], ['dataset', 'NOUN', 5, 'obl']])
    const { csr, coreSet, view: v } = view(text, t)
    const unit = csr.units[0]!
    expect(unit.kind).toBe('subordinateClauseOnly')
    expect(unit.clauses[0]!.relation).toBe('subordinate')
    expect(unit.clauses[0]!.marker?.text).toBe('Although')
    expect(topPredicateOf(unit)!.fivePattern).toMatchObject({ applicable: false, reason: 'noMainClause' })
    expect(coreSet.subject?.text).toBe('the model')
    expect(v.clause?.heading).toContain('Although')
    expect(v.clause?.patternText).toBe('該当なし（主節がないため）')
  })

  it('a clause led by a relative word (PronType=Rel) is a relative-clause-only input', () => {
    const text = 'which was subsequently used'
    const t = toks(text, [['which', 'PRON', 4, 'nsubj:pass', 'PronType=Rel'], ['was', 'AUX', 4, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['subsequently', 'ADV', 4, 'advmod'], ['used', 'VERB', 0, 'root', 'VerbForm=Part']])
    const unit = buildCanonicalSyntax(text, t).units[0]!
    expect(unit.kind).toBe('subordinateClauseOnly')
    expect(unit.traits).toContain('relativeClauseOnly')
    expect(unit.clauses[0]!.relation).toBe('relative')
  })

  it('an interrogative-led clause without subject-auxiliary inversion is an embedded wh-clause, not a main clause', () => {
    // real Stanza 1.14 shape: "When" is advmod with PronType=Int (not a SCONJ mark)
    const text = 'When the training data are imbalanced.'
    const t = toks(text, [['When', 'ADV', 6, 'advmod', 'PronType=Int'], ['the', 'DET', 4, 'det'], ['training', 'NOUN', 4, 'compound'], ['data', 'NOUN', 6, 'nsubj:pass'], ['are', 'AUX', 6, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['imbalanced', 'VERB', 0, 'root', 'VerbForm=Part|Voice=Pass'], ['.', 'PUNCT', 6, 'punct']])
    const { csr, view: v } = view(text, t)
    expect(csr.units[0]!.kind).toBe('subordinateClauseOnly')
    expect(topPredicateOf(csr.units[0]!)!.fivePattern).toMatchObject({ applicable: false, reason: 'noMainClause' })
    expect(v.clause?.patternText).toBe('該当なし（主節がないため）')
  })

  it('an inverted wh-question, a wh-word inside the subject, or one in a preposed adverbial clause stays a clause', () => {
    const preposed = 'When the data are noisy, the model fails.'
    const t0 = toks(preposed, [['When', 'ADV', 5, 'advmod', 'PronType=Int'], ['the', 'DET', 3, 'det'], ['data', 'NOUN', 5, 'nsubj'], ['are', 'AUX', 5, 'cop', 'Mood=Ind|VerbForm=Fin'], ['noisy', 'ADJ', 9, 'advcl'], [',', 'PUNCT', 5, 'punct'], ['the', 'DET', 8, 'det'], ['model', 'NOUN', 9, 'nsubj'], ['fails', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['.', 'PUNCT', 9, 'punct']])
    expect(buildCanonicalSyntax(preposed, t0).units[0]!.kind).toBe('clause')
    const inverted = 'When are the data imbalanced.'
    const t1 = toks(inverted, [['When', 'ADV', 5, 'advmod', 'PronType=Int'], ['are', 'AUX', 5, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['the', 'DET', 4, 'det'], ['data', 'NOUN', 5, 'nsubj:pass'], ['imbalanced', 'VERB', 0, 'root', 'VerbForm=Part'], ['.', 'PUNCT', 5, 'punct']])
    expect(buildCanonicalSyntax(inverted, t1).units[0]!.kind).toBe('clause')
    const inSubject = 'Which method performs best.'
    const t2 = toks(inSubject, [['Which', 'DET', 2, 'det', 'PronType=Int'], ['method', 'NOUN', 3, 'nsubj'], ['performs', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['best', 'ADV', 3, 'advmod'], ['.', 'PUNCT', 3, 'punct']])
    expect(buildCanonicalSyntax(inSubject, t2).units[0]!.kind).toBe('clause')
  })

  it('an imperative has an IMPLIED subject with no source position; the pattern is a marked reference', () => {
    const text = 'See Appendix B for the full derivation.'
    const t = toks(text, [['See', 'VERB', 0, 'root', 'Mood=Imp|VerbForm=Fin'], ['Appendix', 'PROPN', 1, 'obj'], ['B', 'NOUN', 2, 'flat'], ['for', 'ADP', 7, 'case'], ['the', 'DET', 7, 'det'], ['full', 'ADJ', 7, 'amod'], ['derivation', 'NOUN', 1, 'obl'], ['.', 'PUNCT', 1, 'punct']])
    const { csr, coreSet, view: v } = view(text, t)
    const unit = csr.units[0]!
    expect(unit.kind).toBe('clause')
    expect(unit.traits).toContain('imperative')
    const p = topPredicateOf(unit)!
    expect(p.subject).toEqual({ realization: 'implied', kind: 'imperativeYou' })
    expect(p.mood).toBe('imperative')
    expect(p.fivePattern).toEqual({ applicable: false, reason: 'impliedSubject', reference: 'SVO' })
    expect(coreSet.subject).toBeNull() // never a fabricated source span
    expect(v.clause?.subject).toEqual({ mode: 'implied', text: '（主語 you の省略）' })
    expect(v.clause?.patternText).toBe('SVO（主語 you の省略・参考）')
  })
})

describe('CSR: complete sentences keep the existing converter output exactly', () => {
  it('legacy projection == buildSentenceCoreSetFromStanzaTokens for a complete sentence', () => {
    const text = 'The reviewers considered the evaluation protocol insufficient.'
    const t = toks(text, [['The', 'DET', 2, 'det'], ['reviewers', 'NOUN', 3, 'nsubj'], ['considered', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['the', 'DET', 6, 'det'], ['evaluation', 'NOUN', 6, 'compound'], ['protocol', 'NOUN', 3, 'obj'], ['insufficient', 'ADJ', 6, 'amod'], ['.', 'PUNCT', 3, 'punct']])
    const csr = buildCanonicalSyntax(text, t)
    expect(csr.units[0]!.kind).toBe('clause')
    expect(csr.units[0]!.reliability.level).toBe('normal')
    expect(projectCanonicalSyntaxToCoreSet(csr)).toEqual(buildSentenceCoreSetFromStanzaTokens(text, t).coreSet)
  })

  it('a lowercase variable at the start is not taken as a partial selection', () => {
    const text = 'x denotes the input vector.'
    const t = toks(text, [['x', 'NOUN', 2, 'nsubj'], ['denotes', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['the', 'DET', 5, 'det'], ['input', 'NOUN', 5, 'compound'], ['vector', 'NOUN', 2, 'obj'], ['.', 'PUNCT', 2, 'punct']])
    const unit = buildCanonicalSyntax(text, t).units[0]!
    expect(unit.kind).toBe('clause')
    expect(unit.traits).not.toContain('startsMidConstituent')
  })

  it('an analysis-only equation surrogate at the start is not evidence of a partial selection', () => {
    const source = '[式 (3)] gives the posterior.'
    const projection = projectSentenceForGrammarAnalysis(source)
    const text = projection.text
    const t = toks(text, [['the', 'DET', 2, 'det'], ['formula', 'NOUN', 3, 'nsubj'], ['gives', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['the', 'DET', 5, 'det'], ['posterior', 'NOUN', 3, 'obj'], ['.', 'PUNCT', 3, 'punct']])
    const csr = buildCanonicalSyntax(text, t, { projection })
    expect(csr.units[0]!.kind).toBe('clause')
    expect(csr.units[0]!.traits).toContain('containsEquation')
    expect(csr.tokens.filter((x) => x.origin === 'equation-surrogate').map((x) => x.text)).toEqual(['the', 'formula'])
  })
})

describe('CSR: sentence units, partial selections, unreliable parses', () => {
  const MULTI = 'The model converged quickly. However, its accuracy decreased.'
  const MULTI_T = toks(MULTI, [['The', 'DET', 2, 'det'], ['model', 'NOUN', 3, 'nsubj'], ['converged', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['quickly', 'ADV', 3, 'advmod'], ['.', 'PUNCT', 3, 'punct'], ['However', 'ADV', 10, 'advmod'], [',', 'PUNCT', 6, 'punct'], ['its', 'PRON', 9, 'nmod:poss'], ['accuracy', 'NOUN', 10, 'nsubj'], ['decreased', 'VERB', 3, 'parataxis', 'Mood=Ind|VerbForm=Fin'], ['.', 'PUNCT', 3, 'punct']])

  it('splits sentences joined by parataxis after a sentence-final mark, keeping every token', () => {
    const units = splitUnits(MULTI_T)
    expect(units.map((u) => u.map((t) => t.text).join(' '))).toEqual(['The model converged quickly .', 'However , its accuracy decreased .'])
    const csr = buildCanonicalSyntax(MULTI, MULTI_T)
    expect(csr.units).toHaveLength(2)
    expect(csr.units.every((u) => u.kind === 'clause' && u.traits.includes('multipleSentences'))).toBe(true)
    expect(topPredicateOf(csr.units[1]!)!.verb.text).toBe('decreased')
    expect(csr.tokens).toHaveLength(MULTI_T.length)
    expect(projectCanonicalSyntaxToCoreSet(csr).subject?.text).toBe('The model')
  })

  it('a sentence chained by the parser as conj after a sentence-final mark is its own unit', () => {
    // real Stanza 1.14 shape: sentence 2 is conj of sentence 1, sentence 3 parataxis
    const text = 'The data were filtered. Outliers were removed. The remaining samples were normalized.'
    const t = toks(text, [['The', 'DET', 2, 'det'], ['data', 'NOUN', 4, 'nsubj:pass'], ['were', 'AUX', 4, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['filtered', 'VERB', 0, 'root', 'VerbForm=Part'], ['.', 'PUNCT', 4, 'punct'],
      ['Outliers', 'NOUN', 8, 'nsubj:pass'], ['were', 'AUX', 8, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['removed', 'VERB', 4, 'conj', 'VerbForm=Part'], ['.', 'PUNCT', 4, 'punct'],
      ['The', 'DET', 12, 'det'], ['remaining', 'VERB', 12, 'amod', 'VerbForm=Ger'], ['samples', 'NOUN', 14, 'nsubj:pass'], ['were', 'AUX', 14, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['normalized', 'VERB', 4, 'parataxis', 'VerbForm=Part'], ['.', 'PUNCT', 4, 'punct']])
    expect(splitUnits(t).map((u) => u.map((x) => x.text).join(' '))).toEqual(['The data were filtered .', 'Outliers were removed .', 'The remaining samples were normalized .'])
    const coordinated = 'The data were filtered. And outliers were removed.'
    const t2 = toks(coordinated, [['The', 'DET', 2, 'det'], ['data', 'NOUN', 4, 'nsubj:pass'], ['were', 'AUX', 4, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['filtered', 'VERB', 0, 'root', 'VerbForm=Part'], ['.', 'PUNCT', 4, 'punct'],
      ['And', 'CCONJ', 9, 'cc'], ['outliers', 'NOUN', 9, 'nsubj:pass'], ['were', 'AUX', 9, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['removed', 'VERB', 4, 'conj', 'VerbForm=Part'], ['.', 'PUNCT', 4, 'punct']])
    expect(splitUnits(t2)).toHaveLength(2) // a sentence starting with "And" after a period is still a sentence
  })

  it('sentence count follows punctuation and position, not the conjunction alone (real Stanza 1.14 parses)', () => {
    const cases: Array<[string, Array<[string, string, number, string, string?]>, number]> = [
      ['We collected, processed, and analyzed the data.', [['We', 'PRON', 2, 'nsubj'], ['collected', 'VERB', 0, 'root'], [',', 'PUNCT', 4, 'punct'], ['processed', 'VERB', 2, 'conj'], [',', 'PUNCT', 7, 'punct'], ['and', 'CCONJ', 7, 'cc'], ['analyzed', 'VERB', 2, 'conj'], ['the', 'DET', 9, 'det'], ['data', 'NOUN', 7, 'obj'], ['.', 'PUNCT', 2, 'punct']], 1],
      ['We collected, processed, analyzed the data.', [['We', 'PRON', 2, 'nsubj'], ['collected', 'VERB', 0, 'root'], [',', 'PUNCT', 4, 'punct'], ['processed', 'VERB', 2, 'advcl'], [',', 'PUNCT', 6, 'punct'], ['analyzed', 'VERB', 2, 'conj'], ['the', 'DET', 8, 'det'], ['data', 'NOUN', 6, 'obj'], ['.', 'PUNCT', 2, 'punct']], 1],
      ['We collected the data; outliers were removed.', [['We', 'PRON', 2, 'nsubj'], ['collected', 'VERB', 0, 'root'], ['the', 'DET', 4, 'det'], ['data', 'NOUN', 2, 'obj'], [';', 'PUNCT', 8, 'punct'], ['outliers', 'NOUN', 8, 'nsubj:pass'], ['were', 'AUX', 8, 'aux:pass'], ['removed', 'VERB', 2, 'parataxis'], ['.', 'PUNCT', 2, 'punct']], 1],
      ['We collected the data. Outliers were removed.', [['We', 'PRON', 2, 'nsubj'], ['collected', 'VERB', 0, 'root'], ['the', 'DET', 4, 'det'], ['data', 'NOUN', 2, 'obj'], ['.', 'PUNCT', 2, 'punct'], ['Outliers', 'NOUN', 8, 'nsubj:pass'], ['were', 'AUX', 8, 'aux:pass'], ['removed', 'VERB', 2, 'parataxis'], ['.', 'PUNCT', 2, 'punct']], 2],
      ['We collected the data. And outliers were removed.', [['We', 'PRON', 2, 'nsubj'], ['collected', 'VERB', 0, 'root'], ['the', 'DET', 4, 'det'], ['data', 'NOUN', 2, 'obj'], ['.', 'PUNCT', 2, 'punct'], ['And', 'CCONJ', 9, 'cc'], ['outliers', 'NOUN', 9, 'nsubj:pass'], ['were', 'AUX', 9, 'aux:pass'], ['removed', 'VERB', 2, 'conj'], ['.', 'PUNCT', 2, 'punct']], 2],
    ]
    for (const [text, spec, n] of cases) expect([text, buildCanonicalSyntax(text, toks(text, spec)).units.length]).toEqual([text, n])
  })

  it('a sentence cut off by the projection after a display equation is recorded as multiple sentences', () => {
    const source = 'The estimate is given by [式 (4)]. This expression is unbiased.'
    const projection = projectSentenceForGrammarAnalysis(source)
    const text = projection.text
    expect(text).toBe('The estimate is given by the formula.')
    const t = toks(text, [['The', 'DET', 2, 'det'], ['estimate', 'NOUN', 4, 'nsubj:pass'], ['is', 'AUX', 4, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['given', 'VERB', 0, 'root', 'VerbForm=Part'], ['by', 'ADP', 7, 'case'], ['the', 'DET', 7, 'det'], ['formula', 'NOUN', 4, 'obl:agent'], ['.', 'PUNCT', 4, 'punct']])
    const csr = buildCanonicalSyntax(text, t, { projection })
    expect(csr.units).toHaveLength(1)
    expect(csr.units[0]!.kind).toBe('clause')
    expect(csr.units[0]!.traits).toContain('multipleSentences')
    const coreSet = projectCanonicalSyntaxToCoreSet(csr)
    const v = buildSyntaxView({ syntaxAuthority: OK, syntax: csr, core: projectPrimaryCore(coreSet), coreSet, coreUncertain: false, projection, sourceText: source })
    expect(v.notices.some((n) => n.includes('複数の文'))).toBe(true)
  })

  it('a subject beginning with a preposition is uncertain: withheld from the skeleton and relabelled in the Tree', () => {
    const text = 'of the approach was evaluated'
    const t = toks(text, [['of', 'ADP', 3, 'case'], ['the', 'DET', 3, 'det'], ['approach', 'NOUN', 5, 'nsubj:pass'], ['was', 'AUX', 5, 'aux:pass', 'Mood=Ind|VerbForm=Fin'], ['evaluated', 'VERB', 0, 'root', 'VerbForm=Part']])
    const { csr, coreSet, view: v } = view(text, t)
    const unit = csr.units[0]!
    expect(unit.kind).toBe('fragment')
    expect(unit.traits).toContain('startsMidConstituent')
    expect(topPredicateOf(unit)!.subject?.realization).toBe('uncertain')
    expect(coreSet.subject).toBeNull()
    expect(v.clause?.subject.mode).toBe('uncertain')
    expect(v.clause?.patternText).toContain('該当なし')
    const tree = [{ text: 'of the approach', role: 'subject' as const, start: 0, end: 15, children: [] }]
    expect(relabelUncertainSubjects(tree, [{ start: 0, end: 15 }])[0]!.role).toBe('other')
  })

  it('a selection ending in a preposition that governs nothing ends mid-constituent', () => {
    const text = 'the accuracy increased from 0.81 to'
    const t = toks(text, [['the', 'DET', 2, 'det'], ['accuracy', 'NOUN', 3, 'nsubj'], ['increased', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], ['from', 'ADP', 5, 'case'], ['0.81', 'NUM', 3, 'obl'], ['to', 'ADP', 3, 'obl']])
    const unit = buildCanonicalSyntax(text, t).units[0]!
    expect(unit.kind).toBe('fragment')
    expect(unit.traits).toEqual(expect.arrayContaining(['startsMidConstituent', 'endsMidConstituent']))
    expect(unit.reliability.level).toBe('low')
  })

  it('a subject attached to a non-clause token makes the parse self-contradictory -> undetermined', () => {
    const text = 'Whereas indices saturated, coherence preserved sensitivity.'
    const t = toks(text, [['Whereas', 'SCONJ', 3, 'mark'], ['indices', 'NOUN', 3, 'nsubj'], ['saturated', 'VERB', 0, 'root', 'Mood=Ind|VerbForm=Fin'], [',', 'PUNCT', 3, 'punct'], ['coherence', 'NOUN', 6, 'nsubj:pass'], ['preserved', 'VERB', 7, 'amod'], ['sensitivity', 'NOUN', 3, 'obj'], ['.', 'PUNCT', 3, 'punct']])
    const { csr, coreSet, view: v } = view(text, t)
    expect(csr.units[0]!.kind).toBe('undetermined')
    expect(csr.units[0]!.uncertainties.map((u) => u.kind)).toContain('inconsistentParse')
    expect(coreSet.predicateCores).toEqual([])
    expect(v.state).toBe('undetermined')
  })
})

describe('Basic Skeleton / Structure Tree consistency', () => {
  it('reports a skeleton element with no same-span, same-role Tree node', () => {
    const coreSet = { subject: { text: 'We', start: 0, end: 2 }, subjectHead: null, predicateCores: [{ predicateCoreId: 'predicate-1', relation: 'main' as const, connector: null, verb: { text: 'set', start: 3, end: 6 }, indirectObject: null, object: { text: 'x', start: 7, end: 8 }, complement: null, pattern: 'SVO' as const }] }
    const tree = [{ text: 'We', role: 'subject' as const, start: 0, end: 2, children: [{ text: 'set', role: 'predicate' as const, start: 3, end: 6, children: [{ text: 'x', role: 'modifier' as const, start: 7, end: 8, children: [] }] }] }]
    expect(checkSkeletonTreeConsistency(coreSet, tree)).toEqual([{ slot: 'object', text: 'x', start: 7, end: 8 }])
  })
})
