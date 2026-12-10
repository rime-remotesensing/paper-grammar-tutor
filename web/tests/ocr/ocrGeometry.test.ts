import { describe, expect, it } from 'vitest'
import { toPixelRect } from '../../src/features/ocr/domain/ocrGeometry'

describe('toPixelRect', () => {
  it('scales a normalized (0..1) rect to the OCR canvas pixel size', () => {
    expect(toPixelRect({ x0: 0.25, y0: 0.2, x1: 0.5, y1: 0.4 }, 2000, 1000)).toEqual({
      left: 500,
      top: 200,
      right: 1000,
      bottom: 400,
    })
  })

  it('handles a full-page rect', () => {
    expect(toPixelRect({ x0: 0, y0: 0, x1: 1, y1: 1 }, 1200, 1600)).toEqual({
      left: 0,
      top: 0,
      right: 1200,
      bottom: 1600,
    })
  })
})
