import { restoreMathRunsInStructureTree } from './mathRunPresentation.ts'
import { deriveReadingGuideRequest } from './readingTargetSyntax.ts'
import { buildDisplayedStructureTree } from './syntaxDisplay.ts'
import type { SyntaxTrackResult } from './syntaxTrack.ts'
import type { Projection } from './textProjection.ts'
import { vocabularyCandidateUnits } from './vocabularyCandidates.ts'

/**
 * Phase 7 — what the parse contributes to the learning-support call (vocabulary meanings and the
 * reference translation), so the LLM does not have to re-judge it:
 *  - each candidate unit's word class and base form ("models": verb, base form "model"), so its
 *    meaning is given for the part of speech it has in this sentence;
 *  - the sentence's structure as the Structure Tree shows it: each part with its role and what it
 *    attaches to, so a long sentence is translated with its modifiers on the right words.
 * Both come from the same Stanza / CSR result as the Tree, the vocabulary labels and the Reading
 * Guide, so the four agree. The parse can be wrong: the prompt says so.
 */
export interface LearningSupportContext {
  /** candidate unit text -> note */
  candidateNotes: Readonly<Record<string, string>>
  /** "text": role (attaches to "...") lines, in Tree order */
  structure: readonly string[]
}

export const EMPTY_LEARNING_SUPPORT_CONTEXT: LearningSupportContext = { candidateNotes: {}, structure: [] }

const MAX_STRUCTURE_LINES = 14
const MAX_LINE_TEXT = 90

const clip = (text: string) => (text.length > MAX_LINE_TEXT ? `${text.slice(0, MAX_LINE_TEXT - 1)}…` : text)

export function learningSupportContextOf(
  syntax: SyntaxTrackResult | null,
  analysis: Projection | null,
  llm: Projection | null,
  sourceText: string,
): LearningSupportContext {
  if (!syntax || !analysis) return EMPTY_LEARNING_SUPPORT_CONTEXT
  const candidateNotes: Record<string, string> = {}
  for (const unit of vocabularyCandidateUnits(syntax, analysis, llm)) candidateNotes[unit.text] = unit.note
  const structure: string[] = []
  if (syntax.syntaxAuthority.status === 'ok' && syntax.syntax) {
    try {
      const shown = buildDisplayedStructureTree(syntax.analysisText, syntax.syntaxAuthority, syntax.stanzaTokens, analysis, syntax.syntax, syntax.coreSet)
      const tree = restoreMathRunsInStructureTree(shown.nodes, analysis, sourceText)
      const request = deriveReadingGuideRequest({ session: { projection: analysis, llmProjection: llm, syntax: { status: 'ready', value: syntax, error: null } }, tree, sourceText })
      for (const target of request.params.targets) {
        if (!target.syntax || target.displayText.trim().length < 2) continue
        const attaches = target.syntax.attachesTo ? ` -> attaches to "${clip(target.syntax.attachesTo)}"` : ''
        structure.push(`"${clip(target.displayText)}": ${target.syntax.role}${attaches}`)
        if (structure.length >= MAX_STRUCTURE_LINES) break
      }
    } catch {
      // a structure that cannot be read is left out; the call runs on the sentence alone
    }
  }
  return { candidateNotes, structure }
}
