import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import { syntheticRangeAt, type Projection } from './textProjection.ts'
import { clauseFormOf, clauseFunctionOf, clauseLabelOf, clauseShortName, isExtraposedObjectInfinitive, isFormalObject, isPrepositionalGerund, type ClauseFunction } from './syntax/clauseForm.ts'
import { correlativeContaining, correlativeText } from './syntax/correlative.ts'
import { isPredicateLikeToken, childrenByHead } from './stanzaSyntaxAuthority.ts'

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
  /** The role of the item's head word inside its own clause, e.g. 「主語」「目的語」「述語」; for a word of
   * a subordinate / non-finite clause the clause is named too (「主語（副詞節（従属節）の中）」). Null
   * when not informative. */
  role: string | null
  /** Phase 5: for the predicate of a subordinate / non-finite / relative clause -- what that WHOLE
   * clause does and what it attaches to (「副詞節（従属節）の述語。節全体で「approaches」を修飾」). Kept apart
   * from `role`: the clause modifies the main verb, its predicate does not. Null otherwise. */
  clauseRole: string | null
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

const CLAUSE_HEAD_DEPRELS = new Set(['root', 'advcl', 'acl', 'ccomp', 'csubj', 'xcomp', 'parataxis', 'appos', 'conj'])

/** Head of the clause token `t` heads, when it heads one: a predicate-like token whose relation starts
 * a clause. A coordinated predicate (conj) belongs to the clause of its first conjunct. */
function clauseHeadOf(t: StanzaToken, all: readonly StanzaToken[], byHead: Map<number, StanzaToken[]>): StanzaToken | null {
  if (!isPredicateLikeToken(t, byHead) || !CLAUSE_HEAD_DEPRELS.has(base(t.deprel))) return null
  let head = t
  for (let guard = 0; base(head.deprel) === 'conj' && guard < 32; guard++) {
    const up = all.find((x) => x.id === head.head)
    // Phase 7: coordinated with something that is no predicate (the adjective "small" of "small
    // and short-lived fires"): a coordinated modifier, not the predicate of a coordinated clause
    if (!up || !isPredicateLikeToken(up, byHead)) return null
    head = up
  }
  return CLAUSE_HEAD_DEPRELS.has(base(head.deprel)) ? head : null
}

/** The first conjunct of a coordinated token ("small" for "lived" of "small and short-lived"). */
function firstConjunct(t: StanzaToken, all: readonly StanzaToken[]): StanzaToken {
  let cur = t
  for (let guard = 0; base(cur.deprel) === 'conj' && guard < 32; guard++) {
    const up = all.find((x) => x.id === cur.head)
    if (!up) break
    cur = up
  }
  return cur
}

/** The clause a token belongs to: the nearest clause head at or above it. */
function enclosingClause(t: StanzaToken, all: readonly StanzaToken[], byHead: Map<number, StanzaToken[]>): StanzaToken | null {
  let cur: StanzaToken | undefined = t
  for (let guard = 0; cur && guard < 64; guard++) {
    const h = clauseHeadOf(cur, all, byHead)
    if (h) return h
    cur = all.find((x) => x.id === cur!.head)
  }
  return null
}

interface ClauseInfo { fn: ClauseFunction; label: string; short: string }

function clauseInfo(head: StanzaToken, all: readonly StanzaToken[]): ClauseInfo {
  const fn = clauseFunctionOf(head)
  const marker = all.some((c) => c.head === head.id && base(c.deprel) === 'mark')
  const form = clauseFormOf(head, all)
  return { fn, label: clauseLabelOf(head, all, fn, marker), short: clauseShortName(fn, form) }
}

