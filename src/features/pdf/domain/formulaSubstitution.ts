import { formulaAsEditorText, tidyFormulaSpacing, unrecognizedFormula } from '../../math/latexText.ts'

/** The part of a layout-service math region this module needs. */
export interface MathRegionLike {
  placeholder: string
  display: boolean
  tag?: string | null
  sourceText: string
}

const LEFTOVER_PLACEHOLDER = /\d+/g

/**
 * Phase 6.2 — the selection text with every formula placeholder of the layout service replaced by
 * its recognised LaTeX (`$...$`, display `$$... \tag{N}$$`), or -- when recognition failed -- by
 * `$\unrecognized{<the PDF's own text>}$`, so a formula is never silently lost. A placeholder with
 * no region (never expected) becomes an empty unrecognised formula for the same reason.
 */
export function substituteFormulas(
  text: string,
  regions: readonly MathRegionLike[],
  results: ReadonlyArray<{ latex: string | null; error: string | null }>,
): string {
  let out = text
  regions.forEach((region, i) => {
    const result = results[i]
    const latex = result?.latex?.trim()
    const replacement = latex ? formulaAsEditorText(latex, region.display, region.tag) : unrecognizedFormula(region.sourceText)
    out = out.split(region.placeholder).join(` ${replacement} `)
  })
  out = out.replace(LEFTOVER_PLACEHOLDER, ` ${unrecognizedFormula('')} `)
  return tidyFormulaSpacing(out)
}
