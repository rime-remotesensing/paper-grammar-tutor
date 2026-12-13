/**
 * Phase 5 — the Structure Tree of a clause-like unit, built from the SAME dependency analysis and the
 * SAME constituent rules as the CSR / Basic Skeleton (stanzaSyntaxAuthority.ts: clause frames,
 * coordinated-predicate chains, predicate frames, citation-safe constituent spans). It replaces the
 * former stanzaStructureTree.ts, which re-derived clauses and constituents with its own copies of
 * those rules plus many single-purpose repairs.
 *
 * One recursive walk over the dependency tree decides, for every dependent, ONE of:
 *  - inline: part of its head's text (determiners, adjectives, compounds, prepositions, auxiliaries,
 *    restrictive nominal modifiers ...);
 *  - its own node: an argument slot (subject / object / indirect object / complement), a modifier of
 *    a verb (前置詞句・副詞), a clause (subordinate, relative, non-finite, complement, paratactic,
 *    appositive, coordinated), a coordination member, a list item, an appositive aside, a label.
 * Because every token has exactly one head, every token is decided once: no element is shown twice,
 * no cycle can arise and siblings are emitted in source order. A final coverage pass attaches any
 * content token that no node shows (a structure this walk does not name) to the node that shows its
 * head, so meaningful material is never silently dropped. Nothing here inspects a particular word:
 * only UD tags, features, relations, positions and punctuation.
 *
 * Node shape (StructureTreeNode): `text/start/end` = the element's own source span (token-aligned);
 * `presentationSpan` = the part shown on its row when children show the rest (an empty presentation
 * marks a pure container, e.g. a coordination); `clauseType` + `clauseLabel` mark a clause-level
 * node, whose row shows its marker and label while its children show its content.
 */
import type { Span } from '../../schemas/grammarAnalysis.schema.ts'
import {
  buildClauseFrames,
  buildPredicateFrame,
  childrenByHead,
  clauseBoundaryIds,
  convertPredicateFrame,
  coordinatedPredicateChain,
  findPostnominalComplementToken,
  groundConstituentSpan,
  isCitationLike,
  isPredicateLikeToken,
  normalizeDep,
  spanFromTokens,
  type ClauseFrame,
  type StanzaToken,
} from '../stanzaSyntaxAuthority.ts'
import type { StructureDisplayRole, StructureTreeNode } from '../structureTree.ts'
import { clauseFunctionOf, clauseLabelOf, isFormalObject, type ClauseFunction } from './clauseForm.ts'
import { correlativeOf } from './correlative.ts'
import { sharedDependentsOfChain, type SharedDependent } from './sharedDependents.ts'


/** Dependents of a predicate that are part of the verb group or handled as its arguments. */
const PREDICATE_INTERNAL = new Set(['aux', 'cop', 'mark', 'cc', 'punct', 'nsubj', 'csubj', 'obj', 'iobj', 'expl'])
/** Relations whose dependent forms a clause-level node when it is predicate-like. */
const CLAUSAL = new Set(['advcl', 'ccomp', 'xcomp', 'csubj', 'parataxis', 'acl', 'appos', 'conj', 'dep', 'list'])
/** Relations of a label written before what it labels ("Fig. 3.", "Table 2"). */
const LABEL_DEPS = new Set(['discourse', 'vocative', 'dep', 'list'])

interface Ctx {
  text: string
  tokens: StanzaToken[]
  byId: Map<number, StanzaToken>
  byHead: Map<number, StanzaToken[]>
  frames: Map<number, ClauseFrame>
  /** Heads already rendered as a node (each dependency subtree is rendered once). */
  rendered: Set<number>
  /** Character ranges of the parenthetical citations of the text (left out of the Tree). */
  citations: Array<[number, number]>
}

const sortNodes = (nodes: StructureTreeNode[]) => [...nodes].sort((a, b) => a.start - b.start || a.end - b.end)
const toSpan = (s: { text: string; start: number; end: number }): Span => ({ text: s.text, start: s.start, end: s.end })

function subtreeTokens(head: StanzaToken, ctx: Ctx): StanzaToken[] {
  const out: StanzaToken[] = []
  const stack = [head]
  const seen = new Set<number>()
  while (stack.length) {
    const t = stack.pop()!
    if (seen.has(t.id)) continue
    seen.add(t.id)
    out.push(t)
    stack.push(...(ctx.byHead.get(t.id) ?? []))
  }
  return out
}

/** Span of tokens without leading / trailing punctuation (null when nothing remains). */
function trimmedSpan(tokens: readonly StanzaToken[], ctx: Ctx): Span | null {
  const sorted = [...tokens].sort((a, b) => a.start - b.start)
  let a = 0
  let b = sorted.length
  while (a < b && sorted[a]!.upos === 'PUNCT' && !/^[([{]$/.test(sorted[a]!.text)) a++
  while (b > a && sorted[b - 1]!.upos === 'PUNCT' && !/^[)\]}]$/.test(sorted[b - 1]!.text)) b--
  return spanFromTokens(ctx.text, sorted.slice(a, b))
}

function tokensIn(span: { start: number; end: number }, ctx: Ctx): StanzaToken[] {
  return ctx.tokens.filter((t) => t.start >= span.start && t.end <= span.end)
}

function node(role: StructureDisplayRole, span: Span, children: StructureTreeNode[] = [], extra: Partial<StructureTreeNode> = {}): StructureTreeNode {
  return { text: span.text, role, start: span.start, end: span.end, children: sortNodes(children), ...extra }
}

const isContent = (t: StanzaToken) => t.upos !== 'PUNCT'

/** A parenthetical citation ("(Smith et al., 2019)", "[12]") is left out of the Tree like it is left
 * out of the Basic Skeleton; a narrative citation ("reported by Smith et al. (2019)") is part of the
 * sentence (here the agent of "reported") and is shown. */
function isParentheticalCitation(span: Span): boolean {
  return /^[([]/.test(span.text.trim()) && isCitationLike(span)
}

/** `tokens` (a dependent's subtree) without parenthetical citations: every bracketed group of the
 * text ("( ... )" / "[ ... ]", found by bracket matching) whose content is a citation is removed with
 * its brackets, so a clause or modifier ending in "(Smith et al., 2019; Lee, 2020)" does not carry the
 * citation in its span. */
function withoutParentheticalCitations(tokens: StanzaToken[], ctx: Ctx): StanzaToken[] {
  if (ctx.citations.length === 0) return tokens
  return tokens.filter((t) => !inCitation(t, ctx))
}

const inCitation = (t: StanzaToken, ctx: Ctx) => ctx.citations.some(([s0, e0]) => t.start >= s0 && t.end <= e0)

/** Every top-level bracketed group ("( ... )" / "[ ... ]", by bracket matching) whose content is a
 * citation. */
function parentheticalCitationRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  const stack: number[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '(' || ch === '[') stack.push(i)
    else if ((ch === ')' || ch === ']') && stack.length > 0) {
      const open = stack.pop()!
      if (stack.length === 0 && isParentheticalCitation({ text: text.slice(open, i + 1), start: open, end: i + 1 })) ranges.push([open, i + 1])
    }
  }
  return ranges
}

