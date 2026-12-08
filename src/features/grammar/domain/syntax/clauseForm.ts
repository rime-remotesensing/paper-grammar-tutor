/**
 * Phase 5 — what kind of clause a predicate head forms and what the clause does in its sentence,
 * from UD part of speech, morphological features, the Penn tag (when forwarded), the clause marker
 * and the dependency relation of the head. Shared by the Structure Tree (clause labels), the
 * vocabulary role (vocabularyGrammar.ts) and the Reading Guide facts, so the three never describe
 * the same clause differently. Nothing here depends on a particular word.
 */
import { normalizeDep, type StanzaToken } from '../stanzaSyntaxAuthority.ts'

/** Form of the clause's predicate: finite, or the kind of non-finite verb that heads it. */
export type ClauseForm = 'finite' | 'infinitive' | 'bareInfinitive' | 'pastParticiple' | 'presentParticiple' | 'ingForm' | 'gerund' | 'verbless'

/** What the clause does in the sentence (from the relation of its head). */
export type ClauseFunction =
  | 'main'
  | 'adverbial'      // advcl: modifies a verb / clause
  | 'relative'       // acl:relcl: relative clause of a noun
  | 'nounModifier'   // acl: non-finite (or finite) clause modifying a noun
  | 'object'         // ccomp: clausal object / complement of a verb
  | 'subject'        // csubj: clausal subject
  | 'verbComplement' // xcomp: open complement of a verb ("attempted to reconstruct")
  | 'parataxis'      // parataxis: a clause set side by side
  | 'appositive'     // appos: a clause standing in apposition (often after a colon)
  | 'coordinate'     // a coordinated clause with its own subject / after a semicolon
  | 'listItem'       // an item of a colon-introduced list
  | 'other'

const feat = (t: StanzaToken, name: string): string | null => {
  for (const pair of (t.feats ?? '').split('|')) {
    const [k, v] = pair.split('=')
    if (k === name && v !== undefined) return v
  }
  return null
}

function childrenOf(head: StanzaToken, tokens: readonly StanzaToken[]): StanzaToken[] {
  return tokens.filter((t) => t.head === head.id)
}

/** The verbal token that carries the clause's form: the head itself, or the copula of a
 * nominal / adjectival predicate ("is effective"). */
function verbalOf(head: StanzaToken, tokens: readonly StanzaToken[]): StanzaToken | null {
  if (head.upos === 'VERB' || head.upos === 'AUX') return head
  return childrenOf(head, tokens).find((c) => normalizeDep(c.deprel) === 'cop') ?? null
}

export function clauseFormOf(head: StanzaToken, tokens: readonly StanzaToken[]): ClauseForm {
  const children = childrenOf(head, tokens)
  // a finite auxiliary / copula makes the whole verb chain finite ("has been chosen", "is effective")
  if (children.some((c) => ['aux', 'cop'].includes(normalizeDep(c.deprel)) && feat(c, 'VerbForm') === 'Fin')) return 'finite'
  const verbal = verbalOf(head, tokens)
  if (!verbal) return 'verbless'
  const form = feat(verbal, 'VerbForm')
  const xpos = verbal.xpos ?? null
  if (form === 'Fin' || (xpos !== null && /^VB[DPZ]$/.test(xpos))) return 'finite'
  if (verbal !== head) {
    // copula of a non-finite nominal predicate ("to be effective", "being effective")
    if (form === 'Inf') return 'infinitive'
    if (form === 'Ger' || feat(verbal, 'Tense') === 'Pres') return 'ingForm'
    return 'verbless'
  }
  if (form === 'Inf' || xpos === 'VB') return children.some((c) => normalizeDep(c.deprel) === 'mark' && c.upos === 'PART') ? 'infinitive' : 'bareInfinitive'
  if (xpos === 'VBN' || (form === 'Part' && feat(head, 'Tense') === 'Past') || feat(head, 'Voice') === 'Pass') return 'pastParticiple'
  if (xpos === 'VBG' || form === 'Ger' || form === 'Part') {
    // after a preposition ("by combining ...") the -ing form is a gerund
    if (children.some((c) => normalizeDep(c.deprel) === 'mark' && c.upos === 'ADP') || children.some((c) => normalizeDep(c.deprel) === 'case')) return 'gerund'
    if (['csubj', 'obj', 'nsubj'].includes(normalizeDep(head.deprel))) return 'gerund'
    // modifying a noun, or a participle clause / complement of a verb: a present participle
    if (['acl', 'advcl', 'amod', 'xcomp'].includes(normalizeDep(head.deprel))) return 'presentParticiple'
    return 'ingForm'
  }
  return 'finite'
}

