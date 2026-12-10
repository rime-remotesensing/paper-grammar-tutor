/**
 * Phase 2B — input kind, finiteness and partial-selection signals for one sentence unit.
 *
 * Every rule uses general grammatical evidence from the dependency parse only: UD part of
 * speech, morphological features (VerbForm, Mood, PronType), dependency labels, token order,
 * punctuation and letter case. No specific word is matched. The parse itself can be wrong
 * (e.g. a gerund-headed title tagged as a noun compound); the kind then follows the parse and
 * the error is the parser's, measured separately in evaluation.
 *
 * Decision order for the unit's root token:
 *  1. Not predicate-like (no VERB/AUX, no copula):
 *       nominal root (NOUN/PROPN/PRON/NUM/DET) -> prepPhrase when a `case` dependent precedes it,
 *       else nounPhrase; ADJ/ADV root -> otherPhrase; anything else (PUNCT/SYM/X) -> undetermined.
 *  2. Predicate-like, non-finite (VerbForm Inf/Part/Ger and no finite auxiliary/copula)
 *       -> nonFinitePhrase.
 *  3. Finite, introduced by a subordinator (SCONJ `mark` before the predicate) or by a relative
 *       word (PronType=Rel dependent before the predicate) -> subordinateClauseOnly. Also an
 *       embedded wh-clause: the first word is interrogative (PronType=Int), it is not part of the
 *       subject, an overt subject precedes the finite verb/auxiliary (no subject-auxiliary
 *       inversion) and there is no question mark ("When the data are imbalanced.") -- a main-clause
 *       question would invert ("When are the data imbalanced?").
 *  4. Finite, imperative mood, no overt subject -> clause + trait 'imperative'.
 *  5. Otherwise -> clause (buildCanonicalSyntax turns a clause without a usable subject, or with
 *     partial-selection signals, into 'fragment').
 */
import { childrenByHead, isPredicateLikeToken, normalizeDep, type StanzaToken } from '../stanzaSyntaxAuthority.ts'
import type { Finiteness, InputKind, InputTrait, TokenOrigin } from './canonicalSyntax.ts'

export interface UnitClassification {
  kind: InputKind
  traits: InputTrait[]
  root: StanzaToken | null
  finiteness: Finiteness
  /** For nonFinitePhrase: the root's VerbForm (Inf / Part / Ger), for the display label. */
  verbForm: 'Inf' | 'Part' | 'Ger' | null
}

const AUX_DEPRELS = new Set(['aux', 'cop'])

function feat(token: StanzaToken | undefined, name: string): string | null {
  const m = new RegExp(`(?:^|\\|)${name}=([^|]+)`).exec(token?.feats ?? '')
  return m ? m[1]! : null
}

function auxiliaries(token: StanzaToken, byHead: Map<number, StanzaToken[]>): StanzaToken[] {
  return (byHead.get(token.id) ?? []).filter((c) => AUX_DEPRELS.has(normalizeDep(c.deprel)))
}

/** Finite when the predicate head or one of its auxiliaries/copula is finite (VerbForm=Fin or
 * an indicative/imperative/subjunctive Mood); non-finite when only Inf/Part/Ger forms occur. */
export function finitenessOf(head: StanzaToken, byHead: Map<number, StanzaToken[]>): Finiteness {
  const group = [head, ...auxiliaries(head, byHead)]
  if (group.some((t) => feat(t, 'VerbForm') === 'Fin' || feat(t, 'Mood') !== null)) return 'finite'
  if (group.some((t) => ['Inf', 'Part', 'Ger'].includes(feat(t, 'VerbForm') ?? ''))) return 'nonFinite'
  return 'unknown'
}

export function moodOf(head: StanzaToken, byHead: Map<number, StanzaToken[]>): 'indicative' | 'imperative' | 'unknown' {
  const group = [head, ...auxiliaries(head, byHead)]
  if (group.some((t) => feat(t, 'Mood') === 'Imp')) return 'imperative'
  if (group.some((t) => feat(t, 'Mood') === 'Ind')) return 'indicative'
  return 'unknown'
}

