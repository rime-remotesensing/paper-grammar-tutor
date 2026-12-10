import { describe, expect, it } from 'vitest'
import { shieldRelationalMathRuns, } from '../../src/features/grammar/domain/mathRunProjection.ts'
import { projectionFromSource } from '../../src/features/grammar/domain/textProjection.ts'


describe('shieldRelationalMathRuns (Projection twin)', () => {
  
  it('marks the MATH_EXPR token as fully synthetic', () => {
    const source = 'k = 0.5 was used.'
    const projected = shieldRelationalMathRuns(projectionFromSource(source), source)
    const tokenStart = projected.text.indexOf('MATH_EXPR')
    for (let i = tokenStart; i < tokenStart + 'MATH_EXPR'.length; i++) {
      expect(projected.sourceIndexOf[i]).toBeNull()
    }
  })

  it('records a syntheticRunSourceRange mapping the token back to the exact original run', () => {
    const source = 'the result was k = 0.5 in this case.'
    const projected = shieldRelationalMathRuns(projectionFromSource(source), source)
    expect(projected.syntheticRunSourceRanges).toHaveLength(1)
    const range = projected.syntheticRunSourceRanges![0]
    expect(source.slice(range.sourceStart, range.sourceEnd)).toBe('k = 0.5')
    expect(projected.text.slice(range.analysisStart, range.analysisEnd)).toBe('MATH_EXPR')
  })

  it('records independent ranges for multiple shielded runs, in source order', () => {
    const source = 'k = 0.5 and then t = 10 was measured.'
    const projected = shieldRelationalMathRuns(projectionFromSource(source), source)
    expect(projected.syntheticRunSourceRanges).toHaveLength(2)
    const [first, second] = projected.syntheticRunSourceRanges!
    expect(source.slice(first.sourceStart, first.sourceEnd)).toBe('k = 0.5')
    expect(source.slice(second.sourceStart, second.sourceEnd)).toBe('t = 10')
  })

  it('leaves a simple/stable run untouched and produces no synthetic range for it', () => {
    const source = 'the response is proportional to cos i.'
    const projected = shieldRelationalMathRuns(projectionFromSource(source), source)
    expect(projected.text).toBe(source)
    expect(projected.syntheticRunSourceRanges ?? []).toEqual([])
  })
})
