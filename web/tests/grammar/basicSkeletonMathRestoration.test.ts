import { describe, expect, it } from 'vitest'
import { restoreBasicSkeletonMathRuns } from '../../src/features/grammar/domain/basicSkeletonPresentation.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { Span } from '../../src/features/grammar/schemas/grammarAnalysis.schema.ts'

/**
 * Phase 1 -- the Basic Skeleton must never display the internal "MATH_EXPR" shielding token
 * (a word that does not exist in the source). Uses the real normalization projection, so the
 * synthetic-run source ranges are exactly what production records.
 */
function spanOf(text: string, piece: string): Span {
  const start = text.indexOf(piece)
  if (start < 0) throw new Error(`fixture: "${piece}" not in "${text}"`)
  return { text: piece, start, end: start + piece.length }
}

describe('restoreBasicSkeletonMathRuns', () => {
  it('restores a relational-math object to its source text', () => {
    const source = 'We set λ = 0.1 for all experiments.'
    const projection = projectSentenceForGrammarAnalysis(source)
    expect(projection.text).toContain('MATH_EXPR') // precondition: the run was shielded
    const object = spanOf(projection.text, 'MATH_EXPR')
    const restored = restoreBasicSkeletonMathRuns(
      { subject: 'We', indirectObject: undefined, object: 'MATH_EXPR', complement: undefined },
      { subject: spanOf(projection.text, 'We'), indirectObject: null, object, complement: null },
      projection,
      source,
    )
    expect(restored.object).toBe('λ = 0.1')
    expect(restored.subject).toBe('We')
  })

  it('leaves text without a shielded run untouched', () => {
    const source = 'The proposed estimator minimizes L(θ) over the feasible set.'
    const projection = projectSentenceForGrammarAnalysis(source)
    const display = { subject: 'The proposed estimator', indirectObject: undefined, object: 'L(θ)', complement: undefined }
    const restored = restoreBasicSkeletonMathRuns(display, {
      subject: spanOf(projection.text, 'The proposed estimator'), indirectObject: null, object: spanOf(projection.text, 'L(θ)'), complement: null,
    }, projection, source)
    expect(restored).toEqual(display)
  })
})
