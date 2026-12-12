/**
 * Prototype 2.5H item 5 — the single boundary where source/display text (whatever the
 * user sees in the textarea, PDF-derived or manually typed) is converted to the form sent
 * to grammar analysis. Composes three independent normalization steps in order (item 11 —
 * citation removal only ever matches pure-digit brackets and never touches "[式 (N)]", so it
 * is safe before equation-placeholder renaming; display-equation shielding must run LAST,
 * after the placeholder has its final "[EQUATION_N]" analysis-facing spelling):
 *
 *   source text
 *   -> remove citation markers (bracketed, author-year, superscript numbers)
 *   -> normalize equation placeholders ("[式 (N)]" -> "[EQUATION_N]")
 *   -> shield display equations for Stanza (Prototype 2.6G2.8A)
 *   -> analysis text
 *
 * Called from exactly one place (App.tsx's handleAnalyze) so there is one place, not
 * scattered regex replacements across components, that decides what Stanza/the grammar
 * pipeline actually sees. The source textarea/PDF display is never touched by this pipeline.
 */
import { removeCitationMarkersFromProjection, removeSuperscriptCitationsFromProjection, type SourceRange } from './citationNormalization.ts'
import { normalizeEquationPlaceholdersInProjection } from './equationPlaceholder.ts'
import { shieldRelationalMathRuns } from './mathRunProjection.ts'
import { shieldDisplayEquationsInProjection } from './scientificTextShielding.ts'
import { ProjectionBuilder, projectionFromSource, replaceRangeWithSynthetic, type Projection } from './textProjection.ts'
import { mathRanges } from '../../math/latexText.ts'

/** Punctuation the author wrote at the end of a display formula (`... + x ,$$`, `... y .\tag{2}$$`). */
const FORMULA_FINAL_PUNCTUATION = /([.,;:])\s*(?:\\tag\{[^}]*\}\s*)?(?:\\[,;:!> ]|\\q?quad|~|\s)*$/

/**
 * Phase 6.2 — a display formula is part of the sentence around it: the blank lines / line breaks
 * the user typed around `$$...$$` become one space (Stanza reads a blank line as a paragraph -- a
 * sentence -- break, which cut "... is calculated as" off from its formula and the "where" clause
 * after it), and the punctuation the author put at the formula's end ("..., where", "... . This")
 * follows the formula's stand-in, so the sentence continues or ends exactly as written. A
 * capitalised word right after a formula without such punctuation starts a new sentence.
 */
function joinDisplayFormulasToSentence(input: Projection, sourceText: string): Projection {
  const placeholders = mathRanges(sourceText)
    .filter((r) => r.display)
    .map((r) => {
      const range = (input.syntheticRunSourceRanges ?? []).find((s) => s.sourceStart === r.start && s.sourceEnd === r.end && s.kind === 'equation-placeholder')
      const latex = sourceText.slice(r.start + 2, r.end - 2)
      return range ? { start: range.analysisStart, end: range.analysisEnd, punctuation: FORMULA_FINAL_PUNCTUATION.exec(latex)?.[1] ?? null } : null
    })
    .filter((p): p is { start: number; end: number; punctuation: string | null } => p !== null)
    .sort((a, b) => a.start - b.start)
  if (placeholders.length === 0) return input
  const text = input.text
  const b = new ProjectionBuilder(input)
  let cursor = 0
  for (const p of placeholders) {
    if (p.start < cursor) continue
    let before = p.start
    while (before > cursor && /\s/.test(text[before - 1]!)) before--
    b.copy(cursor, before)
    const leading = text.slice(before, p.start)
    if (leading.includes('\n')) { if (before > 0) b.synthetic(' ') } else b.copy(before, p.start)
    b.copy(p.start, p.end)
    let after = p.end
    while (after < text.length && /\s/.test(text[after]!)) after++
    const next = text[after]
    if (p.punctuation && next !== undefined && !/[.,;:!?]/.test(next)) b.synthetic(p.punctuation)
    else if (p.punctuation && next === undefined) b.synthetic(p.punctuation)
    else if (!p.punctuation && next !== undefined && /\p{Lu}/u.test(next)) b.synthetic('.')
    const trailing = text.slice(p.end, after)
    if (trailing.includes('\n')) { if (next !== undefined) b.synthetic(' ') } else b.copy(p.end, after)
    cursor = after
  }
  b.copy(cursor, text.length)
  return b.build()
}

/**
 * Phase 6.2 — LaTeX formulas of the English editor text in the analysis input. A display formula
 * (`$$...$$`) becomes the existing display-equation placeholder ("[EQUATION_N]" with its \tag
 * number), so it is shielded and treated exactly like a "[式 (N)]" display equation; an inline
 * formula (`$...$`) becomes the existing MATH_EXPR token for Stanza (a noun-like stand-in: the
 * formula keeps its grammatical role -- subject, object, part of a noun phrase). Both are recorded
 * synthetic ranges, so every display maps them back to the source formula, which is rendered.
 */
