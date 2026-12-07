import { describe, expect, it } from 'vitest'
import { getSubjectHeadDisplayText, getVerbDisplayText } from '../../src/features/grammar/domain/basicSkeletonPresentation.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { Span } from '../../src/features/grammar/schemas/grammarAnalysis.schema.ts'

/** The `occurrence`-th (0-based) span of `word` in `text` (analysis coordinates). */
function span(text: string, word: string, occurrence = 0, from = 0): Span {
  let start = text.indexOf(word, from)
  for (let i = 0; i < occurrence; i++) start = text.indexOf(word, start + 1)
  if (start < 0) throw new Error(`"${word}" not in "${text}"`)
  return { text: word, start, end: start + word.length }
}

function setup(source: string, subject: string, head: string, headOccurrence = 0, verb?: string) {
  const projection = projectSentenceForGrammarAnalysis(source)
  const t = projection.text
  const subjectSpan = span(t, subject)
  const headSpan = span(t, head, headOccurrence, subjectSpan.start)
  return { projection, core: { subject: subjectSpan, subjectHead: headSpan, verb: verb ? span(t, verb) : null } }
}

describe('Basic Skeleton subject head / verb display (Phase 2A)', () => {
  it('omits the head when the display equation itself is the head (no surrogate noun shown)', () => {
    const source = '[式 (3)] gives the estimated probability.'
    const { projection, core } = setup(source, 'the formula', 'formula', 0, 'gives')
    expect(projection.text).toBe('the formula gives the estimated probability.')
    expect(getSubjectHeadDisplayText(core, undefined, projection, source)).toBeNull()
    expect(getVerbDisplayText(core, projection, source)).toBe('gives')
  })

  it('keeps a head that the source itself spells "formula"', () => {
    const source = 'The formula gives the estimated probability.'
    const { projection, core } = setup(source, 'The formula', 'formula')
    expect(getSubjectHeadDisplayText(core, undefined, projection, source)).toBe('formula')
  })

  it('keeps the source word "formula" as head even when the subject also contains an equation', () => {
    const source = 'The formula in [式 (3)] is simple.'
    const { projection, core } = setup(source, 'The formula in the formula', 'formula', 0)
    expect(projection.text).toBe('The formula in the formula is simple.')
    expect(getSubjectHeadDisplayText(core, 'The formula in [式 (3)]', projection, source)).toBe('formula')
  })

  it('shows an ordinary head unchanged when the equation is inside the subject', () => {
    const source = 'The variance of [式 (2)] decreases with the sample size.'
    const { projection, core } = setup(source, 'The variance of the formula', 'variance')
    expect(getSubjectHeadDisplayText(core, 'The variance of [式 (2)]', projection, source)).toBe('variance')
  })

  it('renders a surrogate head of a coordinated subject as its own source equation', () => {
    const source = '[式 (2)] and [式 (3)] define the posterior.'
    const { projection, core } = setup(source, 'the formula and the formula', 'formula', 0)
    expect(projection.text).toBe('the formula and the formula define the posterior.')
    expect(getSubjectHeadDisplayText(core, undefined, projection, source)).toBe('[式 (2)]')
  })

  it('returns null without a subject head', () => {
    const source = 'Cloud shadows were removed.'
    const projection = projectSentenceForGrammarAnalysis(source)
    expect(getSubjectHeadDisplayText({ subject: span(source, 'Cloud shadows'), subjectHead: null }, undefined, projection, source)).toBeNull()
  })
})
