/**
 * Phase 2B — builds the Canonical Syntax Representation from the Stanza dependency parse.
 *
 * Pure and deterministic. The existing, already-validated converters are REUSED, not rewritten:
 *  - buildSentenceCoreSetFromStanzaTokens (main clause S/V/IO/O/C, coordination, citation-safe
 *    grounding) supplies each unit's top clause;
 *  - buildClauseFrames / buildPredicateFrame / convertPredicateFrame / groundConstituentSpan
 *    supply every other clause (subordinate, relative, complement, non-finite).
 * What is new here is only what the complete-sentence design could not express: the input kind
 * (inputKind.ts), implied/uncertain subjects, five-pattern applicability, phrase units with a
 * head and its direct dependents, sentence units, and uncertainty/reliability.
 *
 * No rule here inspects a specific word: every decision uses UD part-of-speech, morphological
 * features, dependency labels, token order, punctuation and letter case.
 */
import type { Span } from '../../schemas/grammarAnalysis.schema.ts'
import { derivePattern } from '../derivePattern.ts'
import {
  buildClauseFrames,
  buildPredicateFrame,
  buildSentenceCoreSetFromStanzaTokens,
  childrenByHead,
  clauseBoundaryIds,
  convertPredicateFrame,
  groundConstituentSpan,
  normalizeDep,
  verbSpanFor,
  type ClauseFrame,
  type StanzaToken,
} from '../stanzaSyntaxAuthority.ts'
import type { Projection } from '../textProjection.ts'
import {
  CSR_SCHEMA_VERSION,
  type Argument,
  type CanonicalSyntax,
  type ClauseNode,
  type ClauseRelation,
  type Element,
  type FivePattern,
  type InputKind,
  type InputTrait,
  type PhraseDependent,
  type PhraseNode,
  type PhraseRelation,
  type PredicateNode,
  type SharedArgument,
  type SyntaxToken,
  type SyntaxUnit,
  type TokenOrigin,
  type Uncertainty,
} from './canonicalSyntax.ts'
import { classifyUnit, detectPartialSelection, finitenessOf, inconsistentSubjectAttachments, moodOf, type UnitClassification } from './inputKind.ts'
import { coordinatedCopulas, sharedDependentsOfChain } from './sharedDependents.ts'

export interface BuildCanonicalSyntaxOptions {
  projection?: Projection | null
  authorityVersion?: string
}

// ---------------------------------------------------------------------------- tokens / elements

function tokenOrigin(token: StanzaToken, projection: Projection | null | undefined): TokenOrigin {
  if (!projection) return 'source'
  let anySource = false
  for (let i = token.start; i < token.end; i++) {
    const s = projection.sourceIndexOf[i]
    if (s !== null && s !== undefined) { anySource = true; break }
  }
  if (anySource) return 'source'
  const range = (projection.syntheticRunSourceRanges ?? []).find((r) => token.start >= r.analysisStart && token.end <= r.analysisEnd)
  if (range?.kind === 'equation-surrogate' || range?.kind === 'equation-placeholder') return 'equation-surrogate'
  if (range) return 'math-run'
  return 'synthetic'
}

/** Element over the tokens inside `span`. `headId` pins the head (e.g. the predicate head of a
 * verb group); otherwise the head is the first token whose own head lies outside the span. */
export function elementFromSpan(span: Span, tokens: readonly StanzaToken[], presentationText: string | null = null, headId?: number): Element | null {
  const inside = tokens.filter((t) => t.start >= span.start && t.end <= span.end)
  if (inside.length === 0) return null
  const ids = new Set(inside.map((t) => t.id))
  const head = headId !== undefined && ids.has(headId) ? headId : (inside.find((t) => !ids.has(t.head))?.id ?? inside[0]!.id)
  return { tokenIds: inside.map((t) => t.id), headTokenId: head, start: span.start, end: span.end, text: span.text, presentationText }
}

function elementFromTokens(text: string, tokens: readonly StanzaToken[], headId: number): Element | null {
  const content = trimPunctuation([...tokens].sort((a, b) => a.start - b.start))
  if (content.length === 0) return null
  const start = content[0]!.start
  const end = content.at(-1)!.end
  return { tokenIds: content.map((t) => t.id), headTokenId: headId, start, end, text: text.slice(start, end), presentationText: null }
}