/** Source extent of nodes including every descendant (set-off children may lie outside a node). */
function extent(nodes: readonly StructureTreeNode[]): { start: number; end: number } | null {
  let start = Infinity
  let end = -Infinity
  const visit = (n: StructureTreeNode) => {
    if (n.end > n.start) { start = Math.min(start, n.start); end = Math.max(end, n.end) }
    if (n.marker) { start = Math.min(start, n.marker.start); end = Math.max(end, n.marker.end) }
    n.children.forEach(visit)
  }
  nodes.forEach(visit)
  return start < end ? { start, end } : null
}

const ccOf = (t: StanzaToken, ctx: Ctx) => (ctx.byHead.get(t.id) ?? []).find((c) => normalizeDep(c.deprel) === 'cc' && c.start < t.start) ?? null

/** The clause's marker: its first `mark` dependent before it, with the marks directly following it
 * ("so that", "as if"); a mark elsewhere in the clause is not part of the marker. */
const markerOf = (t: StanzaToken, ctx: Ctx) => {
  const marks = (ctx.byHead.get(t.id) ?? []).filter((c) => normalizeDep(c.deprel) === 'mark' && c.start < t.start).sort((a, b) => a.start - b.start)
  if (marks.length === 0) return null
  // a multiword marker is one mark with its `fixed` parts ("so that", "even though")
  const withFixed = (m: StanzaToken) => [m, ...(ctx.byHead.get(m.id) ?? []).filter((c) => normalizeDep(c.deprel) === 'fixed')]
  const run = withFixed(marks[0]!)
  for (const m of marks.slice(1)) {
    const end = Math.max(...run.map((r) => r.end))
    if (ctx.tokens.some((x) => x.start >= end && x.end <= m.start)) break
    run.push(...withFixed(m))
  }
  for (const r of run) ctx.rendered.add(r.id)
  return spanFromTokens(ctx.text, run)
}

// ---------------------------------------------------------------------------- nominal constituents

/** The members of a coordination rooted at `head` (head + its conj chain, transitively), in source
 * order. Predicate-like conjuncts of a nominal head belong to a neighbouring clause (the parse
 * coordinates a clause with a noun) and are not members. */
function coordinationMembers(head: StanzaToken, ctx: Ctx, within: ReadonlySet<number>, allowPredicates: boolean): StanzaToken[] {
  const members = [head]
  const queue = [head]
  while (queue.length) {
    const cur = queue.shift()!
    for (const c of ctx.byHead.get(cur.id) ?? []) {
      if (normalizeDep(c.deprel) !== 'conj' || !within.has(c.id)) continue
      if (!allowPredicates && isPredicateLikeToken(c, ctx.byHead) && !isPredicateLikeToken(head, ctx.byHead)) continue
      members.push(c)
      queue.push(c)
    }
  }
  return members.sort((a, b) => a.start - b.start)
}

/** Positional segments of a coordination inside `tokens`: member i runs from its own first token
 * (after its conjunction and commas) to just before member i+1's conjunction. Shared material before
 * the first member stays with the first member, after the last with the last (as it is read). */
function memberSegments(members: StanzaToken[], tokens: readonly StanzaToken[], ctx: Ctx): Array<{ member: StanzaToken; tokens: StanzaToken[]; connector: Span | undefined }> {
  const sorted = [...tokens].sort((a, b) => a.start - b.start)
  const connectors = members.map((m, i) => (i > 0 ? ccOf(m, ctx) : null))
  const connectorIds = new Set(connectors.filter((c): c is StanzaToken => c !== null).map((c) => c.id))
  const memberIds = new Set(members.map((m) => m.id))
  const starts = members.map((m, i) => {
    if (i === 0) return sorted[0]!.start
    // the member's own words before its head ("slope-unit" of "slope-unit morphology"), never a
    // later member's, nor its conjunction / commas
    const own: StanzaToken[] = []
    const stack = [m]
    while (stack.length) {
      const t = stack.pop()!
      own.push(t)
      for (const c of ctx.byHead.get(t.id) ?? []) if (!memberIds.has(c.id)) stack.push(c)
    }
    const pre = own.filter((t) => t.start < m.start && !(t.head === m.id && (normalizeDep(t.deprel) === 'cc' || t.upos === 'PUNCT')))
    return Math.min(m.start, ...pre.map((t) => t.start))
  })
  return members.map((m, i) => {
    const from = starts[i]!
    const to = i + 1 < members.length ? starts[i + 1]! : Infinity
    const seg = sorted.filter((t) => t.start >= from && t.start < to && !connectorIds.has(t.id))
    const cc = connectors[i]
    if (cc) ctx.rendered.add(cc.id)
    return { member: m, tokens: seg, connector: cc ? toSpan(spanFromTokens(ctx.text, [cc])!) : undefined }
  })
}

interface ConstituentOptions {
  noCoordination?: boolean
  noSetOff?: boolean
  /** Part of an enclosing constituent (a phrase inside it): its set-off material is collected by the
   * enclosing constituent, which is where it is written (after the whole phrase). */
  nested?: boolean
  /** False for a node whose children also include other rows (a subject carries its predicates): its
   * inner prepositional phrases are split off only when a clause inside them must be shown. */
  collapsible?: boolean
  roleLabel?: string
}

/** Relations of a clause that modifies / complements a nominal or adjectival head. */
const HEAD_CLAUSE_DEPS = new Set(['acl', 'advcl', 'xcomp', 'ccomp'])

const hasCase = (d: StanzaToken, ctx: Ctx) => (ctx.byHead.get(d.id) ?? []).some((c) => normalizeDep(c.deprel) === 'case' && c.start < d.start)

/** A clause (predicate-like clausal dependent) anywhere in `tokens`. */
const containsClauseToken = (tokens: readonly StanzaToken[], ctx: Ctx) =>
  tokens.some((t) => (HEAD_CLAUSE_DEPS.has(normalizeDep(t.deprel)) || t.deprel === 'acl:relcl') && isPredicateLikeToken(t, ctx.byHead))

const containsClauseNode = (n: StructureTreeNode): boolean => n.clauseType !== undefined || n.children.some(containsClauseNode)

type InnerKind = 'clause' | 'phrase' | 'aside'

/** What a dependent `d` written after its head inside a phrase is, when the phrase shows it as a
 * row of its own: a clause modifying / complementing the head, a prepositional phrase modifying it,
 * or a bracketed aside ("(TSAM)"). Null when it stays part of the head's text. */
