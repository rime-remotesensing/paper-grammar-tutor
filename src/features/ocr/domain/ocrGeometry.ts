import type { NormalizedRect, PixelRect } from './ocrTypes'

/** Converts a page-relative normalized rect (0..1, captured at selection time against
 * the viewer's on-screen canvas) into pixel coordinates of a page image rendered at a
 * different scale — the OCR fallback's own render, independent of the viewer's current
 * zoom. Multiplying a 0..1 fraction by the OCR canvas's own width/height is exactly
 * equivalent to the CSS-px → PDF-point → OCR-px chain used during the Prototype 1.2B/1.2C
 * spikes (both reduce to `relX * pageWidthInPoints * ocrScale / canvasDisplayWidth`), but
 * doesn't need to know the viewer's current zoom at extraction time. */
export function toPixelRect(normalized: NormalizedRect, ocrCanvasWidth: number, ocrCanvasHeight: number): PixelRect {
  return {
    left: normalized.x0 * ocrCanvasWidth,
    top: normalized.y0 * ocrCanvasHeight,
    right: normalized.x1 * ocrCanvasWidth,
    bottom: normalized.y1 * ocrCanvasHeight,
  }
}
