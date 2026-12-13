/**
 * Dependents shared by coordinated predicates ("We collected and analyzed the data").
 *
 * Universal Dependencies attaches a dependent that several coordinated predicates share to the FIRST
 * conjunct (the conjunct that heads the coordination); the parse itself does not mark it as shared. A
 * dependent attached to a conjunct but written AFTER a later conjunct of it cannot belong to that
 * conjunct alone in English word order, so its position is the evidence:
 *
 *   We collected the samples and analyzed the data.   "the samples" is before "analyzed": collected's own
 *   We collected and analyzed the data.               "the data" is after "analyzed": read with both
 *
 * The dependent is read with its owner and every later conjunct of the owner written before it, and only
 * when nothing of a later conjunct's own stands between that conjunct and the dependent (otherwise the
 * parse may have attached it to the wrong conjunct: it is left where the parse put it). It is classified:
 *  - argument (object / indirect object / complement): SHARED by all those predicates -- unless one of
 *    them already has an argument of the same kind, or its own subject (then nothing is claimed);
 *  - modifier (前置詞句・副詞・副詞節): written after the predicates, it modifies either all of them or
 *    only the nearest one; English word order does not decide which, so it is only marked as possibly
 *    shared (never asserted);
 *  - aside (a bracketed / unspecified dependent such as "(Step 1)"): relates to the whole coordination,
 *    not to the first predicate alone; no sharing is claimed.
 *
 * Coordinated copulas ("The model is and remains stable"): UD attaches the second verb to the copula
 * ("remains" conj -> "is"), the complement being the clause head. Such a conjunct with nothing of its
 * own (only its conjunction, punctuation, adverbs) shares the copular predicate's complement.
 *
 * Decided from dependency relations, tags and token order only; no word is inspected.
 */
import { childrenByHead, normalizeDep, type StanzaToken } from '../stanzaSyntaxAuthority.ts'

export type SharedSlot = 'object' | 'indirectObject' | 'complement'

export interface SharedDependent {
  /** Head token of the dependent (for a coordinated copula's complement: the copular clause head). */
  token: StanzaToken
  /** The predicate head the parse attaches it to. */
  owner: StanzaToken
  /** The verb tokens it is read with, in source order: the owner's verb (its copula for a copular
   * predicate) and the later conjuncts. */
  sharers: StanzaToken[]
  /** Predicate head ids of the sharers (a coordinated copula is its own predicate head). */
  sharerHeadIds: number[]
  kind: 'argument' | 'modifier' | 'aside'
  slot: SharedSlot | null
}

const ARGUMENT_SLOT: Record<string, SharedSlot> = { obj: 'object', ccomp: 'object', iobj: 'indirectObject' }
const MODIFIER_DEPS = new Set(['obl', 'advmod', 'advcl', 'nmod', 'npadvmod'])
const ASIDE_DEPS = new Set(['dep', 'appos'])
/** Dependents written after a verb that are part of its verb group or of the clause frame, never shared. */
const NOT_SHAREABLE = new Set(['punct', 'cc', 'conj', 'aux', 'cop', 'mark', 'nsubj', 'csubj', 'expl', 'compound', 'discourse', 'parataxis', 'list', 'vocative', 'reparandum', 'orphan', 'goeswith', 'fixed', 'flat'])

const SAME_CLASS: Record<SharedSlot, (dep: string) => boolean> = {
  object: (d) => d === 'obj' || d === 'ccomp',
  indirectObject: (d) => d === 'iobj',
  complement: (d) => d === 'xcomp',
}

function subtree(head: StanzaToken, byHead: Map<number, StanzaToken[]>): StanzaToken[] {
  const out: StanzaToken[] = []
  const stack = [head]
  const seen = new Set<number>()
  while (stack.length) {
    const t = stack.pop()!
    if (seen.has(t.id)) continue
    seen.add(t.id)
    out.push(t)
    stack.push(...(byHead.get(t.id) ?? []))
  }
  return out
}

const isNominalComplement = (t: StanzaToken, byHead: Map<number, StanzaToken[]>) =>
  ['ADJ', 'NOUN', 'PROPN', 'NUM', 'PRON'].includes(t.upos ?? '') && !(byHead.get(t.id) ?? []).some((c) => normalizeDep(c.deprel) === 'cop')

const hasOwnSubject = (t: StanzaToken, byHead: Map<number, StanzaToken[]>) =>
  (byHead.get(t.id) ?? []).some((c) => ['nsubj', 'csubj', 'expl'].includes(normalizeDep(c.deprel)) && c.start < t.start)

/** The copula of a copular predicate head, if any. */
const copulaOf = (p: StanzaToken, byHead: Map<number, StanzaToken[]>) => (byHead.get(p.id) ?? []).find((c) => normalizeDep(c.deprel) === 'cop') ?? null

/**
 * Verbs coordinated with the copula of copular predicate `p` ("is and remains stable"): conjuncts of
 * the copula with nothing of their own but a conjunction, punctuation or adverbs. Source order.
 */