function trimPunctuation(sorted: StanzaToken[]): StanzaToken[] {
  let a = 0
  let b = sorted.length
  while (a < b && sorted[a]!.upos === 'PUNCT') a++
  while (b > a && sorted[b - 1]!.upos === 'PUNCT') b--
  return sorted.slice(a, b)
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
    for (const c of byHead.get(t.id) ?? []) stack.push(c)
  }
  return out
}

/** True when the tokens form one gap-free run of the unit (punctuation gaps tolerated). */
function isContiguous(selected: readonly StanzaToken[], unitTokens: readonly StanzaToken[]): boolean {
  const ids = new Set(selected.map((t) => t.id))
  const sorted = [...selected].sort((a, b) => a.start - b.start)
  if (sorted.length === 0) return false
  const lo = sorted[0]!.start
  const hi = sorted.at(-1)!.end
  return unitTokens.every((t) => t.end <= lo || t.start >= hi || ids.has(t.id) || t.upos === 'PUNCT')
}

// ---------------------------------------------------------------------------- sentence units

const UNIT_LINK_DEPRELS = new Set(['parataxis', 'punct'])

/**
 * The Stanza service parses the whole input as ONE sentence (tokenize_no_ssplit), so a second
 * sentence arrives attached to the first (typically by `parataxis`). A unit boundary is placed
 * after a sentence-final mark (. ! ?) that is followed by a capitalised token, and ONLY when
 * every dependency crossing the boundary is `parataxis`, `punct`, or a `conj` without its own
 * whatever its conjunction (the parser chaining sentences) -- the punctuation / case / position
 * conditions above are what make it a boundary; so "Fig. 3. Comparison of
 * ..." (label attached by `discourse`) and abbreviations stay one unit.
 */
export function splitUnits(tokens: readonly StanzaToken[]): StanzaToken[][] {
  const sorted = [...tokens].sort((a, b) => a.start - b.start)
  const cuts: number[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const t = sorted[i]!
    if (t.upos !== 'PUNCT' || !/^[.!?]$/.test(t.text)) continue
    const next = sorted[i + 1]!
    if (!/^\p{Lu}/u.test(next.text)) continue
    // everything before the boundary (a later sentence may attach to ANY earlier one)
    const left = new Set(sorted.slice(0, i + 1).map((x) => x.id))
    const right = new Set(sorted.slice(i + 1).map((x) => x.id))
    const crossing = sorted.filter((x) => (left.has(x.id) && right.has(x.head)) || (right.has(x.id) && left.has(x.head)))
    // A `conj` whose conjunct starts the right-hand side is accepted too: the parser chains a
    // sentence that follows a sentence-final mark ("… data. Outliers were removed." /
    // "… data. And outliers were removed.") as a conjunct. Coordination INSIDE a sentence
    // ("collected, processed, and analyzed") never reaches here: commas, semicolons and
    // lowercase continuations are not boundary candidates.
    const sentenceConj = (x: StanzaToken) => normalizeDep(x.deprel) === 'conj' && right.has(x.id)
    if (crossing.length > 0 && crossing.every((x) => UNIT_LINK_DEPRELS.has(normalizeDep(x.deprel)) || sentenceConj(x))) cuts.push(i + 1)
  }
  const units: StanzaToken[][] = []
  let from = 0
  for (const c of [...cuts, sorted.length]) {
    if (c > from) units.push(sorted.slice(from, c))
    from = c
  }
  return units
}

/** Re-roots one unit's tokens as a standalone tree: the token whose head lies outside the unit
 * and that governs the most unit tokens becomes `root`; every other outside-attached token
 * (typically a sentence-final period attached to another unit) is attached to it, keeping its
 * own label. Never changes a dependency inside the unit. */
function reRootUnit(unit: StanzaToken[]): StanzaToken[] {
  const ids = new Set(unit.map((t) => t.id))
  const byHead = childrenByHead(unit)
  const orphans = unit.filter((t) => !ids.has(t.head))
  if (orphans.length === 1 && orphans[0]!.head === 0) return unit
  const root = [...orphans].sort((a, b) => subtree(b, byHead).length - subtree(a, byHead).length)[0]!
  return unit.map((t) => {
    if (t.id === root.id) return { ...t, head: 0, deprel: 'root' }
    if (!ids.has(t.head)) return { ...t, head: root.id }
    return t
  })
}

