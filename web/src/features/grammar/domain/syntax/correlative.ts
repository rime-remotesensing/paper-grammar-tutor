/**
 * Phase 5 — correlative coordination ("not only A but also B", "both A and B", "either A or B",
 * "neither A nor B"): the first part before the first member and the conjunction (with "also")
 * before a later member are ONE connector, read as a pair. Shared by the Structure Tree, the Basic
 * Skeleton and the vocabulary card so the three name it the same way.
 *
 * The pair is recognised from the parse only:
 *  - a `cc:preconj` dependent of the first member before it (UD's analysis of both / either /
 *    neither / whether), paired with the conjunction of a later member;
 *  - "not" + a focusing adverb (only / just / merely / simply) directly before the first member,
 *    parsed as its advmods, paired with a later member's "but". This is the one lexical rule:
 *    UD has no relation for this correlative, which is a closed expression of the grammar;
 *  - "also" directly after the later member's conjunction joins that conjunction ("but also").
 */

interface CorrelativeToken {
  id: number
  head: number
  deprel: string
  text: string
  start: number
  end: number
}

export interface Correlative<T extends CorrelativeToken = CorrelativeToken> {
  /** Tokens of the first part ("not only", "both"), in source order. */
  lead: T[]
  /** Per later member id: its conjunction with the words joining it ("but also"). */
  connectors: Map<number, T[]>
}

const FOCUS = new Set(['only', 'just', 'merely', 'simply'])
const base = (d: string) => d.split(':')[0] ?? d

/** No token of `tokens` lies between `a` and `b` (a before b). */
function adjacent(a: CorrelativeToken, b: CorrelativeToken, tokens: readonly CorrelativeToken[]): boolean {
  return a.end <= b.start && !tokens.some((t) => t.start >= a.end && t.end <= b.start)
}

/** The correlative pair of a coordination (`members` in source order: the first member, then its
 * conjuncts), or null when the coordination is not correlative. */
export function correlativeOf<T extends CorrelativeToken>(members: readonly T[], tokens: readonly T[]): Correlative<T> | null {
  if (members.length < 2) return null
  const first = members[0]!
  const childrenOf = (t: T) => tokens.filter((c) => c.head === t.id).sort((a, b) => a.start - b.start)
  const ccOf = (m: T) => childrenOf(m).find((c) => base(c.deprel) === 'cc' && c.deprel !== 'cc:preconj' && c.start < m.start) ?? null
  const later = members.slice(1).map((m) => ({ m, cc: ccOf(m) })).filter((x): x is { m: T; cc: T } => x.cc !== null)
  if (later.length === 0) return null

  const firstChildren = childrenOf(first)
  let lead: T[] = []
  const preconj = firstChildren.find((c) => c.deprel === 'cc:preconj' && c.start < first.start)
  if (preconj) lead = [preconj]
  else {
    const not = firstChildren.find((c) => base(c.deprel) === 'advmod' && c.text.toLowerCase() === 'not' && c.start < first.start)
    const focus = not && firstChildren.find((c) => base(c.deprel) === 'advmod' && FOCUS.has(c.text.toLowerCase()) && adjacent(not, c, tokens))
    if (not && focus && later.some((x) => x.cc.text.toLowerCase() === 'but')) lead = [not, focus]
  }
  if (lead.length === 0) return null

  const connectors = new Map<number, T[]>()
  for (const { m, cc } of later) {
    const also = childrenOf(m).find((c) => base(c.deprel) === 'advmod' && c.text.toLowerCase() === 'also' && adjacent(cc, c, tokens))
    connectors.set(m.id, also ? [cc, also] : [cc])
  }
  return { lead, connectors }
}

/** "not only … but also": the correlative written as one expression. */
export function correlativeText(c: Correlative): string {
  const later = [...c.connectors.values()][0] ?? []
  return `${c.lead.map((t) => t.text).join(' ')} … ${later.map((t) => t.text).join(' ')}`
}

/** The members of the coordination headed by `first`: it and its conj dependents, transitively. */
function membersFrom(first: CorrelativeToken, tokens: readonly CorrelativeToken[]): CorrelativeToken[] {
  const out = [first]
  const queue = [first]
  while (queue.length) {
    const cur = queue.shift()!
    for (const c of tokens) if (c.head === cur.id && base(c.deprel) === 'conj') { out.push(c); queue.push(c) }
  }
  return out.sort((a, b) => a.start - b.start)
}

/** The correlative a token is part of ("only" of "not only … but also"), or null. */
export function correlativeContaining(t: CorrelativeToken, tokens: readonly CorrelativeToken[]): Correlative | null {
  const head = tokens.find((x) => x.id === t.head)
  if (!head) return null
  // t belongs to the first member (lead) or to a later member (its conjunction / "also")
  const first = base(head.deprel) === 'conj' ? (() => {
    let cur = head
    for (let guard = 0; base(cur.deprel) === 'conj' && guard < 32; guard++) {
      const up = tokens.find((x) => x.id === cur.head)
      if (!up) break
      cur = up
    }
    return cur
  })() : head
  const c = correlativeOf(membersFrom(first, tokens), tokens)
  if (!c) return null
  const ids = new Set([...c.lead, ...[...c.connectors.values()].flat()].map((x) => x.id))
  return ids.has(t.id) ? c : null
}