export function coordinatedCopulas(p: StanzaToken, byHead: Map<number, StanzaToken[]>): StanzaToken[] {
  const cop = copulaOf(p, byHead)
  if (!cop) return []
  const out: StanzaToken[] = []
  const queue = [cop]
  while (queue.length) {
    const cur = queue.shift()!
    for (const c of byHead.get(cur.id) ?? []) {
      if (normalizeDep(c.deprel) !== 'conj' || !(c.upos === 'VERB' || c.upos === 'AUX')) continue
      if (c.start < cop.start || c.start > p.start) continue
      const own = (byHead.get(c.id) ?? []).filter((x) => !['cc', 'punct', 'advmod', 'conj'].includes(normalizeDep(x.deprel)))
      if (own.length > 0) continue
      out.push(c)
      queue.push(c)
    }
  }
  return out.sort((a, b) => a.start - b.start)
}

/** Later conjuncts of `owner` inside `chain` (reached through `conj` links, transitively). */
function laterConjuncts(owner: StanzaToken, chainIds: ReadonlySet<number>, byHead: Map<number, StanzaToken[]>): StanzaToken[] {
  const out: StanzaToken[] = []
  const queue = [owner]
  const seen = new Set([owner.id])
  while (queue.length) {
    const cur = queue.shift()!
    for (const c of byHead.get(cur.id) ?? []) {
      if (seen.has(c.id) || normalizeDep(c.deprel) !== 'conj' || !chainIds.has(c.id)) continue
      seen.add(c.id)
      if (c.start > owner.start) out.push(c)
      queue.push(c)
    }
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * Shared / possibly shared / whole-coordination dependents of the coordinated predicates `chain`
 * (predicate head ids of one clause, source order). Empty for a single predicate without coordinated
 * copulas.
 */
export function sharedDependentsOfChain(chain: readonly number[], tokens: readonly StanzaToken[], byHead: Map<number, StanzaToken[]> = childrenByHead([...tokens])): SharedDependent[] {
  const byId = new Map(tokens.map((t) => [t.id, t]))
  const chainIds = new Set(chain)
  const out: SharedDependent[] = []

  for (const id of chain) {
    const owner = byId.get(id)
    if (!owner) continue

    // a copular predicate whose copula is coordinated with further verbs: its complement is shared
    const copulas = coordinatedCopulas(owner, byHead)
    const cop = copulaOf(owner, byHead)
    if (cop && copulas.length > 0) {
      out.push({ token: owner, owner, sharers: [cop, ...copulas], sharerHeadIds: [owner.id, ...copulas.map((c) => c.id)], kind: 'argument', slot: 'complement' })
      continue
    }

    const later = laterConjuncts(owner, chainIds, byHead)
    if (later.length === 0) continue
    const accepted = new Set<number>()
    const dependents = (byHead.get(owner.id) ?? []).filter((d) => d.start > owner.end && !NOT_SHAREABLE.has(normalizeDep(d.deprel))).sort((a, b) => a.start - b.start)
    for (const d of dependents) {
      const before = later.filter((c) => c.start < d.start)
      if (before.length === 0) continue // written before the next conjunct: the owner's own
      const last = before[before.length - 1]!
      const sub = subtree(d, byHead)
      const subStart = Math.min(...sub.map((t) => t.start))
      if (subStart <= last.end) continue
      // nothing of the last conjunct's own (its object, its modifiers ...) between it and the dependent;
      // its phrasal-verb particle ("carried out") is part of its verb
      const gap = tokens.filter((t) => t.start >= last.end && t.end <= subStart)
      const clear = gap.every((t) => t.upos === 'PUNCT' || accepted.has(t.id) || (t.head === last.id && t.deprel === 'compound:prt'))
      if (!clear) continue
      const sharers = [owner, ...before]
      if (sharers.some((s) => s !== owner && hasOwnSubject(s, byHead))) continue

      const dep = normalizeDep(d.deprel)
      let kind: SharedDependent['kind'] | null = null
      let slot: SharedSlot | null = null
      if (ARGUMENT_SLOT[dep]) { kind = 'argument'; slot = ARGUMENT_SLOT[dep]! }
      else if (dep === 'xcomp' && isNominalComplement(d, byHead)) { kind = 'argument'; slot = 'complement' }
      else if (MODIFIER_DEPS.has(dep) || dep === 'xcomp') kind = 'modifier'
      else if (ASIDE_DEPS.has(dep)) kind = 'aside'
      if (!kind) continue
      if (kind === 'argument') {
        // a sharer with an argument of the same kind of its own, or a copular sharer, does not take it
        const conflict = sharers.some((s) => s !== owner && ((byHead.get(s.id) ?? []).some((c) => SAME_CLASS[slot!](normalizeDep(c.deprel))) || copulaOf(s, byHead) !== null))
        if (conflict) continue
      }
      for (const t of sub) accepted.add(t.id)
      out.push({ token: d, owner, sharers, sharerHeadIds: sharers.map((s) => s.id), kind, slot })
    }
  }
  return out
}