function innerKindOf(d: StanzaToken, span: Span | null, ctx: Ctx): InnerKind | null {
  if (!span || isParentheticalCitation(span)) return null
  const dep = normalizeDep(d.deprel)
  if (HEAD_CLAUSE_DEPS.has(dep) && isPredicateLikeToken(d, ctx.byHead)) return 'clause'
  if ((dep === 'nmod' || dep === 'obl') && d.deprel !== 'nmod:poss' && hasCase(d, ctx) && phraseHostOf(d, ctx) !== null) return 'phrase'
  if (dep === 'appos' && /^[([]/.test(span.text) && /[)\]]$/.test(span.text)) return 'aside'
  return null
}

/**
 * What a prepositional phrase `d` is inner structure of: a noun (後置修飾) or an adjective (it
 * complements the adjective). Null for a verb's prepositional phrase (a modifier of the verb, which
 * the clause shows) and for the second preposition of a complex preposition: a bare noun between two
 * prepositions ("in contrast to X", "with respect to X") is read with them as one preposition.
 */
function phraseHostOf(d: StanzaToken, ctx: Ctx): 'noun' | 'adjective' | null {
  const host = ctx.byId.get(d.head)
  if (!host) return null
  if (host.upos === 'ADJ') return 'adjective'
  if (!['NOUN', 'PROPN', 'PRON', 'NUM', 'SYM', 'X'].includes(host.upos ?? '')) return null
  const own = (ctx.byHead.get(host.id) ?? []).filter((c) => c.id !== d.id && c.upos !== 'PUNCT')
  const bareBetweenPrepositions = own.length > 0 && own.every((c) => normalizeDep(c.deprel) === 'case' && c.start < host.start)
  return bareBetweenPrepositions ? null : 'noun'
}

function innerNode(kind: InnerKind, d: StanzaToken, span: Span, ctx: Ctx): StructureTreeNode {
  if (kind === 'clause') return clauseNode(d, ctx, { span, antecedent: null })
  if (kind === 'aside') return constituentNode('supplement', d, span, ctx, { nested: true, noCoordination: true })
  const label = phraseHostOf(d, ctx) === 'adjective' ? '前置詞句（形容詞を補う）' : '後置修飾（前置詞句）'
  return constituentNode('postmodifier', d, span, ctx, { nested: true, roleLabel: label })
}

/**
 * Node of a nominal / adjectival / adverbial constituent headed by `head` whose own span is `span`
 * (computed by the caller with the constituent rules of the Basic Skeleton). Children:
 *  - coordination members (container with an empty presentation), the first member's dependents
 *    written after the last member being shared by all members ("correction or adjustment of a
 *    model"), a correlative pair as one connector ("not only ... but also");
 *  - Phase 5: the phrase's inner structure, taken from the end of the span while nothing inline
 *    follows: clauses that modify / complement the head (relative clauses, non-finite modifiers,
 *    "difficult to characterize ..."), prepositional phrases modifying it (each built the same way,
 *    so a clause deep inside "the number of observations that can be acquired" is reached), and a
 *    bracketed aside; the row then shows the head part ("the number"). A phrase whose inner rows hold
 *    no clause starts collapsed (one row, as it reads);
 *  - dependents of the head -- or, for an outermost constituent, of any word in it -- that the
 *    constituent rules keep OUT of the span (a comma-set-off relative clause, an appositive aside, a
 *    colon-introduced list, a set-off supplement).
 */
