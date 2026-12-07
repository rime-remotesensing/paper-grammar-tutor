import type { SentenceCoreSet, Span } from '../schemas/grammarAnalysis.schema.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from './structureTree.ts'
import { syntheticRangeRelation, type Projection } from './textProjection.ts'

/**
 * Phase 1 -- parser-independent grounding invariants for syntax elements that may be DISPLAYED
 * (Basic Skeleton slots, Structure Tree nodes).
 *
 * These checks only establish that an element is a real, whole-token stretch of the analysed
 * sentence. Passing them says nothing about whether the element's grammatical ROLE is right --
 * that is measured separately against gold data, never inferred from grounding.
 *
 * Deliberately NOT treated as violations (all are legitimate structures):
 * - hyphenated words, apostrophes, Unicode scientific symbols: alignment is checked against the
 *   parser's own token boundaries, never against an ASCII word regex;
 * - a constituent spanning a removed citation or an interrupting adverb ("can also be reduced"):
 *   only the element's two ends must sit on token boundaries;
 * - a span that contains, or lies inside, a recorded synthetic run (MATH_EXPR, or the display-
 *   equation surrogate) -- each stands in for real source mathematics with a recorded source range.
 * Rejected: offsets outside the text, text that does not match its offsets, an end landing
 * inside a token (e.g. "is" grounded inside "revision"), an element made only of synthetic
 * characters that have no source counterpart at all (e.g. an appended closing "."), and
 * (Phase 2A) an element that cuts through a synthetic run -- part of a placeholder has no source
 * rendering, so it could only be shown as internal wording.
 *
 * Phase 2A: "source-backed" is decided from the recorded synthetic ranges alone; the former
 * literal search for the surrogate's spelling is gone (a source sentence containing "the
 * formula" is ordinary source text, and the surrogate is now recorded like MATH_EXPR).
 */

export type GroundingViolation =
  | 'out-of-bounds'
  | 'text-mismatch'
  | 'not-token-aligned'
  | 'not-word-aligned'
  | 'synthetic-only'
  | 'no-verbal-token'
  | 'subject-verb-overlap'
  | 'subject-head-outside-subject'
  | 'predicate-order'
  | 'partial-synthetic-run'

export interface RejectedSyntaxElement {
  slot: string
  text: string
  start: number
  end: number
  violations: GroundingViolation[]
}

export interface GroundingContext {
  text: string
  /** Parser tokens of `text`. When absent, a Unicode letter/number word-boundary check is used. */
  tokens?: readonly StanzaToken[] | null
  /** Projection of `text` back to the source; enables the synthetic-only check. */
  projection?: Projection | null
}

const WORD_CHAR = /[\p{L}\p{N}]/u

function sourceBackedMask(projection: Projection): boolean[] {
  const mask = projection.sourceIndexOf.map((index) => index !== null)
  for (const run of projection.syntheticRunSourceRanges ?? []) {
    for (let i = run.analysisStart; i < run.analysisEnd && i < mask.length; i++) mask[i] = true
  }
  return mask
}

interface PreparedContext {
  text: string
  tokens: readonly StanzaToken[] | null
  tokenStarts: Set<number> | null
  tokenEnds: Set<number> | null
  backed: boolean[] | null
  projection: Projection | null
}

function prepare(ctx: GroundingContext): PreparedContext {
  const tokens = ctx.tokens && ctx.tokens.length > 0 ? ctx.tokens : null
  const projectionMatches = ctx.projection && ctx.projection.text === ctx.text
  return {
    text: ctx.text,
    tokens,
    tokenStarts: tokens ? new Set(tokens.map((t) => t.start)) : null,
    tokenEnds: tokens ? new Set(tokens.map((t) => t.end)) : null,
    backed: projectionMatches ? sourceBackedMask(ctx.projection!) : null,
    projection: projectionMatches ? ctx.projection! : null,
  }
}

