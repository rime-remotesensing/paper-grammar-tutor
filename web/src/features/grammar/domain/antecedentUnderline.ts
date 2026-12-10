/**
 * Phase 6 — where a relative clause's antecedent stands in its Tree row's text. Node spans are
 * analysis-text offsets, while the row shows the source text: a formula ("the formula" / MATH_EXPR in
 * the analysis text) is its LaTeX there, so offsets would cut into the formula and leave it
 * unrendered. The antecedent's own source text is located in the row instead (the occurrence nearest
 * its analysis offset); not found: no underline rather than a broken one.
 */
export function underlineRange(text: string, antecedentText: string, expectedFrom: number): { from: number; to: number } | null {
  if (!antecedentText) return null
  let best = -1
  for (let at = text.indexOf(antecedentText); at >= 0; at = text.indexOf(antecedentText, at + 1)) {
    if (best < 0 || Math.abs(at - expectedFrom) < Math.abs(best - expectedFrom)) best = at
  }
  return best < 0 ? null : { from: best, to: best + antecedentText.length }
}