// ---------------------------------------------------------------------------- leading label

const LABEL_NUMBER = /^(?:\d+(?:\.\d+)*[a-z]?|[IVXivx]+|[A-Z])\.?$/

/**
 * Phase 5 — a figure / table / section label at the start of the input ("Figure 5.", "Fig. 3.",
 * "Table 2:") is not the head of what follows it. Some parses (Phase 4: default_accurate) make the
 * label noun the root and hang the caption or sentence under it (parataxis / appos / dep), which
 * turned "Figure 5. The model was trained ..." into a noun phrase with a second "sentence". When the
 * unit starts with such a label -- a noun followed by its number and a period or colon, and nothing
 * else attached to it before that mark -- and the label is the root, the one content dependent after
 * the mark becomes the root and the label becomes its `discourse` dependent (the analysis other
 * parses already give). Decided from positions, tags and punctuation only; returns `tokens` unchanged
 * otherwise.
 */
function subtreeOf(head: StanzaToken, tokens: readonly StanzaToken[]): StanzaToken[] {
  const out = [head]
  for (let i = 0; i < out.length; i++) out.push(...tokens.filter((t) => t.head === out[i]!.id && !out.includes(t)))
  return out
}

export function demoteLeadingLabel(tokens: readonly StanzaToken[]): StanzaToken[] {
  const sorted = [...tokens].sort((a, b) => a.start - b.start)
  const [first, second, third] = sorted
  if (!first || !second || !third || first.head !== 0) return [...tokens]
  if (first.upos !== 'NOUN' && first.upos !== 'PROPN') return [...tokens]
  // "Fig." may carry its own period; the number follows, then the closing mark
  if (!(second.upos === 'NUM' || LABEL_NUMBER.test(second.text)) || second.head !== first.id) return [...tokens]
  // the label ends with a period / colon, or -- without one ("Fig. 5 Spatial distribution ...") --
  // the caption starts right after the number with a capital letter
  const closed = third.upos === 'PUNCT' && /^[.:]$/.test(third.text)
  if (!closed && !/^\p{Lu}/u.test(third.text)) return [...tokens]
  const label = new Set(closed ? [first.id, second.id, third.id] : [first.id, second.id])
  const attached = sorted.filter((t) => !label.has(t.id) && label.has(t.head) && t.upos !== 'PUNCT')
  if (attached.length !== 1) return [...tokens]
  const content = attached[0]!
  if (content.start < (closed ? third.end : second.end)) return [...tokens]
  // without a closing mark the caption must begin at the token after the number
  if (!closed && Math.min(...subtreeOf(content, sorted).map((t) => t.start)) !== third.start) return [...tokens]
  return tokens.map((t) => {
    if (t.id === content.id) return { ...t, head: 0, deprel: 'root' }
    if (t.id === first.id) return { ...t, head: content.id, deprel: 'discourse' }
    if (t.upos === 'PUNCT' && t.head === first.id && t.start > content.start) return { ...t, head: content.id }
    return t
  })
}

/** Phase 5 — a unit that is only a label ("Table 3." before the sentence it labels): a phrase of at
 * most a noun and its number. The primary unit (Basic Skeleton) is the first unit that is not one. */
export function isLabelOnlyUnit(unit: SyntaxUnit, tokens: readonly SyntaxToken[]): boolean {
  if (!unit.phrase) return false
  const content = tokens.filter((t) => t.unitIndex === unit.index && t.upos !== 'PUNCT')
  if (content.length === 0 || content.length > 2) return false
  const [head, number] = [...content].sort((a, b) => a.start - b.start)
  return (head!.upos === 'NOUN' || head!.upos === 'PROPN') && (number === undefined || number.upos === 'NUM' || LABEL_NUMBER.test(number.text))
}

// ---------------------------------------------------------------------------- clauses

