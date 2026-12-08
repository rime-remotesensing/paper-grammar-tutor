import { describe, expect, it } from 'vitest'
import { classifyVocabularyItem, sourceTokensOf, vocabularyGrammarLabel } from '../../src/features/grammar/domain/vocabularyGrammar.ts'
import { projectionFromSource } from '../../src/features/grammar/domain/textProjection.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import { PHASE3_RECORDED_TOKENS } from '../fixtures/phase3StanzaTokens.ts'

/** Classifies the FIRST occurrence of `item` in `sentence` with the recorded parse. */
function classify(sentence: string, item: string, patch?: (tokens: StanzaToken[]) => StanzaToken[]) {
  const recorded = PHASE3_RECORDED_TOKENS[sentence]
  if (!recorded) throw new Error(`no recorded parse for ${sentence}`)
  const tokens = patch ? patch(recorded.map((t) => ({ ...t }))) : recorded
  const start = sentence.indexOf(item)
  if (start < 0) throw new Error(`${item} not in sentence`)
  return classifyVocabularyItem({ start, end: start + item.length }, sourceTokensOf(tokens, projectionFromSource(sentence)), tokens)
}

const S_OFFERING = 'The method, offering improved accuracy, is limited by noise.'
const S_COLLECTING = 'Collecting ground-truth data requires considerable field effort.'
const S_COMBINING = 'The model improves accuracy by combining spectral and temporal features.'
const S_CARRY = 'We carried out the experiments over three study areas.'
const S_CONTRAST = 'In contrast to previous studies, we use a physically based model.'
const S_UNDER = 'Under different environmental conditions.'
const S_USING = 'Using high-resolution satellite imagery.'
const S_REDUCE = 'To reduce the computational cost, we downsample the input images.'
const S_TRAINED = 'Trained on a large dataset, the network generalizes well to unseen regions.'
const S_LST = 'The land surface temperature retrieval algorithm relies on split-window coefficients.'

describe('Phase 3B: single words get their class and verb form from the parse', () => {
  it('nouns, adjectives and adverbs', () => {
    // Phase 5: a word inside a non-finite clause names that clause
    expect(classify(S_OFFERING, 'accuracy')).toMatchObject({ category: 'noun', label: '名詞', role: '目的語（現在分詞句の中）', uncertain: false })
    expect(classify(S_UNDER, 'environmental')).toMatchObject({ category: 'adjective', role: '名詞を前から修飾' })
    expect(classify(S_TRAINED, 'well')).toMatchObject({ category: 'adverb' })
  })

  it('participles: by relation, not by the -ing / -ed spelling', () => {
    expect(classify(S_OFFERING, 'offering')).toMatchObject({ category: 'presentParticiple', usage: '名詞を後ろから修飾' })
    expect(classify(S_OFFERING, 'improved')).toMatchObject({ category: 'pastParticiple', usage: '名詞を前から修飾' })
    expect(classify(S_OFFERING, 'limited')).toMatchObject({ category: 'pastParticiple', usage: '受動態' })
    expect(classify(S_TRAINED, 'Trained')).toMatchObject({ category: 'pastParticiple', usage: '分詞構文' })
  })

  it('gerunds: a subject; after a marker the parse cannot tell a preposition from a conjunction', () => {
    expect(classify(S_COLLECTING, 'Collecting')).toMatchObject({ category: 'gerund', usage: '主語' })
    // UD tags "by" here as SCONJ mark, exactly like "while": reported as uncertain, not forced
    expect(classify(S_COMBINING, 'combining')).toMatchObject({ category: 'ingForm', usage: '前置詞・接続詞の後', uncertain: true })
    // when the parse marks it as a preposition (ADP), it is a gerund
    expect(classify(S_COMBINING, 'combining', (ts) => ts.map((x) => (x.text === 'by' ? { ...x, upos: 'ADP' } : x)))).toMatchObject({ category: 'gerund', usage: '前置詞の目的語', uncertain: false })
  })

  it('a finite verb and a to-infinitive', () => {
    expect(classify(S_COLLECTING, 'requires')).toMatchObject({ category: 'verb', label: '動詞', role: '述語（文の中心）' })
    expect(classify(S_REDUCE, 'reduce')).toMatchObject({ category: 'infinitive', label: 'to不定詞' })
  })

  it('an -ing form whose function the parse cannot decide is UNCERTAIN, never forced', () => {
    const g = classify(S_USING, 'Using')
    expect(g.category).toBe('ingForm')
    expect(g.uncertain).toBe(true)
    expect(vocabularyGrammarLabel(g)).toContain('判定に不確実な点あり')
  })

  it('uses the Penn tag when the service forwards it', () => {
    // the same -ing root, now with the participle tag and a participle-clause relation
    const g = classify(S_USING, 'Using', (ts) => ts.map((t) => (t.text === 'Using' ? { ...t, xpos: 'VBG', feats: null } : t)))
    expect(g.category).toBe('ingForm') // a bare root -ing stays undecided even with VBG
    const h = classify(S_OFFERING, 'limited', (ts) => ts.map((t) => (t.text === 'limited' ? { ...t, feats: null, xpos: 'VBN' } : t)))
    expect(h).toMatchObject({ category: 'pastParticiple', usage: '受動態' })
  })
})

