import { describe, expect, it } from 'vitest'
import {
  computeNormalizedSelectionRects,
  resetForNewDocument,
  sliceBetweenCaretOffsets,
} from '../../src/features/pdf/domain/pdfViewerState'
import { PDF_DEFAULT_SCALE } from '../../src/config/settings'

describe('resetForNewDocument', () => {
  it('always returns page 1 at the default scale', () => {
    expect(resetForNewDocument()).toEqual({ pageNumber: 1, scale: PDF_DEFAULT_SCALE })
  })
})



describe('computeNormalizedSelectionRects', () => {
  const canvasRect = { left: 100, top: 200, width: 800, height: 1000 }

  it('normalizes a single rect to a 0..1 fraction of the canvas', () => {
    const rects = [{ left: 300, top: 400, right: 500, bottom: 450, width: 200, height: 50 }]
    expect(computeNormalizedSelectionRects(rects, canvasRect)).toEqual([
      { x0: 0.25, y0: 0.2, x1: 0.5, y1: 0.25 },
    ])
  })

  it('filters out zero-width ghost rects', () => {
    const rects = [
      { left: 100, top: 200, right: 100, bottom: 221, width: 0, height: 21 },
      { left: 300, top: 400, right: 500, bottom: 450, width: 200, height: 50 },
    ]
    expect(computeNormalizedSelectionRects(rects, canvasRect)).toHaveLength(1)
  })

  it('filters out zero-height ghost rects', () => {
    const rects = [
      { left: 300, top: 400, right: 500, bottom: 400, width: 200, height: 0 },
      { left: 300, top: 400, right: 500, bottom: 450, width: 200, height: 50 },
    ]
    expect(computeNormalizedSelectionRects(rects, canvasRect)).toHaveLength(1)
  })

  it('keeps multiple real rects independent (never unions them)', () => {
    const rects = [
      { left: 300, top: 400, right: 500, bottom: 450, width: 200, height: 50 },
      { left: 150, top: 460, right: 350, bottom: 510, width: 200, height: 50 },
    ]
    const result = computeNormalizedSelectionRects(rects, canvasRect)
    expect(result).toHaveLength(2)
    expect(result[0].x0).toBeCloseTo(0.25)
    expect(result[1].x0).toBeCloseTo(0.0625)
  })

  it('returns an empty array for a degenerate (zero-size) canvas rect', () => {
    const rects = [{ left: 300, top: 400, right: 500, bottom: 450, width: 200, height: 50 }]
    expect(computeNormalizedSelectionRects(rects, { left: 0, top: 0, width: 0, height: 0 })).toEqual([])
  })
})


describe('sliceBetweenCaretOffsets — Prototype 2.6A half-open endpoints', () => {
  const line = 'in LCM (Sato et al. 2021). In the present study'
  const citationEnd = line.indexOf(' In the present study')

  it('stops before the next sentence capital', () => {
    expect(sliceBetweenCaretOffsets(line, 0, citationEnd)).toBe('in LCM (Sato et al. 2021).')
  })

  it('can end at the entire line', () => {
    expect(sliceBetweenCaretOffsets(line, 0, line.length)).toBe(line)
  })

  it('includes the next sentence when its endpoint actually reaches it', () => {
    const intentionalEnd = line.indexOf(' study')
    expect(sliceBetweenCaretOffsets(line, 0, intentionalEnd)).toBe('in LCM (Sato et al. 2021). In the present')
  })

  it('preserves intentional multiple-sentence selections', () => {
    expect(sliceBetweenCaretOffsets('First. Second. Third.', 0, 14)).toBe('First. Second.')
  })

  it('preserves a legitimate isolated capital ending', () => {
    expect(sliceBetweenCaretOffsets('parameter I', 0, 11)).toBe('parameter I')
  })

  it('uses offsets rather than searching repeated text', () => {
    expect(sliceBetweenCaretOffsets('In result. In result.', 11, 20)).toBe('In result')
  })

  it('uses the same half-open span for forward and backward drags', () => {
    expect(sliceBetweenCaretOffsets(line, 0, citationEnd)).toBe(sliceBetweenCaretOffsets(line, citationEnd, 0))
  })

  it('clamps offsets without including an extra character', () => {
    expect(sliceBetweenCaretOffsets('case B', -5, 99)).toBe('case B')
  })
})
