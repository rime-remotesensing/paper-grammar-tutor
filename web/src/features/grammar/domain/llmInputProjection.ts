import { projectSentenceForReadingGuide } from './grammarInputNormalization.ts'
import type { SourceRange } from './citationNormalization.ts'
import { ProjectionBuilder, type Projection } from './textProjection.ts'

const DISPLAY_PLACEHOLDER = /\[式\s*(?:\((\d{1,3})\))?\]/g

/**
 * Phase 3C — the text EVERY learning-support LLM call receives (vocabulary + translation, and the
 * Reading Guide), with its exact source mapping.
 *
 * Stanza needs analysis-only stand-ins to parse a sentence that contains mathematics: an internal
 * "MATH_EXPR" token for a relational / assignment run ("λ = 0.01") and the noun phrase
 * "the formula" for a display equation. The LLM does not: it must see what the reader sees, so it
 * can keep symbols and values in the translation and never mistake a stand-in for source wording.
 * Until Phase 2C the grammar (vocabulary / translation) call received the Stanza text itself --
 * "λ = 0.01" reached Qwen as "MATH_EXPR" and was translated as 「数学式」, and two sentences that
 * differ only in their values shared one cached translation.
 *
 * The LLM text is the Reading Guide text of Phase 2A (citations removed, display-equation
 * placeholders renamed, the sentence cut after a display equation that ends it -- exactly the unit
 * Stanza analyses; relational math left as printed) with each display-equation surrogate replaced
 * by the equation's own placeholder(s), "[EQUATION_n]", which the prompts treat as one opaque
 * expression and the app restores to the source "[式 (n)]" in every free-text field. A source
 * sentence that itself says "the formula" keeps those words: only recorded surrogate ranges are
 * replaced, by position. The mapping stays exact: each placeholder records its source range.
 */
export function projectSentenceForLearningSupport(sourceText: string, linkedCitations: readonly SourceRange[] = []): Projection {
  const base = projectSentenceForReadingGuide(sourceText, linkedCitations)
  const surrogates = (base.syntheticRunSourceRanges ?? []).filter((r) => r.kind === 'equation-surrogate')
  if (surrogates.length === 0) return base
  const b = new ProjectionBuilder(base)
  let cursor = 0
  for (const r of surrogates) {
    b.copy(cursor, r.analysisStart)
    const placeholders = [...sourceText.slice(r.sourceStart, r.sourceEnd).matchAll(DISPLAY_PLACEHOLDER)]
      .map((m) => (m[1] ? `[EQUATION_${m[1]}]` : '[EQUATION]'))
    b.syntheticForSource(placeholders.length > 0 ? placeholders.join(' ') : '[EQUATION]', r.sourceStart, r.sourceEnd, 'equation-placeholder')
    cursor = r.analysisEnd
  }
  b.copy(cursor, base.text.length)
  return b.build()
}