function clauseRelationOf(frame: ClauseFrame, head: StanzaToken, isTop: boolean, cls: UnitClassification, byHead: Map<number, StanzaToken[]>): ClauseRelation {
  const kind = cls.kind
  if (isTop) {
    if (kind === 'subordinateClauseOnly') return cls.traits.includes('relativeClauseOnly') ? 'relative' : 'subordinate'
    return 'main'
  }
  if (frame.relation === 'relative') return 'relative'
  if (frame.relation === 'subordinate') return 'subordinate'
  const dep = normalizeDep(head.deprel)
  if (dep === 'ccomp' || dep === 'csubj') return 'complement'
  if (dep === 'parataxis') return 'parataxis'
  if (dep === 'acl') return finitenessOf(head, byHead) === 'nonFinite' ? 'nonFiniteModifier' : 'other'
  return 'other'
}

type FivePatternName = Extract<FivePattern, { applicable: true }>['pattern']

function referencePattern(p: ReturnType<typeof derivePattern>): FivePatternName | null {
  return p === 'other' ? null : p
}

function fivePatternFor(
  pattern: ReturnType<typeof derivePattern>,
  subject: Argument | null,
  relation: ClauseRelation,
  finiteness: PredicateNode['finiteness'],
  kind: InputKind,
): FivePattern {
  const reference = referencePattern(pattern)
  if (kind === 'nonFinitePhrase' || finiteness === 'nonFinite') return { applicable: false, reason: 'nonFinite', reference }
  if (relation !== 'main') return { applicable: false, reason: 'noMainClause', reference }
  if (subject?.realization === 'implied') return { applicable: false, reason: 'impliedSubject', reference }
  if (subject?.realization === 'uncertain') return { applicable: false, reason: 'uncertainSubject', reference }
  if (subject === null) return { applicable: false, reason: 'noSubject', reference }
  if (reference === null) return { applicable: false, reason: 'unclassifiable', reference: null }
  return { applicable: true, pattern: reference }
}

/** A subject whose first token is a preposition attached inside it ("of the proposed approach
 * was evaluated") cannot be an English subject: the real head is outside the selection. */
function subjectStartsWithPreposition(element: Element, byId: Map<number, StanzaToken>): boolean {
  const first = element.tokenIds.map((id) => byId.get(id)!).sort((a, b) => a.start - b.start)[0]
  return first !== undefined && first.upos === 'ADP' && normalizeDep(first.deprel) === 'case'
}

interface BuiltClauses {
  clauses: ClauseNode[]
  topClauseId: string | null
  uncertainties: Uncertainty[]
}

