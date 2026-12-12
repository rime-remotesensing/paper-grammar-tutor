/**
 * Phase 2A — choosing how a display equation is represented in the analysis text.
 *
 * Default (scientificTextShielding.ts, item A): every display equation becomes the analysis-only
 * noun phrase "the formula". Measured on the develop branch's math-representation probe and the
 * Phase 2A evaluation set, this keeps the equation's own role in subject / object / complement /
 * prepositional-object position. Its one measured failure mode is an equation directly after a
 * noun ("The update rule [式 (6)] converges ..."): two adjacent noun phrases make Stanza re-tag
 * the preceding noun as a VERB ("rule" -> root VERB) and a bogus predicate is shown.
 *
 * Telling "after a noun" from "after a verb" ("We minimize [式 (4)] ...") needs part-of-speech
 * information, so this module asks the parser instead of guessing from words. When the sentence
 * contains a display-equation surrogate, the analysis text is parsed twice -- with the surrogate
 * and with the equation left out -- and the representation WITHOUT the equation is chosen only
 * when BOTH hold:
 *   1. the surrogate changed the part of speech of at least one SOURCE word (compared by source
 *      position, never by spelling) -- i.e. the surrogate disturbed the surrounding words; and
 *   2. the text without the equation is still a complete main clause (finite verbal or copular
 *      root with a subject), so leaving the equation out does not remove a needed argument.
 * Otherwise the surrogate stays. No word lists, no sentence-specific rules. Both parses go
 * through analyzeSyntaxAuthority's cache, so the chosen text is not parsed a third time.
 *
 * A sentence without display equations is returned unchanged without any extra parse.
 */
import { analyzeSyntaxAuthority } from './analyzeSyntaxAuthority.ts'
import { projectSentenceForGrammarAnalysis } from './grammarInputNormalization.ts'
import type { SourceRange } from './citationNormalization.ts'
import { projectSentenceForLearningSupport } from './llmInputProjection.ts'
import { withoutEquationSurrogates } from './scientificTextShielding.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { Projection } from './textProjection.ts'

export type EquationRepresentation = 'none' | 'surrogate' | 'without-equation'

export interface GrammarAnalysisProjections {
  /** The analysis text (Stanza/grammar pipeline input) and its source mapping. */
  projection: Projection
  /** Phase 3C: the text every learning-support LLM call receives (vocabulary + translation and the
   * Reading Guide): source-faithful mathematics, display equations as "[EQUATION_n]", whatever
   * representation the analysis text uses (llmInputProjection.ts). */
  llmProjection: Projection
  representation: EquationRepresentation
}

function hasEquationSurrogate(projection: Projection): boolean {
  return (projection.syntheticRunSourceRanges ?? []).some((r) => r.kind === 'equation-surrogate')
}

/** Finite verbal/copular root with a subject (see module doc, condition 2). */
function isCompleteMainClause(tokens: StanzaToken[]): boolean {
  const root = tokens.find((t) => t.head === 0)
  if (!root) return false
  const children = tokens.filter((t) => t.head === root.id)
  const verbal = root.upos === 'VERB' || root.upos === 'AUX' || children.some((t) => t.deprel === 'cop')
  const hasSubject = children.some((t) => /^(nsubj|csubj)/.test(t.deprel))
  const feats = root.feats ?? ''
  const hasAux = children.some((t) => t.deprel.startsWith('aux') || t.deprel === 'cop')
  const nonFinite = /VerbForm=(Inf|Ger)/.test(feats) || (/VerbForm=Part/.test(feats) && !hasAux)
  return verbal && hasSubject && !nonFinite
}

/** Source words whose part of speech differs between the two parses (condition 1). Tokens are
 * matched by the SOURCE index of their first character; tokens starting on synthetic
 * characters (the surrogate itself, an appended period) are ignored. */
export function sourceWordsWithChangedPos(
  withSurrogate: { projection: Projection; tokens: StanzaToken[] },
  withoutEquation: { projection: Projection; tokens: StanzaToken[] },
): string[] {
  const bySource = new Map<number, StanzaToken>()
  for (const t of withSurrogate.tokens) {
    const s = withSurrogate.projection.sourceIndexOf[t.start]
    if (s !== null && s !== undefined) bySource.set(s, t)
  }
  const changed: string[] = []
  for (const t of withoutEquation.tokens) {
    const s = withoutEquation.projection.sourceIndexOf[t.start]
    if (s === null || s === undefined) continue
    const other = bySource.get(s)
    if (other && other.text === t.text && other.upos !== t.upos) changed.push(t.text)
  }
  return changed
}

/** Pure decision (module doc conditions 1 and 2). */
export function chooseEquationRepresentation(
  withSurrogate: { projection: Projection; tokens: StanzaToken[] },
  withoutEquation: { projection: Projection; tokens: StanzaToken[] },
): 'surrogate' | 'without-equation' {
  const disturbed = sourceWordsWithChangedPos(withSurrogate, withoutEquation).length > 0
  return disturbed && isCompleteMainClause(withoutEquation.tokens) ? 'without-equation' : 'surrogate'
}

/**
 * The analysis/ReadingGuide projections for a (trimmed) source sentence, with the display-
 * equation representation chosen as described in the module doc. If either parse is
 * unavailable, the default surrogate representation is kept.
 */
export async function selectGrammarAnalysisProjections(sourceText: string, linkedCitations: readonly SourceRange[] = []): Promise<GrammarAnalysisProjections> {
  const projection = projectSentenceForGrammarAnalysis(sourceText, linkedCitations)
  const llmProjection = projectSentenceForLearningSupport(sourceText, linkedCitations)
  if (!hasEquationSurrogate(projection)) return { projection, llmProjection, representation: 'none' }

  const dropped = withoutEquationSurrogates(projection)
  const [a, b] = await Promise.all([analyzeSyntaxAuthority(projection.text), analyzeSyntaxAuthority(dropped.text)])
  if (!a.tokens || !b.tokens) return { projection, llmProjection, representation: 'surrogate' }
  const choice = chooseEquationRepresentation({ projection, tokens: a.tokens }, { projection: dropped, tokens: b.tokens })
  if (choice === 'surrogate') return { projection, llmProjection, representation: 'surrogate' }
  return { projection: dropped, llmProjection, representation: 'without-equation' }
}
