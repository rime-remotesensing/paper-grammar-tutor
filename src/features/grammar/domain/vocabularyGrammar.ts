import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import { syntheticRangeAt, type Projection } from './textProjection.ts'

/**
 * Phase 3B — the part of speech of a vocabulary item comes from the Stanza parse, not from the LLM.
 *
 * The LLM still CHOOSES the vocabulary and writes its contextual meaning; this module maps each
 * chosen item to the source text and to Stanza token ids, and derives from the parse (UPOS,
 * UD features, the Penn tag when the service forwards it, dependency relations):
 *  - the word class of a single word (名詞, 形容詞, 動詞, 副詞, ...);
 *  - the verb form of a verb (定形 / 原形 / to不定詞 / 現在分詞 / 過去分詞 / 動名詞) and what the
 *    participle / gerund does in this sentence (名詞を修飾, 分詞構文, 受動態, 前置詞の目的語 ...);
 *  - the syntactic role of the word in the sentence (主語, 目的語, 名詞を修飾 ...);
 *  - for a multi-word item, the kind of phrase it forms, from its internal dependency structure
 *    (複合名詞, 名詞句, 前置詞句, 分詞句, 動詞＋前置詞, 句動詞 ...) -- never from the first word's UPOS;
 *  - whether the classification is uncertain, and why. An item whose span does not line up with
 *    Stanza token boundaries, whose tokens do not form one connected unit of a known shape, or
 *    whose -ing form cannot be told apart (分詞 or 動名詞) is reported as UNCERTAIN with no
 *    invented label. Nothing here depends on a particular word: only tags and relations.
 *
 * Coordinates: everything is matched in SOURCE coordinates. Vocabulary spans come from the LLM
 * input text (with its own projection); Stanza tokens from the analysis text (with the analysis
 * projection). A token inside a synthetic analysis run (an internal math token or the display-
 * equation surrogate) is a mathematical expression, not a word.
 */

export type VocabularyGrammarCategory =
  // single words
  | 'noun' | 'properNoun' | 'pronoun' | 'adjective' | 'adverb' | 'numeral' | 'adposition' | 'determiner' | 'conjunction'
  | 'verb' | 'baseVerb' | 'infinitive' | 'presentParticiple' | 'pastParticiple' | 'gerund' | 'ingForm'
  // phrases
  | 'compoundNoun' | 'nounPhrase' | 'prepositionalPhrase' | 'complexPreposition' | 'participlePhrase' | 'gerundPhrase'
  | 'infinitivePhrase' | 'verbPhrase' | 'verbPreposition' | 'phrasalVerb' | 'adjectivePhrase' | 'adverbPhrase'
  // other
  | 'math' | 'undetermined'

export interface VocabularyGrammar {
  /** Stanza token ids (1-based, as the parse numbers them) covered by the item. */
  tokenIds: number[]
  category: VocabularyGrammarCategory
  /** Japanese word-class / phrase-kind label, e.g. 「現在分詞」「複合名詞」「動詞＋前置詞」. */
  label: string
  /** What the form does here, e.g. 「名詞を後ろから修飾」「受動態」「分詞構文」; null when none. */
  usage: string | null
  /** The role of the item's head word in the sentence, e.g. 「主語」「目的語」; null when not informative. */
  role: string | null
  uncertain: boolean
  /** Why the classification is uncertain (empty when certain). */
  reasons: string[]
}

export interface SourceRange {
  start: number
  end: number
}

/** Source range of analysis range [start, end) of `projection`; a synthetic run maps to its whole
 * source range. Null when nothing in the range has a source position. */