export function clauseFunctionOf(head: StanzaToken): ClauseFunction {
  if (head.deprel === 'acl:relcl') return 'relative'
  switch (normalizeDep(head.deprel)) {
    case 'root': return 'main'
    case 'advcl': return 'adverbial'
    case 'acl': return 'nounModifier'
    case 'ccomp': return 'object'
    case 'csubj': return 'subject'
    case 'xcomp': return 'verbComplement'
    case 'parataxis': return 'parataxis'
    case 'appos': return 'appositive'
    case 'conj': return 'coordinate'
    default: return 'other'
  }
}

const FORM_NAME: Record<Exclude<ClauseForm, 'finite' | 'verbless'>, string> = {
  infinitive: 'to不定詞句',
  bareInfinitive: '原形不定詞句',
  pastParticiple: '過去分詞句',
  presentParticiple: '現在分詞句',
  ingForm: '-ing形の句',
  gerund: '動名詞句',
}

/** Japanese label of a clause-level unit, e.g. 「副詞節」「to不定詞句（副詞的）」「関係節」.
 * A finite clause is a 節, a non-finite one a 句 (named after its verb form). */
export function clauseLabel(fn: ClauseFunction, form: ClauseForm, hasMarker: boolean): string {
  const nonFinite = form !== 'finite' && form !== 'verbless'
  const formName = nonFinite ? FORM_NAME[form as keyof typeof FORM_NAME] : null
  switch (fn) {
    case 'main': return '主節'
    case 'adverbial':
      // a participle clause without a conjunction is a 分詞構文 ("Trained on ..., the network ...")
      if (formName) return (form === 'presentParticiple' || form === 'pastParticiple' || form === 'ingForm') && !hasMarker ? '分詞構文（副詞的）' : `${formName}（副詞的）`
      return '副詞節（従属節）'
    case 'relative': return '関係節'
    case 'nounModifier': return formName ? `${formName}（名詞を修飾）` : '名詞を修飾する節'
    case 'object': return formName ? `${formName}（目的語）` : '名詞節（目的語）'
    case 'subject': return formName ? `${formName}（主語）` : '名詞節（主語）'
    case 'verbComplement': return formName ? `${formName}（動詞を補う）` : '補部の節'
    case 'parataxis': return formName ? `${formName}（並置）` : '並置された節'
    case 'appositive': return '同格の節'
    case 'coordinate': return '並列された節'
    case 'listItem': return '列挙された節'
    case 'other': return formName ?? '節'
  }
}

/** Short name of a clause for "…の中" (a word inside it): 「副詞節」「関係節」「名詞節」「現在分詞句」... */
export function clauseShortName(fn: ClauseFunction, form: ClauseForm): string {
  const nonFinite = form !== 'finite' && form !== 'verbless'
  if (nonFinite) return FORM_NAME[form as keyof typeof FORM_NAME]
  switch (fn) {
    case 'adverbial': return '副詞節'
    case 'relative': return '関係節'
    case 'object': case 'subject': return '名詞節'
    case 'main': return '主節'
    case 'listItem': return '列挙された節'
    case 'coordinate': return '並列された節'
    default: return '節'
  }
}

/** Short Japanese description of the clause's role for the vocabulary card of its predicate head
 * ("the predicate of a subordinate adverbial clause"), or null for the main clause. */
export function predicateClauseRole(fn: ClauseFunction, form: ClauseForm, hasMarker: boolean): string | null {
  if (fn === 'main') return null
  return `${clauseLabel(fn, form, hasMarker)}の述語`
}