function elementViolations(prepared: PreparedContext, span: { text: string; start: number; end: number }, compareText: boolean): GroundingViolation[] {
  const { text } = prepared
  if (!Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end > text.length || span.start >= span.end) {
    return ['out-of-bounds']
  }
  const violations: GroundingViolation[] = []
  if (compareText && text.slice(span.start, span.end) !== span.text) violations.push('text-mismatch')
  if (prepared.tokenStarts && prepared.tokenEnds) {
    if (!prepared.tokenStarts.has(span.start) || !prepared.tokenEnds.has(span.end)) violations.push('not-token-aligned')
  } else {
    const before = text[span.start - 1] ?? ''
    const after = text[span.end] ?? ''
    if ((before && WORD_CHAR.test(before) && WORD_CHAR.test(text[span.start]!)) ||
      (after && WORD_CHAR.test(after) && WORD_CHAR.test(text[span.end - 1]!))) {
      violations.push('not-word-aligned')
    }
  }
  if (prepared.backed) {
    let anyBacked = false
    for (let i = span.start; i < span.end; i++) {
      if (!/\s/.test(text[i]!) && prepared.backed[i]) { anyBacked = true; break }
    }
    if (!anyBacked) violations.push('synthetic-only')
  }
  if (prepared.projection && syntheticRangeRelation(prepared.projection, span.start, span.end) === 'partial') {
    violations.push('partial-synthetic-run')
  }
  return violations
}

/** Grounding check for a single span. Exposed for tests and for future display consumers. */
export function checkSpanGrounding(ctx: GroundingContext, span: Span): GroundingViolation[] {
  return elementViolations(prepare(ctx), span, true)
}

function overlaps(a: Span, b: Span): boolean {
  return Math.max(a.start, b.start) < Math.min(a.end, b.end)
}

/**
 * Validates every displayable element of a canonical SentenceCoreSet. Any rejection means the
 * core set cannot be shown as-is: removing one slot and re-deriving the five-pattern label
 * would silently assert a DIFFERENT structure (e.g. SVO -> SV), so callers treat a non-empty
 * result as "syntax undetermined" rather than repairing it.
 */
export function validateCoreSetGrounding(ctx: GroundingContext, coreSet: SentenceCoreSet): RejectedSyntaxElement[] {
  const prepared = prepare(ctx)
  const rejected: RejectedSyntaxElement[] = []
  const check = (slot: string, span: Span | null | undefined, extra: GroundingViolation[] = []) => {
    if (!span) return
    const violations = [...elementViolations(prepared, span, true), ...extra]
    if (violations.length > 0) rejected.push({ slot, text: span.text, start: span.start, end: span.end, violations })
  }

  const subject = coreSet.subject
  check('subject', subject)
  check('subjectHead', coreSet.subjectHead,
    subject && coreSet.subjectHead && !(subject.start <= coreSet.subjectHead.start && coreSet.subjectHead.end <= subject.end)
      ? ['subject-head-outside-subject'] : [])

  let previousVerb: Span | null = null
  coreSet.predicateCores.forEach((core, index) => {
    const prefix = `predicateCores.${index}`
    const verbExtra: GroundingViolation[] = []
    if (core.verb) {
      if (prepared.tokens) {
        const inside = prepared.tokens.filter((t) => t.start >= core.verb!.start && t.end <= core.verb!.end)
        if (!inside.some((t) => t.upos === 'VERB' || t.upos === 'AUX')) verbExtra.push('no-verbal-token')
      }
      if (subject && overlaps(subject, core.verb)) verbExtra.push('subject-verb-overlap')
      if (previousVerb && (previousVerb.start >= core.verb.start || overlaps(previousVerb, core.verb))) verbExtra.push('predicate-order')
      previousVerb = core.verb
    }
    check(`${prefix}.verb`, core.verb, verbExtra)
    check(`${prefix}.connector`, core.connector)
    check(`${prefix}.indirectObject`, core.indirectObject)
    check(`${prefix}.object`, core.object)
    check(`${prefix}.complement`, core.complement)
  })
  return rejected
}

/**
 * Validates every node of a Structure Tree. Node `text` may legitimately be a presentation form
 * (it is not always the raw slice), so only the node's own [start, end) range is checked here:
 * bounds, token alignment, and synthetic-only content. Empty-text container nodes are skipped.
 */
export function validateTreeGrounding(ctx: GroundingContext, nodes: readonly StructureTreeNode[]): RejectedSyntaxElement[] {
  const prepared = prepare(ctx)
  const rejected: RejectedSyntaxElement[] = []
  const visit = (node: StructureTreeNode, path: string) => {
    // An empty-text node is a pure container (e.g. a coordination wrapper): it renders no text
    // of its own, so only its children are displayable elements.
    const violations = node.text === '' ? [] : elementViolations(prepared, { text: node.text, start: node.start, end: node.end }, false)
    if (violations.length > 0) rejected.push({ slot: `${path}:${node.role}`, text: node.text, start: node.start, end: node.end, violations })
    node.children.forEach((child, i) => visit(child, `${path}.${i}`))
  }
  nodes.forEach((node, i) => visit(node, String(i)))
  return rejected
}