export function analysisRangeToSourceRange(projection: Projection, start: number, end: number): SourceRange | null {
  let s: number | null = null
  let e: number | null = null
  for (let i = start; i < end; i++) {
    const run = syntheticRangeAt(projection, i)
    const si = projection.sourceIndexOf[i]
    let from: number
    let to: number
    if (run) { from = run.sourceStart; to = run.sourceEnd }
    else if (si !== null && si !== undefined) { from = si; to = si + 1 }
    else continue
    if (s === null || from < s) s = from
    if (e === null || to > e) e = to
  }
  return s === null || e === null ? null : { start: s, end: e }
}

interface SourceToken {
  token: StanzaToken
  start: number
  end: number
  /** The token stands for an internal synthetic run (math token / equation surrogate). */
  synthetic: boolean
}

/** Every Stanza token with its source range (tokens with no source position are dropped). */
export function sourceTokensOf(tokens: readonly StanzaToken[], projection: Projection): SourceToken[] {
  const out: SourceToken[] = []
  for (const token of tokens) {
    const range = analysisRangeToSourceRange(projection, token.start, token.end)
    if (!range) continue
    let synthetic = false
    for (let i = token.start; i < token.end; i++) if (syntheticRangeAt(projection, i)) synthetic = true
    out.push({ token, start: range.start, end: range.end, synthetic })
  }
  return out
}

const feat = (t: StanzaToken, name: string): string | null => {
  for (const pair of (t.feats ?? '').split('|')) {
    const [k, v] = pair.split('=')
    if (k === name && v !== undefined) return v
  }
  return null
}
const base = (deprel: string) => deprel.split(':')[0] ?? deprel
const isPunct = (t: StanzaToken) => t.upos === 'PUNCT' || t.upos === 'SYM'

/** Japanese role of a token in the sentence, from its own relation (and its children). */
function roleOf(t: StanzaToken, all: readonly StanzaToken[]): string | null {
  const children = all.filter((c) => c.head === t.id)
  const d = t.deprel
  if (d === 'nsubj' || d === 'nsubj:pass') return '主語'
  if (d === 'csubj' || d === 'csubj:pass') return '主語'
  if (d === 'obj') return '目的語'
  if (d === 'iobj') return '間接目的語'
  if (d === 'root') {
    if (children.some((c) => c.deprel === 'cop')) return '補語（文の中心）'
    return t.upos === 'VERB' || t.upos === 'AUX' ? '述語（文の中心）' : '句の中心'
  }
  if (children.some((c) => c.deprel === 'cop')) return '補語'
  if (d === 'xcomp') return '補語'
  if (d === 'amod' || d === 'nummod') return '名詞を前から修飾'
  if (d === 'acl' || d === 'acl:relcl') return '名詞を後ろから修飾'
  if (d === 'advcl') return '動詞・文を修飾（副詞的）'
  if (d === 'advmod') return '修飾語'
  if (base(d) === 'obl') return '前置詞の目的語（動詞・文を修飾）'
  if (base(d) === 'nmod') return '前置詞の目的語（名詞を修飾）'
  if (d === 'compound') return '複合名詞の一部'
  if (d === 'conj') return '並列された要素'
  if (d === 'appos') return '同格'
  return null
}

export interface FormResult { category: VocabularyGrammarCategory; label: string; usage: string | null; uncertain: string | null }

/** Verb form of a VERB/AUX token from VerbForm / Tense / Voice / the Penn tag, and what the
 * non-finite form does here (from its relation, its auxiliaries and its marker). */