/** Japanese role of a token inside its own clause, from its own relation (and its children). */
function ownRole(t: StanzaToken, all: readonly StanzaToken[], byHead: Map<number, StanzaToken[]>): string | null {
  const children = all.filter((c) => c.head === t.id)
  const d = t.deprel
  if (d === 'nsubj' || d === 'nsubj:pass') return '主語'
  if (d === 'csubj' || d === 'csubj:pass') return '主語'
  if (d === 'obj') return isFormalObject(t, all) ? '目的語（形式目的語。内容は後ろの to不定詞句）' : '目的語'
  if (d === 'iobj') return '間接目的語'
  if (d === 'expl' && isFormalObject(t, all)) return '目的語（形式目的語。内容は後ろの to不定詞句）'
  if (clauseHeadOf(t, all, byHead)) {
    const main = d === 'root'
    if (children.some((c) => c.deprel === 'cop')) return main ? '補語（文の中心）' : '補語（述語の中心）'
    return t.upos === 'VERB' || t.upos === 'AUX' ? (main ? '述語（文の中心）' : '述語') : '句の中心'
  }
  if (d === 'root') return '句の中心'
  if (children.some((c) => c.deprel === 'cop')) return '補語'
  if (d === 'xcomp') return '補語'
  if (d === 'amod' || d === 'nummod') return '名詞を前から修飾'
  if (d === 'acl' || d === 'acl:relcl') return '名詞を後ろから修飾'
  // a part of a correlative pair ("only" of "not only … but also")
  const corr = correlativeContaining(t, all)
  if (corr) return `相関語句「${correlativeText(corr)}」の一部`
  if (d === 'advmod') return '修飾語'
  if (base(d) === 'obl') return '前置詞の目的語（動詞・文を修飾）'
  if (base(d) === 'nmod') return '前置詞の目的語（名詞を修飾）'
  if (d === 'compound') return '複合名詞の一部'
  if (d === 'conj') {
    // Phase 7: what it is coordinated with, and -- for coordinated modifiers of a noun -- what it does
    const first = firstConjunct(t, all)
    if (first.id === t.id) return '並列された要素'
    if (first.deprel === 'amod') return `名詞を前から修飾（「${first.text}」と並列）`
    return `「${first.text}」と並列された要素`
  }
  if (d === 'appos') return '同格'
  return null
}

/** Role of a token in its clause, naming the clause when it is not the main clause; and, for the
 * predicate of such a clause, what the whole clause does (`clauseRole`). */