function shieldLatexFormulas(input: Projection, sourceText: string, inline: boolean): Projection {
  let result = input
  for (const range of mathRanges(sourceText)) {
    if (range.display) {
      const tag = /\\tag\{(\d{1,3})\}/.exec(sourceText.slice(range.start, range.end))?.[1]
      result = replaceRangeWithSynthetic(result, range.start, range.end, tag ? `[EQUATION_${tag}]` : '[EQUATION]', 'equation-placeholder')
    } else if (inline) {
      result = replaceRangeWithSynthetic(result, range.start, range.end, 'MATH_EXPR', 'math-run')
    }
  }
  return result
}

/**
 * Prototype 2.6G2.8M2: math-run DETECTION always runs against the raw source text (item 8's
 * own requirement — detection is a SOURCE SEGMENTATION concern, independent of citation/
 * equation handling), and the MATH_EXPR substitution is applied last.
 *
 * Phase 2A: the string form is now literally the Projection pipeline's text (formerly a
 * separately maintained chain of string twins that had to be kept byte-identical by tests).
 */
export function normalizeSentenceForGrammarAnalysis(sourceText: string): string {
  return projectSentenceForGrammarAnalysis(sourceText).text
}

/**
 * Prototype 2.6G2.8E — composes citation removal, equation-placeholder renaming, display-
 * equation shielding and relational-math shielding while carrying the exact analysis-index ->
 * source-index mapping through every step, so a Tree span can be projected back to its true
 * source range by index lookup, never text search.
 *
 * Phase 2A: every step also carries the recorded synthetic ranges forward (re-indexing them), so
 * the order no longer matters for their validity; MATH_EXPR shielding still runs last because
 * detection works on the raw source and needs the run's characters intact in the analysis text.
 */
export function projectSentenceForGrammarAnalysis(sourceText: string, linkedCitations: readonly SourceRange[] = []): Projection {
  // Phase 6.2: inline LaTeX formulas -> MATH_EXPR first; relational-run detection then abstains
  // inside them (their source characters are no longer contiguous in the analysis text)
  return shieldRelationalMathRuns(shieldLatexFormulas(projectSentenceForReadingGuide(sourceText, linkedCitations), sourceText, true), sourceText)
}

/**
 * Prototype 2.6G2.8M2.2c -- MATH_EXPR is a Stanza SYNTAX-SHIELDING token (item 2's own
 * explicit requirement): it exists solely because Stanza demonstrably fabricates structure
 * around a relational/assignment expression (the live-traced "t = 0.5" fake clause). It must
 * never automatically become the input every OTHER analysis consumer receives.
 *
 * The ReadingGuide input is the SAME first three steps as the grammar input (citation removal,
 * equation-placeholder renaming, display-equation shielding) WITHOUT the final math-shielding
 * step -- so ReadingGuide/Ollama sees source-faithful relational math exactly as printed.
 *
 * Phase 2A: now also available as a Projection, so ReadingGuide expressions (grounded against
 * this text) can be mapped back to the source by position, like the Tree and Basic Skeleton --
 * e.g. an expression that contains the display-equation surrogate is shown with the source
 * equation instead of the surrogate wording.
 */
export function projectSentenceForReadingGuide(sourceText: string, linkedCitations: readonly SourceRange[] = []): Projection {
  // Phase 6.2: display LaTeX formulas -> display-equation placeholders before anything else (a
  // citation pattern never reads inside a formula); inline LaTeX stays as written for the LLM
  const latexDisplay = joinDisplayFormulasToSentence(shieldLatexFormulas(projectionFromSource(sourceText), sourceText, false), sourceText)
  // superscript citation numbers ("acquisitions³⁻⁵") go with the bracketed ones, by source position;
  // `linkedCitations`: the runs (source ranges) the PDF proves by a link to its reference list
  const citationsRemoved = removeSuperscriptCitationsFromProjection(removeCitationMarkersFromProjection(latexDisplay), sourceText, linkedCitations)
  const equationsNamed = normalizeEquationPlaceholdersInProjection(citationsRemoved)
  return shieldDisplayEquationsInProjection(equationsNamed, { keepFollowingSentences: mathRanges(sourceText).some((r) => r.display) })
}

export function normalizeSentenceForReadingGuide(sourceText: string): string {
  return projectSentenceForReadingGuide(sourceText).text
}

/**
 * Text mode / manual typing introduces incidental leading/trailing whitespace (a stray
 * newline left in the textarea, a trailing space from pasting) that a PDF selection rarely
 * does. Trimmed once, here, before the sentence becomes `analysisInput`, the ReadingGuide
 * input, or `sourceTextAtAnalysisTime` -- never touches internal whitespace, only the
 * sentence's own edges. Input-source-agnostic on purpose: applying it unconditionally (not
 * just for typed/Text-mode input) keeps there being exactly one preparation step regardless
 * of where the sentence came from.
 */
export function trimSentenceForAnalysis(sourceText: string): string {
  return sourceText.trim()
}

/**
 * Whether "解析する" should actually run: a model must be selected and the sentence must
 * have non-whitespace content. Purely client-side gate -- the goal is that an empty or
 * whitespace-only sentence never reaches Stanza or the LLM at all, not just that the UI
 * disables a button (this same check also guards `handleAnalyze`'s own early return).
 */
export function canStartAnalysis(sentence: string, selectedModel: string | null): boolean {
  return Boolean(selectedModel) && sentence.trim().length > 0
}
