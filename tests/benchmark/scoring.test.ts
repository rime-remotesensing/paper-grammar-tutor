import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Legacy (Phase 2C and earlier) benchmark: benchmark/run.ts imports GrammarAnalyzer.ts, which Phase 3
// removed from the product. These tests run only on a checkout whose src still has it (develop
// 6e22ef9 / acccaec); see benchmark/safety-eval/README.md "Current vs legacy evaluation".
const LEGACY_SRC = existsSync(new URL('../../src/features/grammar/domain/GrammarAnalyzer.ts', import.meta.url))
const legacy = LEGACY_SRC ? await import('../../benchmark/run.ts') : undefined
const { fieldMatches, guessComplementErrorKind, normalizeForComparison } = legacy ?? ({} as NonNullable<typeof legacy>)

describe.skipIf(!LEGACY_SRC)('normalizeForComparison', () => {
  it('lowercases, trims, and collapses whitespace', () => {
    expect(normalizeForComparison('  The   Results  ')).toBe('the results')
  })
})

describe.skipIf(!LEGACY_SRC)('fieldMatches', () => {
  it('matches null gold only against null actual', () => {
    expect(fieldMatches(null, null)).toBe(true)
    expect(fieldMatches(null, 'something')).toBe(false)
  })

  it('rejects a null actual when gold expects a value', () => {
    expect(fieldMatches('The results', null)).toBe(false)
  })

  it('matches via case/whitespace-insensitive equality', () => {
    expect(fieldMatches('The Results', 'the   results')).toBe(true)
  })

  it('matches via substring containment in either direction', () => {
    expect(fieldMatches('users', 'users immediate feedback')).toBe(true)
    expect(fieldMatches('users immediate feedback', 'users')).toBe(true)
  })

  it('rejects unrelated text', () => {
    expect(fieldMatches('the students', 'the professor')).toBe(false)
  })
})

describe.skipIf(!LEGACY_SRC)('guessComplementErrorKind', () => {
  it('flags a leading preposition as a possible prepositional phrase', () => {
    expect(guessComplementErrorKind('in the previous experiment')).toBe('possibly-prepositional-phrase')
  })

  it('flags a leading "to + word" as a possible infinitive phrase', () => {
    expect(guessComplementErrorKind('to improve classification accuracy')).toBe('possibly-infinitive-phrase')
  })

  it('flags a bare -ly word as a possible adverb', () => {
    expect(guessComplementErrorKind('significantly')).toBe('possibly-adverb')
  })

  it('falls back to unclassified for anything else', () => {
    expect(guessComplementErrorKind('a major challenge')).toBe('other-unclassified')
  })
})
