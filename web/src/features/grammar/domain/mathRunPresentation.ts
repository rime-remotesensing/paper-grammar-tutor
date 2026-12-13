/**
 * Prototype 2.6G2.8M2.2a Track B — presentation-layer restoration/exclusion for the internal
 * "MATH_EXPR" analysis token (see mathRunProjection.ts). `MATH_EXPR` exists ONLY to protect
 * Stanza from structurally-unreliable relational/assignment expressions (item 6's own
 * requirement) — it must never appear in the Structure Tree, vocabulary panel, ReadingGuide/
 * expression panel, tooltips, or the selected-part reading panel.
 *
 * Two separate strategies, matching the two different needs (item 7/9):
 *  - RESTORE: a grounded span (Tree node text, a `Span`-shaped field) that CONTAINS a
 *    MATH_EXPR token gets that token replaced with the original MathRun's own source text,
 *    via `Projection.syntheticRunSourceRanges` -- position-based (`start`/`end` narrow down
 *    which global synthetic ranges are relevant to this exact node), never a page-wide text
 *    search. Phase 2A: the splice itself is positional too (see restoreTextForRange) -- the
 *    literal "MATH_EXPR" spelling is no longer searched for.
 *  - EXCLUDE: a vocabulary/ReadingGuide item whose ENTIRE grounded span falls inside one
 *    synthetic run is not a real word/expression at all -- it is dropped, never translated
 *    (item 9's own explicit requirement: exclusion, not restoration, for these two surfaces).
 */
import type { Span } from '../schemas/grammarAnalysis.schema.ts'
import type { StructureTreeNode } from './structureTree.ts'
import { renderAnalysisRangeAsSource, syntheticRangeRelation, type Projection } from './textProjection.ts'

/** True when [start, end) is entirely contained within one recorded synthetic run --
 * i.e. this grounded span IS (or is fully inside) a placeholder (MATH_EXPR, or since Phase 2A
 * the display-equation surrogate), never real source-grounded content. */
export function isFullySyntheticRange(start: number, end: number, projection: Projection): boolean {
  return (projection.syntheticRunSourceRanges ?? []).some((r) => start >= r.analysisStart && end <= r.analysisEnd)
}

/**
 * Restores the recorded synthetic runs inside `text` (a slice of the analysis text spanning
 * [start, end)) to the source text they stand for.
 *
 * Phase 2A: restoration is purely POSITIONAL (renderAnalysisRangeAsSource) -- it no longer
 * searches `text` for the literal "MATH_EXPR" spelling, and covers every recorded kind (the
 * display-equation surrogate included). A source sentence that itself contains "MATH_EXPR" or
 * "the formula" is therefore shown unchanged. When `text` is not the plain analysis slice (a
 * presentation string, e.g. with an interior citation excised) and no synthetic run is involved,
 * it is returned as is; if a synthetic run IS involved, the faithful positional rendering of
 * [start, end) is returned instead. A range that cuts through a synthetic run has no faithful
 * rendering; `text` is then returned unchanged (the Phase 1/2A grounding invariants reject such
 * elements before display).
 */
export function restoreTextForRange(text: string, start: number, end: number, projection: Projection, sourceText: string): string {
  if (!projection.syntheticRunSourceRanges || projection.syntheticRunSourceRanges.length === 0) return text
  const relation = syntheticRangeRelation(projection, start, end)
  if (relation === 'none') return text
  return renderAnalysisRangeAsSource(projection, sourceText, start, end) ?? text
}

function restoreSpan<T extends Span>(span: T, projection: Projection, sourceText: string): T {
  const text = restoreTextForRange(span.text, span.start, span.end, projection, sourceText)
  return text === span.text ? span : { ...span, text }
}

/**
 * Recursively restores every text-bearing field of a Structure Tree (own `.text`,
 * `presentationSpan`, `connector`, `marker`, `antecedentSpan`, `sharedAuxiliarySpan`) so no
 * rendered node can ever show a literal "MATH_EXPR" -- applied ONCE, at the top of
 * AnalysisResultPanel, before the tree ever reaches StructureTreeView, so every existing
 * presentation/rendering code downstream (deriveStructureNodePresentation, NodeText,
 * coordination-group rendering, ...) needs no changes at all.
 */
export function restoreMathRunsInStructureTree(nodes: StructureTreeNode[], projection: Projection, sourceText: string): StructureTreeNode[] {
  if (!projection.syntheticRunSourceRanges || projection.syntheticRunSourceRanges.length === 0) return nodes
  return nodes.map((node) => {
    const text = restoreTextForRange(node.text, node.start, node.end, projection, sourceText)
    const presentationSpan = node.presentationSpan ? restoreSpan(node.presentationSpan, projection, sourceText) : node.presentationSpan
    const connector = node.connector ? restoreSpan(node.connector, projection, sourceText) : node.connector
    const marker = node.marker ? restoreSpan(node.marker, projection, sourceText) : node.marker
    const antecedentSpan = node.antecedentSpan ? restoreSpan(node.antecedentSpan, projection, sourceText) : node.antecedentSpan
    const sharedAuxiliarySpan = node.sharedAuxiliarySpan ? restoreSpan(node.sharedAuxiliarySpan, projection, sourceText) : node.sharedAuxiliarySpan
    const sharedBy = node.sharedBy?.map((s) => restoreSpan(s, projection, sourceText))
    const children = restoreMathRunsInStructureTree(node.children, projection, sourceText)
    return { ...node, text, presentationSpan, connector, marker, antecedentSpan, sharedAuxiliarySpan, ...(sharedBy ? { sharedBy } : {}), children }
  })
}