export function verbForm(t: StanzaToken, all: readonly StanzaToken[]): FormResult {
  const children = all.filter((c) => c.head === t.id)
  const form = feat(t, 'VerbForm')
  const xpos = t.xpos ?? null
  const hasPassAux = children.some((c) => c.deprel === 'aux:pass')
  const auxes = children.filter((c) => c.deprel === 'aux')
  const marker = children.find((c) => c.deprel === 'mark')
  const d = base(t.deprel)

  if (form === 'Fin' || (xpos !== null && /^VB[DPZ]$/.test(xpos))) return { category: 'verb', label: '動詞', usage: null, uncertain: null }
  if (form === 'Inf' || xpos === 'VB') {
    if (marker && marker.upos === 'PART') return { category: 'infinitive', label: 'to不定詞', usage: null, uncertain: null }
    if (auxes.length > 0) return { category: 'baseVerb', label: '動詞（原形）', usage: '助動詞とともに使用', uncertain: null }
    return { category: 'baseVerb', label: '動詞（原形）', usage: null, uncertain: null }
  }

  const past = xpos === 'VBN' || (form === 'Part' && feat(t, 'Tense') === 'Past') || feat(t, 'Voice') === 'Pass'
  if (past) {
    if (hasPassAux) return { category: 'pastParticiple', label: '過去分詞', usage: '受動態', uncertain: null }
    if (auxes.length > 0) return { category: 'pastParticiple', label: '過去分詞', usage: '完了形', uncertain: null }
    if (d === 'amod') return { category: 'pastParticiple', label: '過去分詞', usage: '名詞を前から修飾', uncertain: null }
    if (d === 'acl') return { category: 'pastParticiple', label: '過去分詞', usage: '名詞を後ろから修飾', uncertain: null }
    if (d === 'advcl') return { category: 'pastParticiple', label: '過去分詞', usage: '分詞構文', uncertain: null }
    return { category: 'pastParticiple', label: '過去分詞', usage: null, uncertain: null }
  }

  const ing = xpos === 'VBG' || form === 'Ger' || (form === 'Part' && feat(t, 'Tense') === 'Pres')
  if (ing) {
    if (auxes.length > 0) return { category: 'presentParticiple', label: '現在分詞', usage: '進行形', uncertain: null }
    if (d === 'amod') return { category: 'presentParticiple', label: '現在分詞', usage: '名詞を前から修飾', uncertain: null }
    if (d === 'acl') return { category: 'presentParticiple', label: '現在分詞', usage: '名詞を後ろから修飾', uncertain: null }
    if (d === 'csubj') return { category: 'gerund', label: '動名詞', usage: '主語', uncertain: null }
    if (d === 'obj' || d === 'xcomp' || d === 'ccomp') return { category: 'gerund', label: '動名詞', usage: '目的語', uncertain: null }
    if (d === 'advcl' || d === 'obl' || d === 'nmod') {
      // after a preposition ("by combining ...") it is the preposition's object; without one, a participle clause
      if (marker && marker.upos === 'ADP') return { category: 'gerund', label: '動名詞', usage: '前置詞の目的語', uncertain: null }
      // a subordinating marker (UD tags "by"/"after" before an -ing clause as SCONJ, like "while"):
      // preposition + gerund or conjunction + participle clause cannot be told apart from tags alone
      if (marker) return { category: 'ingForm', label: '-ing形', usage: '前置詞・接続詞の後', uncertain: '前置詞の後の動名詞か、接続詞つきの分詞構文かを品詞タグからは区別できません' }
      if (children.some((c) => c.deprel === 'case')) return { category: 'gerund', label: '動名詞', usage: '前置詞の目的語', uncertain: null }
      if (d === 'advcl') return { category: 'presentParticiple', label: '現在分詞', usage: '分詞構文', uncertain: null }
    }
    return { category: 'ingForm', label: '-ing形', usage: null, uncertain: '文脈だけでは分詞か動名詞かを判定できません' }
  }
  return { category: 'verb', label: '動詞', usage: null, uncertain: form === null ? '動詞の形を判定できません' : null }
}

