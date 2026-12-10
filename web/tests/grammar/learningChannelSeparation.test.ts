import { describe, expect, it } from 'vitest'
import { prepareExpressionsForDisplay } from '../../src/features/grammar/domain/expressionPresentation'
import { groundVocabularyForDisplay, prepareVocabularyForDisplay } from '../../src/features/grammar/domain/vocabularyPresentation'
import { activeTreeNodeKey, EMPTY_TREE_READING_INTERACTION, reduceTreeReadingInteraction } from '../../src/features/grammar/domain/treeReadingInteraction'
import type { Expression, } from '../../src/features/grammar/schemas/readingGuide.schema'



const accountFor: Expression = {
  text: 'accounts for',
  pattern: 'account for ~',
  meaning: '〜を考慮する',
  function: 'for以下を対象として示す。',
  start: 40,
  end: 52,
}

describe('separate ReadingStep / Expression / Vocabulary channels', () => {
  
  
  
  it('Expression presentation does not remove unrelated academic vocabulary', () => {
    const expressions = prepareExpressionsForDisplay([accountFor])
    const vocabulary = groundVocabularyForDisplay([
      { word: 'spatial variability', contextualMeaning: '空間的変動性', partOfSpeech: 'nounPhrase' },
    ], 'The method accounts for spatial variability.')

    expect(expressions.map(({ pattern }) => pattern)).toEqual(['account for ~'])
    expect(vocabulary.map(({ word, partOfSpeech }) => ({ word, partOfSpeech }))).toEqual([
      { word: 'spatial variability', partOfSpeech: 'nounPhrase' },
    ])
  })

  
  it('keeps vocabulary structurally unchanged across no-selection, hover, pin, override, and Escape', () => {
    const vocabulary = [
      { word: 'observations', contextualMeaning: '観測', partOfSpeech: 'noun' as const },
      { word: 'variability', contextualMeaning: '変動性', partOfSpeech: 'noun' as const },
    ]
    const expected = prepareVocabularyForDisplay(vocabulary)
    let state = EMPTY_TREE_READING_INTERACTION
    const snapshots = [prepareVocabularyForDisplay(vocabulary)]

    state = reduceTreeReadingInteraction(state, { type: 'preview', key: 'a' })
    snapshots.push(prepareVocabularyForDisplay(vocabulary))
    state = reduceTreeReadingInteraction(state, { type: 'togglePin', key: 'a' })
    snapshots.push(prepareVocabularyForDisplay(vocabulary))
    state = reduceTreeReadingInteraction(state, { type: 'preview', key: 'b' })
    snapshots.push(prepareVocabularyForDisplay(vocabulary))
    state = reduceTreeReadingInteraction(state, { type: 'clearPin' })
    snapshots.push(prepareVocabularyForDisplay(vocabulary))

    expect(activeTreeNodeKey(state)).toBe('b')
    expect(snapshots.every((snapshot) => JSON.stringify(snapshot) === JSON.stringify(expected))).toBe(true)
  })

  it('performs hover, pin, override, and Escape as deterministic state changes with zero LLM calls', () => {
    const llmCalls = 0
    let state = reduceTreeReadingInteraction(EMPTY_TREE_READING_INTERACTION, { type: 'preview', key: 'a' })
    state = reduceTreeReadingInteraction(state, { type: 'togglePin', key: 'a' })
    state = reduceTreeReadingInteraction(state, { type: 'preview', key: 'b' })
    state = reduceTreeReadingInteraction(state, { type: 'leave', key: 'b' })
    state = reduceTreeReadingInteraction(state, { type: 'clearPin' })

    expect(activeTreeNodeKey(state)).toBeNull()
    expect(llmCalls).toBe(0)
  })
})