export function roleOf(t: StanzaToken, all: readonly StanzaToken[]): { role: string | null; clauseRole: string | null } {
  const byHead = childrenByHead([...all])
  const own = ownRole(t, all, byHead)
  const clauseHead = enclosingClause(t, all, byHead)
  if (!clauseHead || base(clauseHead.deprel) === 'root') return { role: own, clauseRole: null }
  const info = clauseInfo(clauseHead, all)
  const isPredicate = clauseHeadOf(t, all, byHead) !== null
  if (!isPredicate) return { role: own ? `${own}（${info.short}の中）` : null, clauseRole: null }
  const governor = all.find((x) => x.id === clauseHead.head)
  const target = governor ? `「${governor.text}」` : null
  const does: Partial<Record<ClauseFunction, string>> = {
    adverbial: target ? `節全体で${target}を修飾` : '節全体で文を修飾',
    relative: target ? `節全体で名詞${target}を修飾` : '節全体で名詞を修飾',
    nounModifier: target ? `節全体で名詞${target}を修飾` : '節全体で名詞を修飾',
    object: target ? `節全体が${target}の目的語` : '節全体が目的語',
    subject: '節全体が主語',
    verbComplement: target ? `節全体で${target}を補う` : undefined,
    parataxis: '節全体を並べて補足',
    appositive: target ? `節全体で${target}と同格` : undefined,
    coordinate: target ? `節全体で${target}の節と並列` : undefined,
  } as const
  const marker = all.find((c) => c.head === clauseHead.id && base(c.deprel) === 'mark')
  const detail = isExtraposedObjectInfinitive(clauseHead, all)
    ? '形式目的語 it が指す内容を表す'
    : isPrepositionalGerund(clauseHead, all) && marker && target
      ? `前置詞「${marker.text}」の目的語として${target}を補う`
      : does[info.fn]
  return { role: own, clauseRole: `${info.label}の述語${detail ? `。${detail}` : ''}` }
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
    // an -ing clause after a marker that complements an adjective / noun ("the cost of labeling")
    if (isPrepositionalGerund(t, all)) return { category: 'gerund', label: '動名詞', usage: '前置詞の目的語', uncertain: null }
    if (d === 'amod') return { category: 'presentParticiple', label: '現在分詞', usage: '名詞を前から修飾', uncertain: null }
    if (d === 'acl') return { category: 'presentParticiple', label: '現在分詞', usage: '名詞を後ろから修飾', uncertain: null }
    if (d === 'csubj') return { category: 'gerund', label: '動名詞', usage: '主語', uncertain: null }
    if (d === 'obj' || d === 'xcomp' || d === 'ccomp') return { category: 'gerund', label: '動名詞', usage: '目的語', uncertain: null }
    if (d === 'advcl' || d === 'obl' || d === 'nmod') {
      // after a preposition ("by combining ...") it is the preposition's object; without one, a participle clause
      if (marker && marker.upos === 'ADP') return { category: 'gerund', label: '動名詞', usage: '前置詞の目的語', uncertain: null }
      // the marker of an -ing clause that complements an adjective / noun can only be a preposition
      if (marker && isPrepositionalGerund(t, all)) return { category: 'gerund', label: '動名詞', usage: '前置詞の目的語', uncertain: null }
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
      // Phase 7: one hyphenated word ending in a participle ("short-lived", "well-known") used as a
      // modifier of a noun -- directly (amod) or coordinated with one -- is a compound adjective
      // (members never include punctuation: a gap between two members must be exactly one hyphen token)
      const joinedByHyphen = (a: StanzaToken, b: StanzaToken) => all.some((x) => /^[-‐‑–]$/.test(x.text) && x.start === a.end && x.end === b.start)
      const hyphenated = members.length >= 2 && members.every((t, i) => i === 0 || members[i - 1]!.end === t.start || joinedByHyphen(members[i - 1]!, t)) && members.some((t, i) => i > 0 && joinedByHyphen(members[i - 1]!, t))
      const adjectival = h.deprel === 'amod' || (base(h.deprel) === 'conj' && firstConjunct(h, all).deprel === 'amod')
      if (hyphenated && adjectival) return { ...phrase('adjectivePhrase'), label: '複合形容詞' }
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
  // Phase 5 note: `all` should be the CSR's normalised tokens (syntaxTokensForGrammar) so the role
  // agrees with the Basic Skeleton and the Tree (e.g. a demoted figure label).
  const covered = tokens.filter((t) => t.start < range.end && t.end > range.start)
  const tokenIds = covered.map((t) => t.token.id)
  if (covered.length === 0) {
    return { tokenIds, category: 'undetermined', label: '語句', usage: null, role: null, clauseRole: null, uncertain: true, reasons: ['構文解析の単語と対応付けられません'] }
  }
  if (covered.some((t) => t.synthetic)) {
    return { tokenIds, category: 'math', label: '数式・記号を含む語句', usage: null, role: null, clauseRole: null, uncertain: false, reasons: [] }
  }
  const reasons: string[] = []
  if (covered[0]!.start !== range.start || covered[covered.length - 1]!.end !== range.end) {
    reasons.push('語の区切りが構文解析の単語の区切りと一致しません')
  }
  const members = covered.map((t) => t.token).filter((t) => !isPunct(t))
  if (members.length === 0) {
    return { tokenIds, category: 'undetermined', label: '記号', usage: null, role: null, clauseRole: null, uncertain: true, reasons: ['記号のみです'] }
  }
  const result = members.length === 1 ? singleWord(members[0]!, all) : multiWord(members, all)
  if (result.uncertain) reasons.push(result.uncertain)
  const ids = new Set(members.map((t) => t.id))
  const heads = members.filter((t) => !ids.has(t.head))
  // Phase 7: a word the role text names may be an analysis stand-in for a formula ("the formula",
  // MATH_EXPR): it is named 数式, never by the stand-in's spelling
  const standIns = new Set(tokens.filter((t) => t.synthetic).map((t) => t.token.id))
  const named = standIns.size > 0 ? all.map((t) => (standIns.has(t.id) ? { ...t, text: '数式' } : t)) : all
  const { role, clauseRole } = heads.length === 1 && result.category !== 'undetermined' ? roleOf(heads[0]!, named) : { role: null, clauseRole: null }
  return { tokenIds, category: result.category, label: result.label, usage: result.usage, role, clauseRole, uncertain: reasons.length > 0, reasons }
}

/** Display text of a classification, e.g. 「現在分詞・名詞を後ろから修飾」「語句（品詞は判定を保留）」. */
export function vocabularyGrammarLabel(g: VocabularyGrammar): string {
  if (g.uncertain && g.category === 'undetermined') return `${g.label}（品詞は判定を保留）`
  const main = g.usage ? `${g.label}・${g.usage}` : g.label
  return g.uncertain ? `${main}（判定に不確実な点あり）` : main
}

/**
 * Phase 5 — the tokens every vocabulary classification reads: the CSR's normalised parse (the same
 * heads the Basic Skeleton and the Structure Tree use -- e.g. a leading figure label demoted, each
 * sentence unit re-rooted), with the parser's own lemma / Penn tag. Falls back to the raw tokens
 * when there is no CSR.
 */
export function grammarTokensOf(syntax: { stanzaTokens: StanzaToken[] | null; syntax: { tokens: Array<{ id: number; head: number; deprel: string }> } | null } | null): StanzaToken[] | null {
  const raw = syntax?.stanzaTokens ?? null
  if (!raw) return null
  const csr = syntax?.syntax
  if (!csr || csr.tokens.length !== raw.length) return raw
  const normalised = new Map(csr.tokens.map((t) => [t.id, t]))
  return raw.map((t) => {
    const n = normalised.get(t.id)
    return n ? { ...t, head: n.head, deprel: n.deprel } : t
  })
}