function buildClauses(text: string, unitTokens: StanzaToken[], cls: UnitClassification, unitIndex: number): BuiltClauses {
  const byHead = childrenByHead(unitTokens)
  const byId = new Map(unitTokens.map((t) => [t.id, t]))
  const frames = buildClauseFrames(text, unitTokens, byHead)
  const uncertainties: Uncertainty[] = []
  const root = unitTokens.find((t) => t.head === 0)
  const topFrame = root ? frames.find((f) => f.headTokenId === root.id) ?? null : null
  const clauseId = (f: ClauseFrame) => `u${unitIndex}-c${f.clauseId}`
  const clauses: ClauseNode[] = []

  for (const frame of frames) {
    const head = byId.get(frame.headTokenId)!
    const isTop = frame === topFrame
    const relation = clauseRelationOf(frame, head, isTop, cls, byHead)
    const finiteness = finitenessOf(head, byHead)
    const marker = frame.marker ? elementFromTokens(text, [frame.marker], frame.marker.id) : null
    const parent = frame.parentClauseId !== null ? frames.find((f) => f.clauseId === frame.parentClauseId) : undefined
    const predicates: PredicateNode[] = []
    const predicateByHead = new Map<number, PredicateNode>()
    const patternOf = (p: PredicateNode) => fivePatternFor(derivePattern({ verb: p.verb, indirectObject: p.indirectObject, object: p.object, complement: p.complement }), p.subject, relation, p.finiteness, cls.kind)
    /** The verbs coordinated with the copula of predicate `p` ("is and remains stable"): predicates of
     * their own, with p's subject and complement. */
    const addCoordinatedCopulas = (p: PredicateNode, lexicalHead: StanzaToken) => {
      for (const c of coordinatedCopulas(lexicalHead, byHead)) {
        const verb = elementFromTokens(text, [c], c.id)
        if (!verb) continue
        const cc = (byHead.get(c.id) ?? []).find((x) => normalizeDep(x.deprel) === 'cc' && x.start < c.start)
        const node: PredicateNode = {
          id: `${clauseId(frame)}-v${c.id}`,
          verb,
          finiteness: finitenessOf(c, byHead),
          mood: moodOf(c, byHead),
          subject: p.subject,
          object: null,
          indirectObject: null,
          complement: p.complement,
          connector: cc ? elementFromTokens(text, [cc], cc.id) : null,
          fivePattern: p.fivePattern,
        }
        node.fivePattern = patternOf(node)
        predicates.push(node)
        predicateByHead.set(c.id, node)
      }
    }

    if (isTop) {
      // The unit's top clause: the existing whole-sentence converter, unchanged.
      const { coreSet } = buildSentenceCoreSetFromStanzaTokens(text, unitTokens)
      let subject: Argument | null = null
      if (coreSet.subject) {
        const element = elementFromSpan(coreSet.subject, unitTokens, coreSet.subjectPresentationText ?? null,
          coreSet.subjectHead ? unitTokens.find((t) => t.start === coreSet.subjectHead!.start && t.end === coreSet.subjectHead!.end)?.id : undefined)
        if (element) {
          if (subjectStartsWithPreposition(element, byId)) {
            subject = { realization: 'uncertain', element, reason: 'subjectStartsWithPreposition' }
            uncertainties.push({ kind: 'subjectStartsWithPreposition', detail: `subject "${element.text}" begins with a preposition`, tokenIds: element.tokenIds })
          } else {
            subject = { realization: 'overt', element }
          }
        }
      } else if (cls.traits.includes('imperative')) {
        subject = { realization: 'implied', kind: 'imperativeYou' }
      }
      coreSet.predicateCores.forEach((pc, idx) => {
        const headId = frame.predicateHeadIds[idx]
        const verb = pc.verb ? elementFromSpan(pc.verb, unitTokens, null, headId) : null
        if (!verb) return
        const predHead = byId.get(verb.headTokenId) ?? head
        const predFiniteness = idx === 0 ? finiteness : finitenessOf(predHead, byHead)
        const node: PredicateNode = {
          id: `${clauseId(frame)}-p${idx + 1}`,
          verb,
          finiteness: predFiniteness,
          mood: moodOf(predHead, byHead),
          subject,
          object: pc.object ? elementFromSpan(pc.object, unitTokens, pc.objectPresentationText ?? null) : null,
          indirectObject: pc.indirectObject ? elementFromSpan(pc.indirectObject, unitTokens, pc.indirectObjectPresentationText ?? null) : null,
          complement: pc.complement ? elementFromSpan(pc.complement, unitTokens, pc.complementPresentationText ?? null) : null,
          connector: pc.connector ? elementFromSpan(pc.connector, unitTokens) : null,
          fivePattern: fivePatternFor(pc.pattern, subject, relation, predFiniteness, cls.kind),
        }
        predicates.push(node)
        const lexical = headId !== undefined ? byId.get(headId) : undefined
        if (lexical) {
          predicateByHead.set(lexical.id, node)
          addCoordinatedCopulas(node, lexical)
        }
      })
    } else {
      // Any other clause: same frame converter, scoped to this clause's own predicates.
      const boundary = clauseBoundaryIds(frame.predicateHeadIds, byHead)
      frame.predicateHeadIds.forEach((headId, idx) => {
        const predHead = byId.get(headId)
        if (!predHead) return
        const pf = buildPredicateFrame(predHead, frame, byHead, idx === 0)
        const converted = convertPredicateFrame(pf, text, unitTokens, byHead, boundary)
        const verbSpan = verbSpanFor(pf, text)
        const verb = elementFromSpan(verbSpan, unitTokens, null, headId)
        if (!verb) return
        const grounded = pf.subjToken ? groundConstituentSpan(pf.subjToken, byHead, unitTokens, boundary, text) : null
        const subjectElement = grounded ? elementFromSpan(grounded.span, unitTokens, grounded.presentationText, pf.subjToken!.id) : null
        const subject: Argument | null = subjectElement ? { realization: 'overt', element: subjectElement } : null
        const predFiniteness = finitenessOf(predHead, byHead)
        const node: PredicateNode = {
          id: `${clauseId(frame)}-p${idx + 1}`,
          verb,
          finiteness: predFiniteness,
          mood: moodOf(predHead, byHead),
          subject,
          object: converted.object ? elementFromSpan(converted.object, unitTokens, converted.objectPresentationText) : null,
          indirectObject: converted.indirectObject ? elementFromSpan(converted.indirectObject, unitTokens, converted.indirectObjectPresentationText) : null,
          complement: converted.complement ? elementFromSpan(converted.complement, unitTokens, converted.complementPresentationText) : null,
          connector: null,
          fivePattern: fivePatternFor(converted.pattern, subject, relation, predFiniteness, cls.kind),
        }
        predicates.push(node)
        predicateByHead.set(predHead.id, node)
        addCoordinatedCopulas(node, predHead)
      })
    }

    // arguments shared by the coordinated predicates: every sharing predicate carries the element
    const sharedArguments: SharedArgument[] = []
    for (const sd of sharedDependentsOfChain(frame.predicateHeadIds, unitTokens, byHead)) {
      if (sd.kind !== 'argument' || !sd.slot) continue
      const slot = sd.slot
      const owner = predicateByHead.get(sd.owner.id)
      const element = owner?.[slot]
      const sharers = sd.sharerHeadIds.map((id) => predicateByHead.get(id))
      if (!owner || !element || sharers.some((s) => s === undefined)) continue
      const nodes = sharers as PredicateNode[]
      // a sharer that already has another element in the slot does not share (never overwritten)
      if (nodes.some((s) => s[slot] !== null && (s[slot]!.start !== element.start || s[slot]!.end !== element.end))) continue
      for (const s of nodes) {
        if (s[slot] !== null) continue
        s[slot] = element
        s.fivePattern = patternOf(s)
      }
      sharedArguments.push({ slot, element, predicateIds: nodes.map((s) => s.id) })
    }

    clauses.push({
      id: clauseId(frame),
      relation,
      finiteness,
      parentId: parent ? clauseId(parent) : null,
      marker,
      predicates,
      sharedArguments,
    })
  }
  return { clauses, topClauseId: topFrame ? clauseId(topFrame) : null, uncertainties }
}

