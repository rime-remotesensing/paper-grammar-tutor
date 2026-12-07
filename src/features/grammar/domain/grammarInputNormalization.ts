/**
 * Prototype 2.5H item 5 — the single boundary where source/display text (whatever the
 * user sees in the textarea, PDF-derived or manually typed) is converted to the form sent
 * to grammar analysis. Composes three independent normalization steps in order (item 11 —
 * citation removal only ever matches pure-digit brackets and never touches "[式 (N)]", so it
 * is safe before equation-placeholder renaming; display-equation shielding must run LAST,
 * after the placeholder has its final "[EQUATION_N]" analysis-facing spelling):
 *
 *   source text
 *   -> remove citation markers
 *   -> normalize equation placeholders ("[式 (N)]" -> "[EQUATION_N]")
 *   -> shield display equations for Stanza (Prototype 2.6G2.8A)
 *   -> analysis text
 *
 * Called from exactly one place (App.tsx's handleAnalyze) so there is one place, not
 * scattered regex replacements across components, that decides what Stanza/the grammar
 * pipeline actually sees. The source textarea/PDF display is never touched by this pipeline.
 */
import { removeCitationMarkersFromProjection } from './citationNormalization.ts'
import { normalizeEquationPlaceholdersInProjection } from './equationPlaceholder.ts'
import { shieldRelationalMathRuns } from './mathRunProjection.ts'
import { shieldDisplayEquationsInProjection } from './scientificTextShielding.ts'
import { projectionFromSource, type Projection } from './textProjection.ts'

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
export function projectSentenceForGrammarAnalysis(sourceText: string): Projection {
  return shieldRelationalMathRuns(projectSentenceForReadingGuide(sourceText), sourceText)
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
export function projectSentenceForReadingGuide(sourceText: string): Projection {
  const citationsRemoved = removeCitationMarkersFromProjection(projectionFromSource(sourceText))
  const equationsNamed = normalizeEquationPlaceholdersInProjection(citationsRemoved)
  return shieldDisplayEquationsInProjection(equationsNamed)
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