function constituentNode(role: StructureDisplayRole, head: StanzaToken, span: Span, ctx: Ctx, opts: ConstituentOptions = {}): StructureTreeNode {
  ctx.rendered.add(head.id)
  const inside = tokensIn(span, ctx)
  const insideIds = new Set(inside.map((t) => t.id))
  const children: StructureTreeNode[] = []
  const inner = new Set<StructureTreeNode>()
  let presentation: Span | undefined
  const extra: Partial<StructureTreeNode> = opts.roleLabel ? { roleLabel: opts.roleLabel } : {}

  const members = opts.noCoordination ? [head] : coordinationMembers(head, ctx, insideIds, false)
  if (members.length > 1) {
    // a preposition before the first member that governs the whole coordination ("on A and B")
    // stays on the container's row, outside the members
    const lead = inside.filter((t) => t.start < members[0]!.start && t.head === head.id && normalizeDep(t.deprel) === 'case').sort((a, b) => a.start - b.start)
    const shared = lead.length > 0 && lead[0]!.start === span.start ? spanFromTokens(ctx.text, lead) : null
    const excluded = new Set(shared ? lead.map((t) => t.id) : [])
    // dependents of the first member written after the last member modify the whole coordination
    const last = members[members.length - 1]!
    const sharedDeps = (ctx.byHead.get(members[0]!.id) ?? [])
      .filter((d) => insideIds.has(d.id) && d.start > last.start)
      .map((d) => ({ d, tokens: subtreeTokens(d, ctx).filter((t) => insideIds.has(t.id)) }))
      .map((x) => ({ ...x, span: trimmedSpan(x.tokens, ctx) }))
      .filter((x) => { const k = innerKindOf(x.d, x.span, ctx); return k === 'clause' || k === 'phrase' })
    for (const x of sharedDeps) for (const t of x.tokens) excluded.add(t.id)
    // a correlative pair ("not only A but also B") is one connector
    const corr = correlativeOf(members, ctx.tokens)
    for (const t of corr ? [...corr.lead, ...[...corr.connectors.values()].flat()] : []) { excluded.add(t.id); ctx.rendered.add(t.id) }
    // the shared dependents first: a member never takes them as its own set-off material
    for (const x of sharedDeps) {
      if (!x.span) continue
      const kind = innerKindOf(x.d, x.span, ctx)!
      children.push(innerNode(kind, x.d, x.span, ctx))
    }
    const segs = memberSegments(members, inside.filter((t) => !excluded.has(t.id)), ctx)
    segs.forEach((seg, i) => {
      const segSpan = trimmedSpan(seg.tokens, ctx)
      if (!segSpan) return
      let member = constituentNode('coordinationMember', seg.member, segSpan, ctx, { noCoordination: true, nested: opts.nested })
      const corrConnector = corr?.connectors.get(seg.member.id)
      if (corrConnector) member = { ...member, connector: toSpan(spanFromTokens(ctx.text, corrConnector)!) }
      else if (seg.connector) member = { ...member, connector: seg.connector }
      if (i === 0 && corr) member = { ...member, correlativeLead: toSpan(spanFromTokens(ctx.text, corr.lead)!) }
      children.push(member)
    })
    presentation = shared ?? { text: '', start: span.start, end: span.start }
  } else {
    // the phrase's inner structure, taken from the end of the span while nothing inline follows
    const deps = (ctx.byHead.get(head.id) ?? []).filter((d) => insideIds.has(d.id) && d.start > head.start).sort((a, b) => b.start - a.start)
    const taken: Array<{ d: StanzaToken; kind: InnerKind; span: Span; tokens: StanzaToken[] }> = []
    const takenIds = new Set<number>()
    for (const d of deps) {
      if (normalizeDep(d.deprel) === 'punct') continue
      const sub = subtreeTokens(d, ctx).filter((t) => insideIds.has(t.id))
      const subIds = new Set(sub.map((t) => t.id))
      const later = inside.filter((t) => t.start > d.start && isContent(t) && !subIds.has(t.id) && !takenIds.has(t.id))
      if (later.length > 0) break
      const s = trimmedSpan(sub, ctx)
      const kind = innerKindOf(d, s, ctx)
      if (!kind || !s) break
      // a phrase that carries other rows (a subject with its predicates) keeps its prepositional
      // phrases inline unless a clause inside them has to be shown
      if (kind === 'phrase' && opts.collapsible === false && !containsClauseToken(sub, ctx)) break
      taken.push({ d, kind, span: s, tokens: sub })
      for (const t of sub) takenIds.add(t.id)
    }
    // a bracketed aside alone is read with its head ("spectral angle matching (SAM)")
    if (taken.some((x) => x.kind !== 'aside')) {
      const cut = Math.min(...taken.map((x) => x.span.start))
      const headPart = trimmedSpan(inside.filter((t) => t.end <= cut), ctx)
      if (headPart) {
        presentation = headPart
        // the antecedent of a relative clause is the noun phrase, without the preposition of a
        // prepositional phrase ("of cloud-free observations" -> "cloud-free observations")
        const antecedent = trimmedSpan(inside.filter((t) => t.end <= cut && !(t.head === head.id && normalizeDep(t.deprel) === 'case' && t.start < head.start)), ctx) ?? headPart
        for (const x of taken) {
          const child = innerNode(x.kind, x.d, x.span, ctx)
          inner.add(child)
          children.push(child.role === 'relativeClause' ? { ...child, antecedentSpan: antecedent } : child)
        }
      }
    }
  }

  // dependents kept out of the span by the constituent rules: of the head, or -- for an outermost
  // constituent -- of any word in it ("2 methods for correction ...: A and B", the list
  // attached by the parse to a noun inside the phrase is written after the whole phrase)
  const owners = opts.noSetOff ? [] : opts.nested ? [] : [head, ...inside.filter((t) => t.id !== head.id)]
  for (const owner of owners) {
    for (const d of ctx.byHead.get(owner.id) ?? []) {
      if (insideIds.has(d.id) || ctx.rendered.has(d.id) || d.upos === 'PUNCT') continue
      const dep = normalizeDep(d.deprel)
      if (!['acl', 'advcl', 'appos', 'nmod', 'parataxis'].includes(dep) && d.deprel !== 'acl:relcl') continue
      const setOff = setOffDependentNode(d, ctx, presentation ?? span)
      if (setOff) children.push(setOff)
    }
  }

  // a coordination inside a phrase ("of SAM and TSAM") is inner structure of that phrase too
  const innerCoordination = opts.nested === true && members.length > 1
  const flagged = inner.size > 0 || innerCoordination
  const collapsed = flagged && children.every((c) => inner.has(c) || innerCoordination || c.role === 'supplement') && !children.some(containsClauseNode)
  return node(role, span, children, { ...extra, ...(presentation ? { presentationSpan: presentation } : {}), ...(flagged ? { collapsedByDefault: collapsed } : {}) })
}

/** A dependent written apart from its head (after a comma / colon / dash): a relative clause, a
 * non-finite modifier, an appositive, a list, or a supplement. */
function setOffDependentNode(d: StanzaToken, ctx: Ctx, antecedent: Span): StructureTreeNode | null {
  const dep = normalizeDep(d.deprel)
  const sub = withoutParentheticalCitations(subtreeTokens(d, ctx).filter((t) => !ctx.rendered.has(t.id) || t.id === d.id), ctx)
  const span = trimmedSpan(sub, ctx)
  if (!span || isParentheticalCitation(span)) return null
  if ((dep === 'acl' || dep === 'advcl' || d.deprel === 'acl:relcl' || dep === 'parataxis') && isPredicateLikeToken(d, ctx.byHead)) {
    return clauseNode(d, ctx, { span, antecedent: d.deprel === 'acl:relcl' ? antecedent : null })
  }
  if (dep === 'appos' || dep === 'parataxis') return appositionNode(d, span, ctx)
  ctx.rendered.add(d.id)
  return constituentNode('supplement', d, span, ctx)
}

/** An appositive / paratactic dependent: a colon-introduced list becomes an enumeration (members =
 * the dependent and its conjuncts, a clause member shown as a clause), anything else an aside. */
function appositionNode(d: StanzaToken, span: Span, ctx: Ctx): StructureTreeNode {
  ctx.rendered.add(d.id)
  const subIds = new Set(subtreeTokens(d, ctx).map((t) => t.id))
  const members = coordinationMembers(d, ctx, subIds, true)
  if (members.length > 1) {
    const segs = memberSegments(members, tokensIn(span, ctx), ctx)
    // every item is its own node: an item never shows the items after it as its own conjuncts
    for (const m of members) ctx.rendered.add(m.id)
    const items: StructureTreeNode[] = []
    for (const seg of segs) {
      const segSpan = trimmedSpan(seg.tokens, ctx)
      if (!segSpan) continue
      const item = isPredicateLikeToken(seg.member, ctx.byHead)
        ? clauseNode(seg.member, ctx, { span: segSpan, antecedent: null, role: 'enumerationMember', fn: 'listItem', chainOverride: [seg.member.id] })
        : constituentNode('enumerationMember', seg.member, segSpan, ctx, { noCoordination: true })
      items.push(seg.connector ? { ...item, connector: seg.connector } : item)
    }
    return node('enumeration', span, items)
  }
  if (isPredicateLikeToken(d, ctx.byHead)) return clauseNode(d, ctx, { span, antecedent: null })
  return constituentNode('supplement', d, span, ctx, { noCoordination: true })
}

// ---------------------------------------------------------------------------- clauses

interface ClauseOptions {
  span?: Span
  antecedent: Span | null
  /** Role of the clause node (default from its function). */
  role?: StructureDisplayRole
  fn?: ClauseFunction
  /** Predicate heads of the clause (default: the clause frame / coordinated chain of the head). */
  chainOverride?: number[]
}

function chainOf(head: StanzaToken, ctx: Ctx): number[] {
  return ctx.frames.get(head.id)?.predicateHeadIds ?? coordinatedPredicateChain(ctx.text, head, ctx.byHead)
}