function singleWord(t: StanzaToken, all: readonly StanzaToken[]): FormResult {
  switch (t.upos) {
    case 'NOUN': return { category: 'noun', label: '名詞', usage: null, uncertain: null }
    case 'PROPN': return { category: 'properNoun', label: '固有名詞', usage: null, uncertain: null }
    case 'PRON': return { category: 'pronoun', label: '代名詞', usage: null, uncertain: null }
    case 'ADJ': return { category: 'adjective', label: '形容詞', usage: null, uncertain: null }
    case 'ADV': return { category: 'adverb', label: '副詞', usage: null, uncertain: null }
    case 'NUM': return { category: 'numeral', label: '数詞', usage: null, uncertain: null }
    case 'ADP': return { category: 'adposition', label: '前置詞', usage: null, uncertain: null }
    case 'DET': return { category: 'determiner', label: '限定詞', usage: null, uncertain: null }
    case 'CCONJ': case 'SCONJ': return { category: 'conjunction', label: '接続詞', usage: null, uncertain: null }
    case 'VERB': case 'AUX': return verbForm(t, all)
    default: return { category: 'undetermined', label: '語', usage: null, uncertain: `品詞タグ「${t.upos ?? '不明'}」からは判定できません` }
  }
}

const PHRASE_LABEL: Record<string, string> = {
  compoundNoun: '複合名詞', nounPhrase: '名詞句', prepositionalPhrase: '前置詞句', complexPreposition: '群前置詞（複数語の前置詞）',
  participlePhrase: '分詞句', gerundPhrase: '動名詞句', infinitivePhrase: 'to不定詞句', verbPhrase: '動詞句',
  verbPreposition: '動詞＋前置詞', phrasalVerb: '句動詞', adjectivePhrase: '形容詞句', adverbPhrase: '副詞句',
}
const phrase = (category: VocabularyGrammarCategory, usage: string | null = null): FormResult =>
  ({ category, label: PHRASE_LABEL[category] ?? '語句', usage, uncertain: null })

/** Kind of a multi-word unit from its internal dependency structure. `members` are the non-
 * punctuation tokens of the item in order; `all` the whole parse. */
function multiWord(members: readonly StanzaToken[], all: readonly StanzaToken[]): FormResult {
  const ids = new Set(members.map((t) => t.id))
  const heads = members.filter((t) => !ids.has(t.head))
  const inSpan = (t: StanzaToken) => all.filter((c) => c.head === t.id && ids.has(c.id))

  if (heads.length === 1) {
    const h = heads[0]!
    const deps = inSpan(h)
    // a preposition at the start that marks the head: a prepositional phrase
    if ((h.upos === 'NOUN' || h.upos === 'PROPN' || h.upos === 'PRON' || h.upos === 'NUM') && deps.some((c) => c.deprel === 'case' && c.id === members[0]!.id)) {
      return phrase('prepositionalPhrase')
    }
    if (h.upos === 'NOUN' || h.upos === 'PROPN') {
      const nominalOnly = members.every((t) => t === h || t.deprel === 'compound' || t.deprel === 'flat' || t.deprel.startsWith('compound') || ((t.upos === 'NOUN' || t.upos === 'PROPN') && t.head !== h.id && ids.has(t.head)))
      if (nominalOnly && members.length >= 2) return phrase('compoundNoun')
      return phrase('nounPhrase')
    }
    if (h.upos === 'VERB' || h.upos === 'AUX') {
      if (deps.some((c) => c.deprel === 'compound:prt')) return phrase('phrasalVerb')
      const form = verbForm(h, all)
      if (form.category === 'presentParticiple' || form.category === 'pastParticiple') return { ...phrase('participlePhrase', form.usage), label: `${PHRASE_LABEL.participlePhrase}（${form.label}）` }
      if (form.category === 'gerund') return phrase('gerundPhrase', form.usage)
      if (form.category === 'infinitive') return phrase('infinitivePhrase')
      if (form.category === 'ingForm') return { ...phrase('participlePhrase'), label: '-ing形の句', uncertain: form.uncertain }
      // a verb + the preposition of one of its own oblique dependents, the dependent's noun inside the item too
      return phrase('verbPhrase', form.usage)
    }
    if (h.upos === 'ADJ') return phrase('adjectivePhrase')
    if (h.upos === 'ADV') return phrase('adverbPhrase')
  }

  // verb + preposition whose object lies OUTSIDE the item ("limited by", "relies on"): the
  // preposition is the case marker of a dependent of that verb
  const verbs = heads.filter((t) => t.upos === 'VERB' || (t.upos === 'AUX' && t.deprel === 'root'))
  const preps = heads.filter((t) => t.upos === 'ADP' && t.deprel === 'case')
  if (verbs.length === 1 && preps.length === 1 && heads.length === 2) {
    const v = verbs[0]!
    const p = preps[0]!
    const object = all.find((t) => t.id === p.head)
    if (object && object.head === v.id && p.id > v.id && members[members.length - 1]!.id === p.id) {
      const form = verbForm(v, all)
      return phrase('verbPreposition', form.category === 'pastParticiple' ? form.usage : null)
    }
  }
  // preposition + noun + preposition, the noun marked by the first preposition and the second
  // preposition marking a later word outside the item ("in addition to"): a complex preposition
  if (heads.length === 2 && members.length >= 3 && members[0]!.upos === 'ADP' && members[members.length - 1]!.upos === 'ADP') {
    const noun = heads.find((t) => t.upos === 'NOUN')
    const last = members[members.length - 1]!
    if (noun && members[0]!.head === noun.id && heads.includes(last)) return phrase('complexPreposition')
  }
  return { category: 'undetermined', label: '語句', usage: null, uncertain: '語句の内部構造から種類を判定できません' }
}