// ---------------------------------------------------------------------------- phrases

/** Dependents that belong to the head's own noun group ("the proposed index", "Table 2"). */
const HEAD_GROUP_DEPRELS = new Set(['det', 'amod', 'compound', 'nummod', 'nmod:poss', 'case', 'advmod', 'flat', 'fixed', 'det:predet', 'cc:preconj', 'compound:prt', 'nmod:npmod', 'obl:npmod'])

function phraseRelationOf(dep: StanzaToken, head: StanzaToken): PhraseRelation {
  const full = dep.deprel
  const d = normalizeDep(full)
  if (dep.start < head.start && (d === 'discourse' || d === 'vocative' || d === 'dep' || d === 'list')) return 'label'
  if (full === 'acl:relcl') return 'relativeClause'
  if (d === 'acl' || (d === 'amod' && dep.start > head.end)) return 'postmodifier'
  if (d === 'nmod' || d === 'obl') return 'modifier'
  // a phrase set beside the head after a colon ("...: a comparative evaluation") is an aside like an appositive
  if (d === 'appos' || d === 'parataxis') return 'appositive'
  if (d === 'conj') return 'coordinate'
  return 'other'
}

function buildPhrase(text: string, unitTokens: StanzaToken[], root: StanzaToken, kind: InputKind): PhraseNode | null {
  const byHead = childrenByHead(unitTokens)
  const children = (byHead.get(root.id) ?? []).filter((c) => c.upos !== 'PUNCT')
  const groupChildren = children.filter((c) => HEAD_GROUP_DEPRELS.has(c.deprel) || HEAD_GROUP_DEPRELS.has(normalizeDep(c.deprel)))
  // The preposition before the head is kept apart: it is not part of the central nominal
  // expression (headPhrase), and never the head word.
  const prepositionToken = groupChildren.find((c) => normalizeDep(c.deprel) === 'case' && c.start < root.start) ?? null
  const prepositionTokens = prepositionToken ? subtree(prepositionToken, byHead) : []
  let group = [root, ...groupChildren.filter((c) => c !== prepositionToken).flatMap((c) => subtree(c, byHead))]
  // keep only the contiguous run around the head (never reach over a non-group token)
  if (!isContiguous(group, unitTokens)) group = [root]
  const headPhrase = elementFromTokens(text, group, root.id)
  const headWord = elementFromTokens(text, [root], root.id)
  if (!headPhrase || !headWord) return null
  const groupIds = new Set([...group, ...prepositionTokens].map((t) => t.id))
  const dependents: PhraseDependent[] = []
  for (const child of children) {
    if (groupIds.has(child.id)) continue
    const relation = phraseRelationOf(child, root)
    let members = subtree(child, byHead)
    let connector: Element | null = null
    if (relation === 'coordinate') {
      const cc = (byHead.get(child.id) ?? []).find((c) => normalizeDep(c.deprel) === 'cc' && c.start < child.start)
      if (cc) {
        connector = elementFromTokens(text, [cc], cc.id)
        members = members.filter((t) => t.id !== cc.id)
      }
    }
    if (!isContiguous(members, unitTokens)) continue
    const element = elementFromTokens(text, members, child.id)
    if (element) dependents.push({ relation, deprel: child.deprel, element, connector })
  }
  // Adjacent label pieces ("Fig." + "3", "Table" + "2") are one label.
  const merged: PhraseDependent[] = []
  for (const d of dependents.sort((a, b) => a.element.start - b.element.start)) {
    const prev = merged.at(-1)
    const between = prev ? unitTokens.filter((t) => t.start >= prev.element.end && t.end <= d.element.start) : []
    if (prev && prev.relation === 'label' && d.relation === 'label' && between.every((t) => t.upos === 'PUNCT')) {
      const ids = [...prev.element.tokenIds, ...between.map((t) => t.id), ...d.element.tokenIds]
      merged[merged.length - 1] = { ...prev, element: { ...prev.element, tokenIds: ids, end: d.element.end, text: text.slice(prev.element.start, d.element.end) } }
    } else merged.push(d)
  }
  return {
    category: kind === 'prepPhrase' ? 'prepositional' : kind === 'nounPhrase' ? 'nominal' : 'other',
    headPhrase,
    headWord,
    preposition: prepositionToken && isContiguous(prepositionTokens, unitTokens) ? elementFromTokens(text, prepositionTokens, prepositionToken.id) : null,
    dependents: merged,
  }
}