describe('Phase 3B: a multi-word item is classified from its internal structure, not its first word', () => {
  it('compound nouns vs noun phrases', () => {
    expect(classify(S_LST, 'land surface temperature retrieval algorithm')).toMatchObject({ category: 'compoundNoun', label: '複合名詞' })
    expect(classify(S_USING, 'satellite imagery')).toMatchObject({ category: 'compoundNoun' })
    expect(classify(S_REDUCE, 'computational cost')).toMatchObject({ category: 'nounPhrase' })
    expect(classify(S_USING, 'high-resolution satellite imagery')).toMatchObject({ category: 'nounPhrase' })
  })

  it('a prepositional phrase and a complex preposition', () => {
    expect(classify(S_UNDER, 'Under different environmental conditions')).toMatchObject({ category: 'prepositionalPhrase', label: '前置詞句' })
    expect(classify(S_CONTRAST, 'In contrast to')).toMatchObject({ category: 'complexPreposition' })
  })

  it('participle and gerund phrases', () => {
    expect(classify(S_OFFERING, 'offering improved accuracy')).toMatchObject({ category: 'participlePhrase', usage: '名詞を後ろから修飾' })
    expect(classify(S_COLLECTING, 'Collecting ground-truth data')).toMatchObject({ category: 'gerundPhrase' })
  })

  it('verb + preposition, and a phrasal verb with a particle', () => {
    expect(classify(S_OFFERING, 'limited by')).toMatchObject({ category: 'verbPreposition', label: '動詞＋前置詞', usage: '受動態' })
    expect(classify(S_LST, 'relies on')).toMatchObject({ category: 'verbPreposition' })
    expect(classify(S_TRAINED, 'generalizes well to')).toMatchObject({ category: 'verbPreposition' })
    expect(classify(S_CARRY, 'carried out')).toMatchObject({ category: 'phrasalVerb', label: '句動詞' })
  })

  it('records the covered token ids', () => {
    expect(classify(S_OFFERING, 'limited by').tokenIds).toEqual([9, 10])
  })
})

describe('Phase 3B: uncertainty and mathematics', () => {
  it('a span that cuts a word is uncertain', () => {
    const g = classify(S_OFFERING, 'ccuracy')
    expect(g.uncertain).toBe(true)
    expect(g.reasons.join()).toContain('区切り')
  })

  it('tokens that do not form one unit of a known shape stay undetermined', () => {
    const g = classify(S_OFFERING, 'accuracy, is limited')
    expect(g.category).toBe('undetermined')
    expect(vocabularyGrammarLabel(g)).toBe('語句（品詞は判定を保留）')
  })

  it('an item on an internal math token is a mathematical expression, not a word', () => {
    const source = 'The learning rate λ = 0.01 was chosen.'
    const p = projectSentenceForGrammarAnalysis(source)
    const at = p.text.indexOf('MATH_EXPR')
    expect(at).toBeGreaterThan(0)
    const tokens: StanzaToken[] = [
      { id: 1, text: 'MATH_EXPR', lemma: null, upos: 'PROPN', head: 0, deprel: 'root', start: at, end: at + 'MATH_EXPR'.length },
    ]
    const start = source.indexOf('λ')
    const g = classifyVocabularyItem({ start, end: start + 'λ = 0.01'.length }, sourceTokensOf(tokens, p), tokens)
    expect(g.category).toBe('math')
  })
})