function frameOf(head: StanzaToken, chain: number[], ctx: Ctx): ClauseFrame {
  return ctx.frames.get(head.id) ?? {
    clauseId: head.id,
    relation: 'other',
    headTokenId: head.id,
    parentClauseId: null,
    marker: (ctx.byHead.get(head.id) ?? []).find((c) => normalizeDep(c.deprel) === 'mark') ?? null,
    predicateHeadIds: chain,
  }
}

const ROLE_OF_FUNCTION: Partial<Record<ClauseFunction, StructureDisplayRole>> = {
  relative: 'relativeClause',
  nounModifier: 'postmodifier',
}

/** A clause-level node: its row is the clause's marker and label, its children the clause content. */
function clauseNode(head: StanzaToken, ctx: Ctx, opts: ClauseOptions): StructureTreeNode {
  const fn = opts.fn ?? clauseFunctionOf(head)
  const marker = markerOf(head, ctx)
  const body = clauseBody(head, ctx, opts.chainOverride ?? chainOf(head, ctx), false)
  const content = [...body.before, ...body.main, ...body.after]
  const ext = extent(content)
  const start = Math.min(marker?.start ?? Infinity, ext?.start ?? head.start)
  const end = Math.max(marker?.end ?? -Infinity, ext?.end ?? head.end)
  const span = opts.span ?? toSpan({ text: ctx.text.slice(start, end), start, end })
  const role = opts.role ?? ROLE_OF_FUNCTION[fn] ?? 'clause'
  // a coordinated clause carries its own conjunction ("... and that its advantage grows")
  const cc = normalizeDep(head.deprel) === 'conj' ? ccOf(head, ctx) : null
  if (cc) ctx.rendered.add(cc.id)
  return node(role, span, content, {
    ...(cc ? { connector: toSpan(spanFromTokens(ctx.text, [cc])!) } : {}),
    clauseType: fn,
    clauseLabel: clauseLabelOf(head, ctx.tokens, fn, marker !== null),
    ...(marker ? { marker } : {}),
    ...(opts.antecedent ? { antecedentSpan: opts.antecedent } : {}),
  })
}

interface ClauseBody {
  /** Opening material of the clause (modifiers / clauses before its subject). */
  before: StructureTreeNode[]
  /** The subject with its predicates, or the predicates of a subjectless clause. */
  main: StructureTreeNode[]
  /** Clause-level siblings after the clause (paratactic / coordinated clauses of the top clause). */
  after: StructureTreeNode[]
}

function verbFormFeat(t: StanzaToken): string | undefined {
  return /(?:^|\|)VerbForm=([^|]+)/.exec(t.feats ?? '')?.[1]
}

/** The first predicate's auxiliaries, when a later coordinated predicate without its own auxiliary
 * has the same verb form (both participles / both infinitives) and so shares them. */
function sharedAuxiliary(later: StanzaToken, first: StanzaToken, ctx: Ctx): Span | undefined {
  const aux = (t: StanzaToken) => (ctx.byHead.get(t.id) ?? []).filter((c) => normalizeDep(c.deprel) === 'aux')
  const firstAux = aux(first)
  if (firstAux.length === 0 || aux(later).length > 0) return undefined
  const a = verbFormFeat(first)
  const b = verbFormFeat(later)
  if (!a || !b || a !== b) return undefined
  return spanFromTokens(ctx.text, firstAux) ?? undefined
}

/**
 * The content of one clause headed by `head` with predicate heads `chain` (source order): its
 * subject node (with every predicate as a child), the predicates' arguments and modifiers, the
 * clauses that depend on them. `isTop` = the unit's top clause, whose paratactic / coordinated
 * sibling clauses are returned in `after` (shown at the top level, as in the sentence).
 */