// ---------------------------------------------------------------------------- assembly

const PHRASE_KINDS: ReadonlySet<InputKind> = new Set(['nounPhrase', 'prepPhrase', 'otherPhrase'])

export function isPhraseKind(kind: InputKind): boolean {
  return PHRASE_KINDS.has(kind)
}

export function buildCanonicalSyntax(text: string, rawTokens: readonly StanzaToken[], options: BuildCanonicalSyntaxOptions = {}): CanonicalSyntax {
  const projection = options.projection ?? null
  const base = { schemaVersion: CSR_SCHEMA_VERSION, parser: { engines: ['stanza-dependency' as const], authorityVersion: options.authorityVersion ?? 'stanza' }, text }
  if (rawTokens.length === 0) return { ...base, status: 'empty', tokens: [], units: [], primaryUnitIndex: 0 }

  const unitTokenLists = splitUnits(demoteLeadingLabel(rawTokens))
  const multiple = unitTokenLists.length > 1
  const tokens: SyntaxToken[] = []
  const units: SyntaxUnit[] = []

  const trailingSentenceRemoved = (projection?.removedSourceRanges ?? []).some((r) => r.kind === 'after-sentence-boundary')
  unitTokenLists.forEach((list, index) => {
    // A single-unit input keeps the parser's own tree untouched (exact parity with the existing
    // pipeline); only a multi-sentence input is re-rooted per unit.
    const unitTokens = multiple ? reRootUnit(list) : [...list]
    for (const t of unitTokens) {
      tokens.push({ id: t.id, text: t.text, start: t.start, end: t.end, upos: t.upos, feats: t.feats ?? null, head: t.head, deprel: t.deprel, origin: tokenOrigin(t, projection), unitIndex: index })
    }
    const origins = new Map(unitTokens.map((t) => [t.id, tokenOrigin(t, projection)]))
    const cls = classifyUnit(unitTokens)
    const partial = detectPartialSelection(text, unitTokens, origins)
    const traits = new Set<InputTrait>(cls.traits)
    // The projection already cut off text after a display equation that ends the sentence
    // ('after-sentence-boundary'): the input had a further sentence that was not parsed.
    if (multiple || trailingSentenceRemoved) traits.add('multipleSentences')
    if (partial.startsMid) traits.add('startsMidConstituent')
    if (partial.endsMid) traits.add('endsMidConstituent')
    if ([...origins.values()].includes('equation-surrogate')) traits.add('containsEquation')
    if ((projection?.removedSourceRanges ?? []).some((r) => r.kind === 'citation')) traits.add('citationRemoved')

    let kind = cls.kind
    const uncertainties: Uncertainty[] = []
    if ((partial.startsMid || partial.endsMid) && kind === 'clause') kind = 'fragment'
    if (partial.startsMid || partial.endsMid) {
      uncertainties.push({ kind: 'possiblePartialSelection', detail: `${partial.startsMid ? 'starts' : ''}${partial.startsMid && partial.endsMid ? '+' : ''}${partial.endsMid ? 'ends' : ''} mid-constituent`, tokenIds: partial.tokenIds })
    }
    if (multiple) uncertainties.push({ kind: 'sentenceSplitNotParsed', detail: 'the parser analysed all sentences as one; units were separated afterwards', tokenIds: [] })
    const inconsistent = inconsistentSubjectAttachments(unitTokens)
    if (inconsistent.length > 0) {
      kind = 'undetermined'
      uncertainties.push({ kind: 'inconsistentParse', detail: inconsistent.map((t) => `${t.text}/${t.deprel} -> token ${t.head}`).join('; '), tokenIds: inconsistent.map((t) => t.id) })
    } else if (kind === 'undetermined') uncertainties.push({ kind: 'unclassifiableRoot', detail: `root ${cls.root?.text ?? '?'}/${cls.root?.upos ?? '?'}`, tokenIds: cls.root ? [cls.root.id] : [] })

    const finalCls: UnitClassification = { ...cls, kind, traits: [...traits] }
    const built = cls.root && !isPhraseKind(kind) && kind !== 'undetermined'
      ? buildClauses(text, unitTokens, finalCls, index)
      : { clauses: [], topClauseId: null, uncertainties: [] }
    // A clause-like unit whose top predicate lost its subject to the uncertainty rule, or lacks
    // one without being imperative, is a fragment of a larger sentence.
    const topPred = built.clauses.find((c) => c.id === built.topClauseId)?.predicates[0]
    if (kind === 'clause' && topPred && (topPred.subject === null || topPred.subject.realization === 'uncertain')) kind = 'fragment'
    uncertainties.push(...built.uncertainties)
    const phrase = cls.root && isPhraseKind(kind) ? buildPhrase(text, unitTokens, cls.root, kind) : null
    const sorted = [...unitTokens].sort((a, b) => a.start - b.start)
    const reasons = [...new Set(uncertainties.map((u) => u.kind))]
    units.push({
      index,
      tokenIds: sorted.map((t) => t.id),
      start: sorted[0]!.start,
      end: sorted.at(-1)!.end,
      kind,
      traits: finalCls.traits,
      rootTokenId: cls.root?.id ?? sorted[0]!.id,
      clauses: built.clauses,
      topClauseId: built.topClauseId,
      phrase,
      uncertainties,
      reliability: { level: reasons.length > 0 ? 'low' : 'normal', reasons },
    })
  })

  const primary = units.find((u) => !(units.length > 1 && isLabelOnlyUnit(u, tokens))) ?? units[0]!
  return { ...base, status: 'parsed', tokens, units, primaryUnitIndex: primary.index }
}
