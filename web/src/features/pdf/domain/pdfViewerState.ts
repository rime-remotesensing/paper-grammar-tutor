import { PDF_DEFAULT_SCALE } from '../../../config/settings'

export interface PdfViewerState {
  pageNumber: number
  scale: number
}

/**
 * Per-document viewer state (current page, zoom). Used both as the initial state and
 * to reset the viewer whenever the user opens a different PDF file, so page/zoom from
 * the previous document never leaks into the new one.
 */
export function resetForNewDocument(): PdfViewerState {
  return { pageNumber: 1, scale: PDF_DEFAULT_SCALE }
}

/** A selection fragment's bounding rect as a fraction (0..1) of the page canvas's
 * displayed CSS size at selection time. Page-relative rather than pixel-absolute so it
 * stays valid after the user zooms or re-renders the page at a different scale (e.g. the
 * OCR fallback's own render pass) — see resolveOcrPixelRect in the ocr feature. */
export interface NormalizedRect {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface PdfSelectionResult {
  rawText: string
  normalizedText: string
  pageNumber: number
  /** One entry per real (non-degenerate) `Range.getClientRects()` fragment, for the OCR
   * fallback's spatial word-matching. Deliberately not merged into one bounding box: a
   * multi-line selection's first/last line only has the actually-selected portion
   * selected, and a single bbox spanning the full selection would swallow whatever
   * unselected text sits to the left/right on those edge lines (verified during the
   * Prototype 1.2B/1.2C spikes — see docs/design-notes.md). */
  ocrRects: NormalizedRect[]
}

export interface PointerPoint {
  x: number
  y: number
}

/** Returns the exact half-open substring between two DOM-style caret offsets. The caret
 * passed first may be the focus of a backward drag; ordering the offsets never changes the
 * half-open rule that the larger offset is the first character NOT selected. */
export function sliceBetweenCaretOffsets(text: string, anchorOffset: number, focusOffset: number): string {
  const start = Math.max(0, Math.min(text.length, Math.min(anchorOffset, focusOffset)))
  const end = Math.max(start, Math.min(text.length, Math.max(anchorOffset, focusOffset)))
  return text.slice(start, end)
}


/** A DOMRect-shaped value; accepts the real DOM type or a plain object (for tests). */
export interface RectLike {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

/**
 * Converts a selection's raw `Range.getClientRects()` output into page-relative
 * normalized rects, for later reuse against a page image rendered at a different scale
 * (the OCR fallback's own render, independent of the viewer's current zoom).
 *
 * Filters out zero-width/zero-height "ghost" rects: Chromium emits an extra phantom rect
 * at each line-wrap boundary of a multi-line Range, positioned at the text-layer
 * container's own top-left corner rather than anywhere near the actual text. Including
 * it would corrupt any bounding-box computation downstream (confirmed during the
 * Prototype 1.2B spike — see docs/design-notes.md).
 */
export function computeNormalizedSelectionRects(
  clientRects: readonly RectLike[],
  canvasRect: { left: number; top: number; width: number; height: number },
): NormalizedRect[] {
  if (canvasRect.width <= 0 || canvasRect.height <= 0) return []
  return clientRects
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({
      x0: (r.left - canvasRect.left) / canvasRect.width,
      y0: (r.top - canvasRect.top) / canvasRect.height,
      x1: (r.right - canvasRect.left) / canvasRect.width,
      y1: (r.bottom - canvasRect.top) / canvasRect.height,
    }))
}