const NOMINAL_UPOS = new Set(['NOUN', 'PROPN', 'PRON', 'NUM', 'DET'])

export function classifyUnit(tokens: readonly StanzaToken[]): UnitClassification {
  const byHead = childrenByHead([...tokens])
  const root = tokens.find((t) => t.head === 0) ?? null
  if (!root) return { kind: 'undetermined', traits: [], root: null, finiteness: 'unknown', verbForm: null }
  const children = byHead.get(root.id) ?? []
  const traits: InputTrait[] = []
  if (!isPredicateLikeToken(root, byHead) && children.some((c) => c.start < root.start && ['discourse', 'vocative', 'dep', 'list'].includes(normalizeDep(c.deprel)) && /\d/.test(c.text))) {
    traits.push('labelPrefix')
  }

  if (!isPredicateLikeToken(root, byHead)) {
    if (NOMINAL_UPOS.has(root.upos ?? '')) {
      const prep = children.some((c) => normalizeDep(c.deprel) === 'case' && c.start < root.start)
      return { kind: prep ? 'prepPhrase' : 'nounPhrase', traits, root, finiteness: 'unknown', verbForm: null }
    }
    if (root.upos === 'ADJ' || root.upos === 'ADV') return { kind: 'otherPhrase', traits, root, finiteness: 'unknown', verbForm: null }
    return { kind: 'undetermined', traits, root, finiteness: 'unknown', verbForm: null }
  }

  const finiteness = finitenessOf(root, byHead)
  if (finiteness === 'nonFinite') {
    const vf = feat(root, 'VerbForm') ?? auxiliaries(root, byHead).map((a) => feat(a, 'VerbForm')).find((v) => v !== null) ?? null
    return { kind: 'nonFinitePhrase', traits, root, finiteness, verbForm: vf === 'Inf' || vf === 'Part' || vf === 'Ger' ? vf : null }
  }

  const before = (t: StanzaToken) => t.start < root.start
  const subordinator = children.some((c) => normalizeDep(c.deprel) === 'mark' && c.upos === 'SCONJ' && before(c))
  const relativeWord = children.some((c) => before(c) && feat(c, 'PronType') === 'Rel')
  if (subordinator || relativeWord || isEmbeddedWhClause(tokens, root, byHead)) {
    if (relativeWord && !subordinator) traits.push('relativeClauseOnly')
    return { kind: 'subordinateClauseOnly', traits, root, finiteness, verbForm: null }
  }

  const hasSubject = children.some((c) => /^(nsubj|csubj|expl)/.test(c.deprel))
  if (!hasSubject && moodOf(root, byHead) === 'imperative') traits.push('imperative')
  return { kind: 'clause', traits, root, finiteness, verbForm: null }
}

const CLAUSAL_DEPRELS = new Set(['advcl', 'ccomp', 'xcomp', 'acl', 'csubj', 'parataxis', 'conj', 'list', 'dep'])

/** See decision 3: an interrogative-introduced clause without subject-auxiliary inversion. */
function isEmbeddedWhClause(tokens: readonly StanzaToken[], root: StanzaToken, byHead: Map<number, StanzaToken[]>): boolean {
  if (tokens.some((t) => t.text === '?')) return false
  const first = tokens.find((t) => t.upos !== 'PUNCT')
  if (!first || feat(first, 'PronType') !== 'Int' || first.id === root.id) return false
  const subject = (byHead.get(root.id) ?? []).find((c) => /^(nsubj|csubj)/.test(c.deprel))
  if (!subject || subject.id === first.id) return false
  // The wh-word must belong to the ROOT clause itself -- not to a preposed adverbial clause
  // ("When the data are noisy, the model fails." is a complete sentence) -- and must not sit
  // inside the subject ("Which method performs best" is not embedded).
  const byId = new Map(tokens.map((t) => [t.id, t]))
  for (let t: StanzaToken | undefined = first; t && t.head !== 0; t = byId.get(t.head)) {
    if (t.id === subject.id || CLAUSAL_DEPRELS.has(normalizeDep(t.deprel))) return false
  }
  const finite = [root, ...auxiliaries(root, byHead)].filter((t) => feat(t, 'VerbForm') === 'Fin' || feat(t, 'Mood') !== null)
  return finite.length > 0 && finite.every((t) => subject.start < t.start)
}

