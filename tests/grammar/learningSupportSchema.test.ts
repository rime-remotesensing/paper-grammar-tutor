import { describe, expect, it } from 'vitest'
import { llmLearningSupportSchema } from '../../src/features/grammar/schemas/learningSupport.schema'
import { LEARNING_SUPPORT_JSON_SCHEMA } from '../../src/features/grammar/schemas/learningSupport.jsonSchema'
import { buildLearningSupportPrompt } from '../../src/llm/prompts/learningSupportPrompt'

const VALID = {
  vocabulary: [{ word: 'retrieval', contextualMeaning: '推定', kind: 'technicalTerm' }],
  referenceTranslation: '推定は正確である。',
}

describe('Phase 3A learning-support schema (vocabulary + translation only)', () => {
  it('accepts a well-formed result and a null translation', () => {
    expect(llmLearningSupportSchema.safeParse(VALID).success).toBe(true)
    expect(llmLearningSupportSchema.safeParse({ ...VALID, referenceTranslation: null }).success).toBe(true)
  })

  it('rejects a missing field and an unknown kind; a part of speech is no longer accepted', () => {
    expect(llmLearningSupportSchema.safeParse({ vocabulary: [] }).success).toBe(false)
    expect(llmLearningSupportSchema.safeParse({ ...VALID, vocabulary: [{ word: 'x', contextualMeaning: 'x', kind: 'gerund' }] }).success).toBe(false)
    expect(llmLearningSupportSchema.safeParse({ ...VALID, vocabulary: [{ word: 'x', contextualMeaning: 'x', partOfSpeech: 'noun' }] }).success).toBe(false)
  })

  it('no longer asks the LLM for any sentence-structure field', () => {
    expect(LEARNING_SUPPORT_JSON_SCHEMA.required).toEqual(['vocabulary', 'referenceTranslation'])
    const serialized = JSON.stringify(LEARNING_SUPPORT_JSON_SCHEMA)
    for (const field of ['sentenceCoreSet', 'modifiers', 'clauses', 'phrases', 'confidence', 'uncertainties', 'needsMoreContext', 'predicateCores']) {
      expect(serialized).not.toContain(`"${field}"`)
    }
  })

  it('the prompt does not ask for structure analysis', () => {
    const prompt = buildLearningSupportPrompt('The model converged.')
    expect(prompt.system).not.toContain('sentenceCoreSet')
    expect(prompt.system).not.toContain('5文型')
    expect(prompt.system).toContain('Do not analyze or output the sentence structure')
  })
})