function clauseBody(head: StanzaToken, ctx: Ctx, chain: number[], isTop: boolean): ClauseBody {
  const frame = frameOf(head, chain, ctx)
  const boundary = clauseBoundaryIds(chain, ctx.byHead)
  for (const id of chain) ctx.rendered.add(id)
  const subjToken = (ctx.byHead.get(head.id) ?? []).find((c) => ['nsubj', 'csubj'].includes(normalizeDep(c.deprel))) ?? null
  let subjectNode: StructureTreeNode | null = null
  if (subjToken) {
    if (normalizeDep(subjToken.deprel) === 'csubj' && isPredicateLikeToken(subjToken, ctx.byHead)) {
      const span = trimmedSpan(subtreeTokens(subjToken, ctx), ctx)
      if (span) subjectNode = clauseNode(subjToken, ctx, { span, antecedent: null, role: 'subject', fn: 'subject' })
    } else {
      const grounded = groundConstituentSpan(subjToken, ctx.byHead, ctx.tokens, boundary, ctx.text)
      if (grounded) subjectNode = constituentNode('subject', subjToken, grounded.span, ctx, { collapsible: false })
    }
  }
  const subjectStart = subjectNode?.start ?? head.start

  const before: StructureTreeNode[] = []
  const after: StructureTreeNode[] = []
  const predicateNodes: StructureTreeNode[] = []
  const first = ctx.byId.get(chain[0]!)!
  let previousEnd = subjectNode?.end ?? first.start
  const branches: StructureTreeNode[] = []
  // a correlative pair over the predicates ("not only improves ... but also reduces") is one
  // connector, not two adverbs of the first predicate
  const corr = chain.length > 1 ? correlativeOf(chain.map((id) => ctx.byId.get(id)!), ctx.tokens) : null
  for (const t of corr ? [...corr.lead, ...[...corr.connectors.values()].flat()] : []) ctx.rendered.add(t.id)

  // dependents written after coordinated predicates and read with several of them (a shared object /
  // complement, a modifier of all or of the nearest, an aside of the whole): shown once, beside the
  // predicates, after them -- never under the first predicate alone
  const sharedDeps = sharedDependentsOfChain(chain, ctx.tokens, ctx.byHead)
  const liftedIds = new Set(sharedDeps.filter((s) => s.token.id !== s.owner.id).map((s) => s.token.id))
  const sharedComplementOwners = new Set(sharedDeps.filter((s) => s.token.id === s.owner.id).map((s) => s.owner.id))
  const convertedOf: ConvertedPredicates = new Map()
  /** Where each predicate's node was placed: -1 = beside the subject's predicates, else a branch. */
  const placement = new Map<number, number>()

  chain.forEach((id, idx) => {
    const p = ctx.byId.get(id)!
    const pf = buildPredicateFrame(p, frame, ctx.byHead, idx === 0)
    const converted = convertPredicateFrame(pf, ctx.text, ctx.tokens, ctx.byHead, boundary)
    convertedOf.set(p.id, { pf, converted })
    const verb = converted.verb!
    const slots: StructureTreeNode[] = []
    const consumed: Span[] = []
    if (pf.iobjToken && converted.indirectObject) {
      if (!liftedIds.has(pf.iobjToken.id)) slots.push(constituentNode('indirectObject', pf.iobjToken, converted.indirectObject, ctx))
      consumed.push(converted.indirectObject)
    }
    if (pf.objToken && converted.object) {
      // the formal object "it" of "make it difficult to X" (the to-infinitive is the real object)
      if (!liftedIds.has(pf.objToken.id)) slots.push(constituentNode('object', pf.objToken, converted.object, ctx, isFormalObject(pf.objToken, ctx.tokens) ? { roleLabel: '目的語（形式目的語）' } : {}))
      consumed.push(converted.object)
    }
    if (pf.ccompToken && converted.object && !pf.objToken) {
      if (!liftedIds.has(pf.ccompToken.id)) slots.push(clauseNode(pf.ccompToken, ctx, { span: converted.object, antecedent: null, role: 'object', fn: 'object' }))
      consumed.push(converted.object)
    }
    if (converted.complement) {
      if (pf.cop.length > 0) {
        // copular predicate: the lexical head itself is the complement
        if (!sharedComplementOwners.has(p.id)) slots.push(complementOfCopula(p, converted.complement, ctx))
      } else {
        const compHead = (pf.objToken && findPostnominalComplementToken(pf.objToken, ctx.byHead)) ?? pf.xcompToken ?? p
        if (!liftedIds.has(compHead.id)) slots.push(constituentNode('complement', compHead, converted.complement, ctx))
      }
      consumed.push(converted.complement)
    }
    const expl = (ctx.byHead.get(p.id) ?? []).find((c) => normalizeDep(c.deprel) === 'expl' && c.id !== pf.objToken?.id)
    if (expl) { ctx.rendered.add(expl.id); slots.push(node('expletive', toSpan(spanFromTokens(ctx.text, [expl])!))) }

    const deps = dependentsOf(p, ctx, consumed, verb, boundary, liftedIds)
    const own: StructureTreeNode[] = []
    for (const d of deps) {
      // material before the clause's subject opens the clause (前置き / preposed subordinate clause)
      if (idx === 0 && d.end <= subjectStart && subjectNode) { before.push(d.role === 'modifier' ? { ...d, role: 'openingModifier' } : d); continue }
      if (isTop && d.clauseType && ['parataxis', 'coordinate'].includes(d.clauseType) && d.start > verb.end) { after.push(d); continue }
      own.push(d)
    }
    const cc = idx > 0 ? ccOf(p, ctx) : null
    const corrConnector = corr?.connectors.get(p.id)
    const connector = idx > 0 ? (corrConnector ? toSpan(spanFromTokens(ctx.text, corrConnector)!) : cc ? toSpan(spanFromTokens(ctx.text, [cc])!) : undefined) : undefined
    if (cc) ctx.rendered.add(cc.id)
    let predNode = node(idx === 0 ? 'predicate' : 'coordinatedPredicate', toSpan(verb), [...slots, ...own], idx === 0 && corr ? { correlativeLead: toSpan(spanFromTokens(ctx.text, corr.lead)!) } : {})
    if (idx > 0) {
      const shared = sharedAuxiliary(p, first, ctx)
      if (shared) predNode = { ...predNode, sharedAuxiliarySpan: shared }
    }
    // a coordinated predicate with its own subject opens a coordinated clause
    const ownSubj = idx > 0 ? (ctx.byHead.get(p.id) ?? []).find((c) => ['nsubj', 'csubj'].includes(normalizeDep(c.deprel))) : undefined
    // the verbs coordinated with a copula ("is and remains stable") are predicates of their own
    const copulaNodes = sharedComplementOwners.has(p.id)
      ? sharedDeps.find((s) => s.owner.id === p.id && s.token.id === p.id)!.sharers.slice(1).map((c) => {
          ctx.rendered.add(c.id)
          const ccTok = ccOf(c, ctx)
          if (ccTok) ctx.rendered.add(ccTok.id)
          return node('coordinatedPredicate', toSpan(spanFromTokens(ctx.text, [c])!), [], ccTok ? { connector: toSpan(spanFromTokens(ctx.text, [ccTok])!) } : {})
        })
      : []
    if (ownSubj && ownSubj.id !== subjToken?.id) {
      const grounded = groundConstituentSpan(ownSubj, ctx.byHead, ctx.tokens, boundary, ctx.text)
      if (grounded) {
        const branch = constituentNode('subject', ownSubj, grounded.span, ctx, { collapsible: false })
        branches.push({ ...branch, children: sortNodes([...branch.children, predNode, ...copulaNodes]), ...(connector ? { connector } : {}) })
        placement.set(p.id, branches.length - 1)
        previousEnd = verb.end
        return
      }
    }
    if (branches.length > 0) {
      const last = branches[branches.length - 1]!
      branches[branches.length - 1] = { ...last, children: sortNodes([...last.children, connector ? { ...predNode, connector } : predNode, ...copulaNodes]) }
      placement.set(p.id, branches.length - 1)
    } else {
      predicateNodes.push(connector ? { ...predNode, connector } : predNode, ...copulaNodes)
      placement.set(p.id, -1)
    }
    previousEnd = verb.end
  })
  void previousEnd

  // the shared / possibly shared dependents, beside the predicates they are read with
  for (const sd of sharedDeps) {
    const n = sharedDependentNode(sd, convertedOf, ctx, boundary)
    if (!n) continue
    const at = placement.get(sd.owner.id) ?? -1
    if (at < 0) predicateNodes.push(n)
    else branches[at] = { ...branches[at]!, children: sortNodes([...branches[at]!.children, n]) }
  }

  // the predicates are shown under their subject; a coordinated clause with its own subject is a
  // sibling branch (grouped with the first by its connector). A clausal subject (csubj) is a clause
  // node of its own, so the predicates stand beside it rather than inside it.
  let main: StructureTreeNode[]
  if (subjectNode && !subjectNode.clauseType) {
    main = sortNodes([{ ...subjectNode, children: sortNodes([...subjectNode.children, ...predicateNodes]) }, ...branches])
  } else main = sortNodes([...(subjectNode ? [subjectNode] : []), ...predicateNodes, ...branches])

  // conjoined clauses the predicate chain does not include (after a semicolon, or coordinated with a
  // nominal by the parse) are clauses of their own, coordinated with this one
  for (const id of chain) {
    for (const c of ctx.byHead.get(id) ?? []) {
      if (normalizeDep(c.deprel) !== 'conj' || chain.includes(c.id) || ctx.rendered.has(c.id) || !isPredicateLikeToken(c, ctx.byHead)) continue
      // its conjunction becomes its connector (clauseNode)
      const clause = clauseNode(c, ctx, { antecedent: null, fn: 'coordinate' })
      if (isTop) after.push(clause)
      else main.push(clause)
    }
  }
  return { before: sortNodes(before), main: sortNodes(main), after: sortNodes(after) }
}

