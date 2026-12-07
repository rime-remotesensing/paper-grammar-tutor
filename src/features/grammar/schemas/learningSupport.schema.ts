import { z } from 'zod'

/** Phase 3B — the LLM no longer assigns a part of speech (the app derives it from the Stanza parse,
 * vocabularyGrammar.ts). It says only what KIND of lexical item it chose. */
export const vocabularyKindSchema = z.enum(['technicalTerm', 'idiom', 'general'])
export type VocabularyKind = z.infer<typeof vocabularyKindSchema>

export const learningVocabularyItemSchema = z.object({
  word: z.string(),
  contextualMeaning: z.string(),
  kind: vocabularyKindSchema,
})
export type LearningVocabularyItem = z.infer<typeof learningVocabularyItemSchema>

/**
 * Phase 3A — what the learning-support LLM call returns: vocabulary and the reference
 * translation only. The sentence structure (S/V/O/C, predicates, modifiers, clauses, the five
 * patterns) is no longer requested from the LLM -- Stanza and the CSR are the only syntax
 * authority since Phase 2B/2C, and the old GrammarAnalysis syntax fields were debug-only.
 */
export const llmLearningSupportSchema = z.object({
  vocabulary: z.array(learningVocabularyItemSchema),
  referenceTranslation: z.string().nullable(),
})
export type LlmLearningSupport = z.infer<typeof llmLearningSupportSchema>

/** The learning-support result: LLM output plus the exact text it was generated for. */
export interface LearningSupportAnalysis extends LlmLearningSupport {
  /** The sentence as the app received it (before normalizeSentence). */
  originalText: string
  /** The sentence sent to the LLM; vocabulary spans are grounded against this text. */
  normalizedText: string
}