/**
 * Signals that the selection begins or ends inside a larger sentence. Only the FIRST and LAST
 * source tokens are inspected (an analysis-only surrogate or appended period at either edge
 * means "no evidence"):
 *  - starts mid-constituent: a coordinating conjunction, or a lowercase function word / verb
 *    (DET, ADP, PART, AUX, VERB, ADV, PRON, CCONJ) -- an English sentence starts with a capital,
 *    while a lowercase variable name (NOUN/X/SYM, e.g. "x_i") is not evidence;
 *  - ends mid-constituent: a comma/semicolon/colon/dash, a conjunction or determiner, or a
 *    preposition that governs nothing (no object follows it).
 */
export function detectPartialSelection(
  _text: string,
  tokens: readonly StanzaToken[],
  origins: ReadonlyMap<number, TokenOrigin>,
): { startsMid: boolean; endsMid: boolean; tokenIds: number[] } {
  const byHead = childrenByHead([...tokens])
  const sorted = [...tokens].sort((a, b) => a.start - b.start)
  const ids: number[] = []
  const first = sorted[0]
  let startsMid = false
  if (first && origins.get(first.id) === 'source') {
    const lowerStart = /^\p{Ll}/u.test(first.text)
    if (first.upos === 'CCONJ') startsMid = true
    else if (lowerStart && ['DET', 'ADP', 'PART', 'AUX', 'VERB', 'ADV', 'PRON', 'SCONJ'].includes(first.upos ?? '')) startsMid = true
    if (startsMid) ids.push(first.id)
  }
  // last token, ignoring one sentence-final mark (source or appended)
  let lastIndex = sorted.length - 1
  if (lastIndex >= 0 && /^[.!?]$/.test(sorted[lastIndex]!.text) && sorted[lastIndex]!.upos === 'PUNCT') lastIndex--
  const last = sorted[lastIndex]
  let endsMid = false
  if (last && origins.get(last.id) === 'source') {
    const dep = last.deprel
    const governsNothing = (byHead.get(last.id) ?? []).length === 0
    if (last.upos === 'PUNCT' && /^[,;:\-–—]$/.test(last.text)) endsMid = true
    else if (last.upos === 'CCONJ' || last.upos === 'DET') endsMid = true
    else if (last.upos === 'ADP' && governsNothing && !['case', 'fixed', 'compound:prt', 'mark', 'advmod'].includes(dep)) endsMid = true
    if (endsMid) ids.push(last.id)
  }
  return { startsMid, endsMid, tokenIds: ids }
}

/** Dependency labels under which a token heads (or continues) a clause; a subject attached to a
 * token with any OTHER label means the parser contradicts itself. */
const CLAUSE_HEAD_DEPRELS = new Set(['root', 'advcl', 'acl', 'ccomp', 'csubj', 'parataxis', 'conj', 'xcomp', 'list', 'appos', 'dep'])

/** Subjects whose head token is not a clause head (see CLAUSE_HEAD_DEPRELS). */
export function inconsistentSubjectAttachments(tokens: readonly StanzaToken[]): StanzaToken[] {
  const byId = new Map(tokens.map((t) => [t.id, t]))
  return tokens.filter((t) => {
    if (!/^(nsubj|csubj)/.test(t.deprel)) return false
    const head = byId.get(t.head)
    return head !== undefined && !CLAUSE_HEAD_DEPRELS.has(normalizeDep(head.deprel))
  })
}