type ConvertedPredicates = Map<number, { pf: ReturnType<typeof buildPredicateFrame>; converted: ReturnType<typeof convertPredicateFrame> }>

/**
 * The node of a dependent read with several coordinated predicates (sharedDependents.ts), shown beside
 * them: a shared argument as 共通目的語 / 共通補語 (the verbs it belongs to in its label), a modifier with
 * the verbs it may modify (all of them, or only the nearest one), an aside of the whole coordination
 * without a sharing claim.
 */
function sharedDependentNode(sd: SharedDependent, convertedOf: ConvertedPredicates, ctx: Ctx, boundary: ReadonlySet<number>): StructureTreeNode | null {
  const owner = convertedOf.get(sd.owner.id)
  if (!owner) return null
  const verbOf = (id: number) => convertedOf.get(id)?.converted.verb ?? spanFromTokens(ctx.text, [ctx.byId.get(id)!])!
  const sharedBy = sd.sharerHeadIds.map((id) => toSpan(verbOf(id)))
  const names = sharedBy.map((s) => s.text).join('・')
  const { pf, converted } = owner
  const shared = (n: StructureTreeNode, scope: 'all' | 'possible', roleLabel?: string): StructureTreeNode => ({ ...n, ...(roleLabel ? { roleLabel } : {}), sharedBy, sharedScope: scope })
  if (sd.kind === 'argument') {
    if (sd.slot === 'object' && converted.object) {
      if (pf.objToken?.id === sd.token.id) return shared(constituentNode('object', sd.token, converted.object, ctx), 'all', `共通目的語（${names}）`)
      if (pf.ccompToken?.id === sd.token.id) {
        const clause = clauseNode(sd.token, ctx, { span: converted.object, antecedent: null, role: 'object', fn: 'object' })
        return shared(clause, 'all', `${clause.clauseLabel ?? '名詞節（目的語）'}・${names} に共通`)
      }
    }
    if (sd.slot === 'indirectObject' && converted.indirectObject && pf.iobjToken?.id === sd.token.id) {
      return shared(constituentNode('indirectObject', sd.token, converted.indirectObject, ctx), 'all', `共通間接目的語（${names}）`)
    }
    if (sd.slot === 'complement' && converted.complement) {
      const n = sd.token.id === sd.owner.id
        ? complementOfCopula(sd.owner, converted.complement, ctx)
        : constituentNode('complement', sd.token, converted.complement, ctx)
      return shared(n, 'all', `共通補語（${names}）`)
    }
    return null
  }
  const n = dependentNode(sd.token, sd.owner, ctx, [], converted.verb!, boundary)
  if (!n) return null
  if (sd.kind === 'aside') return n
  // a modifier written after the predicates: of all of them, or of the nearest one only
  const nearest = sharedBy[sharedBy.length - 1]!.text
  return shared(n, 'possible', n.clauseType ? undefined : `修飾（${names} 全体、または ${nearest} に係る）`)
}

/** A copular predicate's complement: the lexical head with its own dependents, minus the subject,
 * the copula and anything shown elsewhere. */
function complementOfCopula(p: StanzaToken, span: Span, ctx: Ctx): StructureTreeNode {
  // the head's dependents outside the complement span belong to the predicate (dependentsOf)
  return constituentNode('complement', p, span, ctx, { noSetOff: true })
}

/**
 * Every dependent of predicate head `p` that is not part of the verb group or an argument slot, as
 * nodes: modifiers (前置詞句・副詞, the modifier's own clauses inside), clauses (subordinate, complement,
 * non-finite, paratactic), labels, asides. A dependent wholly inside an argument span is shown there.
 */
function dependentsOf(p: StanzaToken, ctx: Ctx, consumed: Span[], verb: Span, boundary: ReadonlySet<number>, skip: ReadonlySet<number> = new Set()): StructureTreeNode[] {
  const out: StructureTreeNode[] = []
  for (const d of ctx.byHead.get(p.id) ?? []) {
    if (skip.has(d.id)) continue
    const n = dependentNode(d, p, ctx, consumed, verb, boundary)
    if (n) out.push(n)
  }
  return out
}

/** True when `text` is one bracketed group: "(Step 1)", not "(a) and (b)". */
function wrappedInBrackets(text: string): boolean {
  const pairs: Record<string, string> = { '(': ')', '[': ']' }
  const close = pairs[text[0] ?? '']
  if (!close || !text.endsWith(close)) return false
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === text[0]) depth++
    else if (text[i] === close) depth--
    if (depth === 0 && i < text.length - 1) return false
  }
  return true
}

/** The node of one dependent `d` of predicate head `p` (see dependentsOf); null when it is part of the
 * verb group, an argument slot, a citation, or already shown. */
function dependentNode(d: StanzaToken, p: StanzaToken, ctx: Ctx, consumed: Span[], verb: Span, boundary: ReadonlySet<number>): StructureTreeNode | null {
  if (ctx.rendered.has(d.id) || boundary.has(d.id)) return null
  const dep = normalizeDep(d.deprel)
  if (PREDICATE_INTERNAL.has(dep)) return null
  if (d.start >= verb.start && d.end <= verb.end) return null // inside the verb group ("were initially selected")
  const sub = subtreeTokens(d, ctx)
  const span = trimmedSpan(withoutParentheticalCitations(sub.filter((t) => !ctx.rendered.has(t.id) || t.id === d.id), ctx), ctx)
  if (!span) return null
  if (consumed.some((c) => span.start >= c.start && span.end <= c.end)) return null
  if (dep === 'conj') return null // coordinated clauses: handled by the clause body
  if (isParentheticalCitation(span)) { for (const t of sub) ctx.rendered.add(t.id); return null }
  if (CLAUSAL.has(dep) && isPredicateLikeToken(d, ctx.byHead)) return clauseNode(d, ctx, { span, antecedent: null })
  if (LABEL_DEPS.has(dep) && d.start < p.start) {
    ctx.rendered.add(d.id)
    for (const t of sub) ctx.rendered.add(t.id)
    return node('label', span)
  }
  if (dep === 'appos' || dep === 'parataxis') return appositionNode(d, span, ctx)
  // a bracketed dependent the parse relates to the predicate without naming the relation ("... (Step 1)")
  // is an aside, shown with its brackets
  if (dep === 'dep' && wrappedInBrackets(span.text)) return constituentNode('supplement', d, span, ctx, { noCoordination: true })
  const grounded = groundConstituentSpan(d, ctx.byHead, ctx.tokens, new Set(), ctx.text)
  const own = grounded && grounded.span.start <= d.start && d.end <= grounded.span.end ? grounded.span : span
  return constituentNode('modifier', d, own, ctx)
}

// ---------------------------------------------------------------------------- coverage

