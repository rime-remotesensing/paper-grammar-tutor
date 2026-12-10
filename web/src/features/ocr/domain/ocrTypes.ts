import type { NormalizedRect } from '../../pdf/domain/pdfViewerState'

/** A selection rect (or any rect) in the pixel space of a specific OCR-scale page render. */
export interface PixelRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface OcrPageCacheKey {
  documentToken: string
  pageNumber: number
  scale: number
}

export type { NormalizedRect }