/**
 * Classifies one vocabulary item given its SOURCE range. `tokens` are the parse tokens with
 * their source ranges (sourceTokensOf). Returns null when there is no parse (Stanza unavailable)
 * -- the caller then shows the item without a part of speech.
 */
export function classifyVocabularyItem(range: SourceRange, tokens: readonly SourceToken[], all: readonly StanzaToken[]): VocabularyGrammar {
  const covered = tokens.filter((t) => t.start < range.end && t.end > range.start)
  const tokenIds = covered.map((t) => t.token.id)
  if (covered.length === 0) {
    return { tokenIds, category: 'undetermined', label: '語句', usage: null, role: null, uncertain: true, reasons: ['構文解析の単語と対応付けられません'] }
  }
  if (covered.some((t) => t.synthetic)) {
    return { tokenIds, category: 'math', label: '数式・記号を含む語句', usage: null, role: null, uncertain: false, reasons: [] }
  }
  const reasons: string[] = []
  if (covered[0]!.start !== range.start || covered[covered.length - 1]!.end !== range.end) {
    reasons.push('語の区切りが構文解析の単語の区切りと一致しません')
  }
  const members = covered.map((t) => t.token).filter((t) => !isPunct(t))
  if (members.length === 0) {
    return { tokenIds, category: 'undetermined', label: '記号', usage: null, role: null, uncertain: true, reasons: ['記号のみです'] }
  }
  const result = members.length === 1 ? singleWord(members[0]!, all) : multiWord(members, all)
  if (result.uncertain) reasons.push(result.uncertain)
  const ids = new Set(members.map((t) => t.id))
  const heads = members.filter((t) => !ids.has(t.head))
  const role = heads.length === 1 && result.category !== 'undetermined' ? roleOf(heads[0]!, all) : null
  return { tokenIds, category: result.category, label: result.label, usage: result.usage, role, uncertain: reasons.length > 0, reasons }
}

/** Display text of a classification, e.g. 「現在分詞・名詞を後ろから修飾」「語句（品詞は判定を保留）」. */
export function vocabularyGrammarLabel(g: VocabularyGrammar): string {
  if (g.uncertain && g.category === 'undetermined') return `${g.label}（品詞は判定を保留）`
  const main = g.usage ? `${g.label}・${g.usage}` : g.label
  return g.uncertain ? `${main}（判定に不確実な点あり）` : main
}