/** Content tokens shown by the tree (row text, connector, marker). */
function shownTokenIds(nodes: readonly StructureTreeNode[], ctx: Ctx): Set<number> {
  const shown = new Set<number>()
  const mark = (s: { start: number; end: number } | undefined) => {
    if (!s || s.end <= s.start) return
    for (const t of ctx.tokens) if (t.start >= s.start && t.end <= s.end) shown.add(t.id)
  }
  const visit = (n: StructureTreeNode) => {
    if (n.clauseType && n.children.length > 0) mark(n.marker)
    else mark(n.presentationSpan ?? n)
    mark(n.connector)
    mark(n.correlativeLead)
    n.children.forEach(visit)
  }
  nodes.forEach(visit)
  return shown
}

/** Deepest node whose row shows position `pos`. */
function nodeShowing(nodes: StructureTreeNode[], pos: number): StructureTreeNode | null {
  for (const n of nodes) {
    const deeper = nodeShowing(n.children, pos)
    if (deeper) return deeper
    const s = n.clauseType && n.children.length > 0 ? null : (n.presentationSpan ?? n)
    if (s && s.start <= pos && pos < s.end) return n
    if (n.marker && n.marker.start <= pos && pos < n.marker.end) return n
    if (n.correlativeLead && n.correlativeLead.start <= pos && pos < n.correlativeLead.end) return n
  }
  return null
}

const COVERAGE_ROLE: Record<string, StructureDisplayRole> = { cc: 'other', mark: 'other', amod: 'postmodifier', appos: 'supplement', parataxis: 'supplement', nmod: 'modifier', obl: 'modifier', advmod: 'modifier', conj: 'coordinationMember' }

/** Attaches every content subtree no node shows, under the node that shows its head (or at the top
 * level). Citation-only material is the one deliberate omission. */
function completeCoverage(nodes: StructureTreeNode[], ctx: Ctx, unitTokens: readonly StanzaToken[]): StructureTreeNode[] {
  let result = nodes
  for (let round = 0; round < 4; round++) {
    const shown = shownTokenIds(result, ctx)
    const missing = unitTokens.filter((t) => isContent(t) && !shown.has(t.id) && !inCitation(t, ctx))
    if (missing.length === 0) break
    const missingIds = new Set(missing.map((t) => t.id))
    const roots = missing.filter((t) => !missingIds.has(t.head))
    let changed = false
    for (const r of roots) {
      const sub = subtreeTokens(r, ctx).filter((t) => missingIds.has(t.id))
      const span = trimmedSpan(sub, ctx)
      if (!span) continue
      for (const t of sub) missingIds.delete(t.id)
      if (isParentheticalCitation(span)) continue
      const dep = normalizeDep(r.deprel)
      const n = isPredicateLikeToken(r, ctx.byHead) && !ctx.rendered.has(r.id)
        ? clauseNode(r, ctx, { span, antecedent: null })
        : node(COVERAGE_ROLE[dep] ?? 'other', span)
      for (const t of sub) ctx.rendered.add(t.id)
      const headToken = ctx.byId.get(r.head)
      const host = headToken ? nodeShowing(result, headToken.start) : null
      if (host) result = attach(result, host, n)
      else result = sortNodes([...result, n])
      changed = true
    }
    if (!changed) break
  }
  return result
}

function attach(nodes: StructureTreeNode[], host: StructureTreeNode, child: StructureTreeNode): StructureTreeNode[] {
  return nodes.map((n) => (n === host ? { ...n, children: sortNodes([...n.children, child]) } : { ...n, children: attach(n.children, host, child) }))
}

// ---------------------------------------------------------------------------- entry

/**
 * Structure Tree of one clause-like unit (its tokens re-rooted as one tree). Empty when the unit's
 * root is not predicate-like (phrase units have their own Tree, phraseStructureTree.ts).
 */
export function buildClauseTree(text: string, unitTokens: readonly StanzaToken[]): StructureTreeNode[] {
  const tokens = [...unitTokens]
  const byHead = childrenByHead(tokens)
  const root = tokens.find((t) => t.head === 0 || !tokens.some((o) => o.id === t.head))
  if (!root || !isPredicateLikeToken(root, byHead)) return []
  const frames = new Map(buildClauseFrames(text, tokens, byHead).map((f) => [f.headTokenId, f]))
  const ctx: Ctx = { text, tokens, byId: new Map(tokens.map((t) => [t.id, t])), byHead, frames, rendered: new Set(), citations: parentheticalCitationRanges(text) }

  // "The goal is to estimate X": the parse makes the infinitive the root with a finite copula; the
  // infinitival "to" then introduces the complement, not the sentence (a finite clause has no "to")
  const rootChildren = byHead.get(root.id) ?? []
  const infinitivalComplement = rootChildren.some((c) => normalizeDep(c.deprel) === 'mark' && c.upos === 'PART')
    && rootChildren.some((c) => normalizeDep(c.deprel) === 'cop' && /(?:^|\|)VerbForm=Fin(?:\||$)/.test(c.feats ?? ''))
  const marker = infinitivalComplement ? null : markerOf(root, ctx)
  const body = clauseBody(root, ctx, chainOf(root, ctx), true)
  let nodes: StructureTreeNode[]
  if (marker) {
    // a subordinate clause without a main clause ("If the threshold is set too low")
    nodes = [clauseNodeFromBody(root, body, marker, ctx)]
  } else {
    const clauseSiblings = [...body.before, ...body.after].some((n) => n.clauseType !== undefined)
    if (clauseSiblings) {
      // the sentence has clauses beside the main clause: the main clause is labelled as such
      const openers = body.before.filter((n) => n.clauseType === undefined)
      const subordinate = body.before.filter((n) => n.clauseType !== undefined)
      const content = [...openers, ...body.main]
      const { start, end } = extent(content) ?? { start: root.start, end: root.end }
      const mainNode = node('clause', { text: text.slice(start, end), start, end }, content, { clauseType: 'main', clauseLabel: '主節' })
      nodes = sortNodes([...subordinate, mainNode, ...body.after])
    } else nodes = sortNodes([...body.before, ...body.main, ...body.after])
  }
  return completeCoverage(nodes, ctx, tokens)
}

function clauseNodeFromBody(root: StanzaToken, body: ClauseBody, marker: Span, ctx: Ctx): StructureTreeNode {
  const content = [...body.before, ...body.main, ...body.after]
  const ext = extent(content)
  const start = Math.min(marker.start, ext?.start ?? root.start)
  const end = Math.max(marker.end, ext?.end ?? root.end)
  const fn: ClauseFunction = root.deprel === 'root' ? 'adverbial' : clauseFunctionOf(root)
  return node('clause', { text: ctx.text.slice(start, end), start, end }, content, {
    clauseType: fn,
    clauseLabel: clauseLabelOf(root, ctx.tokens, fn, true),
    marker,
  })
}
