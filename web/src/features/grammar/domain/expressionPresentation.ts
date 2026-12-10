import type { Expression } from '../schemas/readingGuide.schema.ts'
import { renderAnalysisRangeAsSource, syntheticRangeRelation, type Projection } from './textProjection.ts'

export interface GroupedExpression {
  pattern: string
  meaning: string
  function: string
  /** Distinct occurrences of this pattern in the sentence, in first-seen (source) order —
   * e.g. "every 1 nm" / "every 4 nm" both grouped under "every + number + unit". */
  examples: string[]
}

const DEFAULT_MAX_EXPRESSIONS = 4

/**
 * Turns the raw, grounded expression list into what the "文法・言い回し" section
 * actually shows (Prototype 2.2 items 12-15):
 * - drops single-word entries (e.g. a stray "nm" or "however") — expressions are for
 *   multi-word grammatical patterns, not vocabulary; single words belong in vocabulary
 *   or a readingStep instead.
 * - groups entries sharing the same `pattern` into one card with multiple `examples`,
 *   instead of showing "every 1 nm" and "every 4 nm" as two separate cards.
 * - caps the result at `maxCount`, keeping the first-seen (source-order) distinct
 *   patterns — deliberately no importance/relevance scoring, per item 15.
 */
/**
 * Prototype 2.6G2.8M2.2a Track B item 9: `projection` (optional, for backward compatibility)
 * excludes any expression whose ENTIRE grounded span falls inside an internal "MATH_EXPR"
 * synthetic run -- a shielded math expression is never a real reusable grammatical pattern,
 * so it is dropped here, never surfaced as a "文法・言い回し" card. Provenance-based
 * (`Projection.syntheticRunSourceRanges`), never a literal text check.
 *
 * Phase 2A: `projection` must be the projection of the text the expressions were grounded
 * against (the ReadingGuide input -- see projectSentenceForReadingGuide). An expression that
 * CONTAINS a whole synthetic run (e.g. "is given by the formula") is shown with the source text
 * restored by position ("is given by [式 (4)]") when `sourceText` is given; one that cuts
 * through a synthetic run is dropped (no faithful source rendering exists).
 */
export function prepareExpressionsForDisplay(
  expressions: readonly Expression[],
  maxCount: number = DEFAULT_MAX_EXPRESSIONS,
  projection?: Projection,
  sourceText?: string,
): GroupedExpression[] {
  const multiword: Expression[] = []
  for (const e of expressions) {
    // Phase 7: one word is an expression only as a frame with a slot ("although ~"); which single
    // words may be one is decided by the parse filter (filterExpressionsByParse)
    if (!isMultiWord(e.text) && !/~/.test(e.pattern)) continue
    if (!projection) {
      multiword.push(e)
      continue
    }
    const relation = syntheticRangeRelation(projection, e.start, e.end)
    if (relation === 'none') multiword.push(e)
    else if (relation === 'contains' && sourceText !== undefined && projection.text.slice(e.start, e.end) === e.text) {
      const restored = renderAnalysisRangeAsSource(projection, sourceText, e.start, e.end)
      if (restored !== null) multiword.push({ ...e, text: restored })
    }
  }

  const order: string[] = []
  const groups = new Map<string, GroupedExpression>()
  for (const expr of multiword) {
    const existing = groups.get(expr.pattern)
    if (existing) {
      if (!existing.examples.includes(expr.text)) existing.examples.push(expr.text)
      continue
    }
    groups.set(expr.pattern, { pattern: expr.pattern, meaning: expr.meaning, function: expr.function, examples: [expr.text] })
    order.push(expr.pattern)
  }

  return order.slice(0, maxCount).map((pattern) => groups.get(pattern)!)
}

function isMultiWord(text: string): boolean {
  return text.trim().split(/\s+/).filter(Boolean).length >= 2
}
