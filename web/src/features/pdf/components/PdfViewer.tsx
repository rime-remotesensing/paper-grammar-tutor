import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type PointerEvent } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  PDF_DEFAULT_SCALE,
  PDF_MAX_SCALE,
  PDF_MIN_SCALE,
  PDF_SCALE_STEP,
  PDF_SCANNED_CHECK_SAMPLE_PAGES,
  PDF_WASM_URL,
} from '../../../config/settings'
import { hasExtractableText } from '../domain/detectTextLayer'
import {
  computeNormalizedSelectionRects,
  resetForNewDocument,
  sliceBetweenCaretOffsets,
  type PdfSelectionResult,
  type PointerPoint,
} from '../domain/pdfViewerState'
import { normalizePdfSelectionText } from '../utils/pdfTextNormalize'
import { isSameVisualLine, joinTextSegments, type TextSegment } from '../domain/sameLineTextReconstruction'
import { extractPageLines, classifyPageLines, type PageLine, type RawTextItem } from '../domain/pageTextClassifier'
import { buildFilteredFragmentText, buildNuisancePredicate, combineFragments, type SelectionFragment } from '../domain/crossPageSelection'
import {
  closeLayoutDocument,
  registerDocumentWithLayoutService,
  recognizeFormulas,
  resolveSelectionWithLayoutService,
  SelectionResolutionError,
  type SelectionEndpointInput,
} from '../domain/pymupdfLayoutService'
import { createRequestGuard } from '../../ocr/domain/requestGuard'
import { selectCurrentPageByScroll, type PageGeometry } from '../domain/currentPageTracking.ts'
import { computeFitWidthScale, type ZoomMode } from '../domain/fitWidthScale.ts'
import {
  clampPdfViewportHeight,
  computeDefaultPdfViewportHeight,
  readStoredPdfViewportHeight,
  writeStoredPdfViewportHeight,
} from '../domain/pdfViewportHeight.ts'
import { PdfPageView } from './PdfPageView'
import { substituteFormulas } from '../domain/formulaSubstitution'
import { documentWordsOf, loadEnglishDictionary, type HyphenationLexicon } from '../domain/dehyphenation'

/**
 * Prototype 2.4B-R2 item 3-4 (kept through R5B item 29): dev-only (never present in a
 * production build -- `import.meta.env.DEV` is compiled away by Vite) diagnostic trace for
 * the selection-reconstruction pipeline. Exists because R1's fix passed every
 * Node/pdfjs-dist simulation this app has no browser to fully replicate, but FAILED
 * live-browser acceptance -- meaning something about the real browser pipeline diverges
 * from simulation in ways static analysis alone couldn't pin down. Never changes
 * reconstruction behavior; only reports what the existing code actually decided and why.
 */
const TRACE_ENABLED = import.meta.env.DEV

// Prototype 2.5B item 14: user-facing message when the layout service is unreachable or
// erroring generically -- unchanged wording from R8, never names PyMuPDF/the service.
const SERVICE_UNAVAILABLE_MESSAGE = '文の読み取りを確認できませんでした。レイアウトサービスが起動していることを確認してください。'
// Prototype 2.5B item 14/25: distinct message for a selection that resolved to (or crosses)
// content the layout service can't reliably extract -- an equation-number endpoint with no
// recoverable prose, or a suspicious unextractable-glyph gap inside the selected text.
// Deliberately never mentions "equation"/"glyph"/PyMuPDF -- item 14's own example wording.
const UNREADABLE_SYMBOL_MESSAGE = '選択範囲に正確に読み取れない記号が含まれています。'

// Vite resolves this to a hashed asset URL; pdf.js runs its parser/renderer in this
// worker rather than the main thread. Must be set once, before the first getDocument().
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).href

function isTextNodeInsideAnyTextLayer(node: Node | null): node is Text {
  if (node === null || node.nodeType !== Node.TEXT_NODE) return false
  const el = node.parentElement
  return el !== null && el.closest('.textLayer') !== null
}

/** Walks up from `node` to the nearest `[data-page-number]` ancestor (each PdfPageView's own
 * wrapper) and returns its page number, or null if `node` isn't inside any rendered page. */
function pageNumberOfNode(node: Node): number | null {
  const el = node instanceof Element ? node : node.parentElement
  const container = el?.closest('[data-page-number]')
  const attr = container?.getAttribute('data-page-number')
  return attr ? Number(attr) : null
}

function pageContainerOf(pageNumber: number, root: HTMLElement): HTMLElement | null {
  return root.querySelector(`[data-page-number="${pageNumber}"]`)
}

function textLayerOf(pageContainer: Element): HTMLElement | null {
  return pageContainer.querySelector('.textLayer')
}

/** Viewport rect of the character `node.data[i]`, or null when it renders nothing. */
function charRect(node: Text, i: number): DOMRect | null {
  if (i < 0 || i >= node.data.length) return null
  const r = document.createRange()
  r.setStart(node, i)
  r.setEnd(node, i + 1)
  const rect = r.getBoundingClientRect()
  return rect.width > 0 || rect.height > 0 ? rect : null
}

/**
 * Phase 6.1 — the caret on the pointer's side of every character of its visual line.
 * `caretPositionFromPoint` can stop one glyph short when the pointer is just past the last glyph
 * of a line or span (the final "." of "layers)." was dropped at some zoom levels): the caret is
 * moved over following characters of the same line whose centre lies left of the pointer, and
 * back over preceding ones whose centre lies right of it. Text nodes of the same line are
 * followed through the text layer's own order.
 */
function snapCaretToPoint(caret: { node: Text; offset: number }, point: PointerPoint, layer: HTMLElement): { node: Text; offset: number } {
  const onLine = (rect: DOMRect | null) => rect !== null && rect.top - 2 <= point.y && point.y <= rect.bottom + 2
  const nodes: Text[] = []
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  let k = nodes.indexOf(caret.node)
  if (k < 0) return caret
  let { node, offset } = caret
  // forward: characters at / after the caret whose centre is left of the pointer
  for (;;) {
    if (offset >= node.data.length) {
      const next = nodes[k + 1]
      if (!next || !onLine(charRect(next, 0))) break
      k += 1
      node = next
      offset = 0
      continue
    }
    const rect = charRect(node, offset)
    if (!onLine(rect) || rect!.left + rect!.width / 2 >= point.x) break
    offset += 1
  }
  if (offset !== caret.offset || node !== caret.node) return { node, offset }
  // backward: characters before the caret whose centre is right of the pointer
  for (;;) {
    if (offset === 0) break
    const rect = charRect(node, offset - 1)
    if (!onLine(rect) || rect!.left + rect!.width / 2 <= point.x) break
    offset -= 1
  }
  return { node, offset }
}

/** The text position nearest to `point` on its own visual line, within `maxDistancePx`: the end of
 * a text node ending left of the point, or the start of one beginning right of it. Used when the
 * browser reports no text position for the point (past the last glyph of a line: an element and a
 * child index that, with pdf.js's absolutely positioned spans, does not follow screen position). */
function caretNearestOnLine(point: PointerPoint, layer: Element, maxDistancePx = 20): { node: Text; offset: number } | null {
  let best: { node: Text; offset: number; d: number } | null = null
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text
    if (t.data.length === 0) continue
    const first = charRect(t, 0)
    const last = charRect(t, t.data.length - 1)
    if (!first || !last || last.top - 2 > point.y || point.y > last.bottom + 2) continue
    const candidates: Array<[number, number]> = []
    if (last.right <= point.x) candidates.push([t.data.length, point.x - last.right])
    if (first.left >= point.x) candidates.push([0, first.left - point.x])
    if (first.left < point.x && point.x < last.right) {
      // inside the node: the side of the character under the point that the point is nearer to
      for (let i = 0; i < t.data.length; i++) {
        const r = charRect(t, i)
        if (r && r.left <= point.x && point.x <= r.right) { candidates.push([point.x >= r.left + r.width / 2 ? i + 1 : i, 0]); break }
      }
    }
    for (const [offset, d] of candidates) if (d <= maxDistancePx && (!best || d < best.d)) best = { node: t, offset, d }
  }
  return best ? { node: best.node, offset: best.offset } : null
}

function resolveCaretAtExactPoint(point: PointerPoint, layer: HTMLElement | null): { node: Text; offset: number } | null {
  let node: Node | null = null
  let offset = 0
  if (typeof document.caretPositionFromPoint === 'function') {
    const pos = document.caretPositionFromPoint(point.x, point.y)
    if (pos) {
      node = pos.offsetNode
      offset = pos.offset
    }
  } else if (typeof document.caretRangeFromPoint === 'function') {
    const range = document.caretRangeFromPoint(point.x, point.y)
    if (range) {
      node = range.startContainer
      offset = range.startOffset
    }
  }
  // Phase 6.1: just past the last glyph of a line the browser reports an element and a child
  // index instead of a text position (formerly no caret at all, and the line's last character
  // could be lost): take the nearest text position on the pointer's own line
  if (node !== null && node.nodeType === Node.ELEMENT_NODE && (node as Element).closest('.textLayer')) {
    const between = caretNearestOnLine(point, (node as Element).closest('.textLayer')!)
    if (between) ({ node, offset } = between)
  }
  if (!isTextNodeInsideAnyTextLayer(node) || (layer && !layer.contains(node))) return null
  const textLayer = layer ?? node.parentElement?.closest<HTMLElement>(".textLayer") ?? null
  return textLayer ? snapCaretToPoint({ node, offset }, point, textLayer) : { node, offset }
}

type Caret = { node: Text; offset: number }

/**
 * Phase 6.1 — reading order of two selection boundaries: page number across pages, the text
 * layer's own DOM order within a page. pdf.js appends the text layer in the PDF's content order,
 * which is the reading order of a multi-column page (left column, then right column); a viewport
 * Y comparison (the former rule) put a right-column point above a left-column point first and
 * collapsed every left-to-right-column drag.
 */
function isCaretBefore(a: Caret, b: Caret): boolean {
  const pa = pageNumberOfNode(a.node)
  const pb = pageNumberOfNode(b.node)
  if (pa !== null && pb !== null && pa !== pb) return pa < pb
  if (a.node === b.node) return a.offset <= b.offset
  return (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

/**
 * Resolves the precise text-node caret at a viewport point (Prototype 1.1) — used to
 * rebuild a selection from scratch when the native Selection object has landed outside any
 * text node. Unchanged from Prototype 2.4A except `layer` narrows the search to one
 * specific page's text layer (determined by the caller from the point's own page first),
 * rather than assuming a single always-mounted layer.
 */
function resolveCaretInLayer(point: PointerPoint, layer: HTMLElement | null): { node: Text; offset: number } | null {
  const direct = resolveCaretAtExactPoint(point, layer)
  if (direct) return direct
  const maxNudgePx = 40
  const stepPx = 4
  for (let r = stepPx; r <= maxNudgePx; r += stepPx) {
    const candidates: PointerPoint[] = [
      { x: point.x - r, y: point.y },
      { x: point.x + r, y: point.y },
      { x: point.x, y: point.y - r },
      { x: point.x, y: point.y + r },
    ]
    for (const candidate of candidates) {
      const resolved = resolveCaretAtExactPoint(candidate, layer)
      if (resolved) return resolved
    }
  }
  return null
}

/** Prototype 2.4B-R1 item 12/13 (extended R8 item 12/13): converts a selection boundary
 * (text node + offset) to its normalized (0-1) page-local point, in the same convention
 * `services/pymupdf_layout` uses for its own bbox normalization (top-down Y, left-origin X)
 * -- verified numerically identical in Prototype 2.4B-R7. A zero-width Range's
 * `getClientRects()` gives a caret-height rect at the exact boundary in every browser this
 * app targets; the parent element's own rect is used as a fallback only if that ever comes
 * back empty. */
function normalizedPointOfBoundary(node: Node, offset: number, canvasRect: DOMRect): { x: number; y: number } {
  const pointRange = document.createRange()
  pointRange.setStart(node, offset)
  pointRange.setEnd(node, offset)
  let rect: DOMRect | undefined = pointRange.getClientRects()[0]
  if (!rect) {
    const el = node instanceof Element ? node : node.parentElement
    rect = el?.getBoundingClientRect()
  }
  if (!rect || canvasRect.height === 0 || canvasRect.width === 0) return { x: 0, y: 0 }
  const centerY = (rect.top + rect.bottom) / 2
  return {
    x: (rect.left - canvasRect.left) / canvasRect.width,
    y: (centerY - canvasRect.top) / canvasRect.height,
  }
}

/** Prototype 2.6G2.5A: a text node's own geometry (its pdf.js-rendered parent `<span>`'s
 * bounding box, in CSS pixels) plus a representative font-size measure -- the sole input
 * `joinTextSegments` needs to decide whether a gap between two adjacent DOM segments is a
 * genuine word boundary. Falls back to the rect's own height when computed font-size isn't
 * available (e.g. in a non-browser test environment), never a fixed pixel guess.
 * Prototype 2.6G2.8D1: also includes `top`/`bottom` -- unused by `joinTextSegments` itself,
 * but `extractWithinLine`'s own geometric same-line check (`isSameVisualLine`) needs a
 * segment's vertical extent, and this is the one place in this file that already reads a
 * text node's rect, so it is exposed here rather than duplicating the DOM read elsewhere. */
function segmentGeometry(node: Text): { left: number; right: number; top: number; bottom: number; fontSize: number } {
  const el = node.parentElement
  const rect = el?.getBoundingClientRect()
  if (!rect) return { left: 0, right: 0, top: 0, bottom: 0, fontSize: 0 }
  const computed = el && typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).fontSize) : NaN
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    fontSize: Number.isFinite(computed) && computed > 0 ? computed : rect.height,
  }
}

/**
 * Prototype 2.6G2.5A item 4: reconstructs the text of a Range from its own intersected DOM
 * text nodes' geometry, rather than trusting `Range.toString()` (which concatenates text-node
 * data with no separator at all between adjacent nodes/spans, exactly the same failure mode
 * `extractWithinLine` below already has to defend against), walking the text nodes the range
 * intersects (`range.intersectsNode`). Returns '' if the range
 * doesn't intersect any text node in `layer` (caller falls back to `range.toString()` then --
 * never worse than the pre-2.6G2.5A behavior).
 */
function reconstructRangeText(range: Range, layer: HTMLElement): string {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  const segments: TextSegment[] = []
  let node = walker.nextNode()
  while (node) {
    if (range.intersectsNode(node)) {
      const text = node.textContent ?? ''
      const localStart = node === range.startContainer ? range.startOffset : 0
      const localEnd = node === range.endContainer ? range.endOffset : text.length
      const slice = sliceBetweenCaretOffsets(text, localStart, localEnd)
      if (slice.length > 0) segments.push({ text: slice, ...segmentGeometry(node as Text) })
    }
    node = walker.nextNode()
  }
  return joinTextSegments(segments)
}

/**
 * Prototype 2.4B-R1 item 22: "最初と最後のline/spanだけはnative selection offsetを使用" — the
 * ONLY place this file still trusts native DOM Range membership is for extracting the exact
 * partial text of the single line the user's click point landed on. pdf.js's TextLayer
 * inserts a real `<br>` element at every `hasEOL` boundary (confirmed against the actual
 * pdfjs-dist build), so "the rest of this one line" can be found by walking the text layer's
 * flat node sequence from the click point until the nearest `<br>` in the requested
 * direction — a small, local DOM operation, not a page-wide sweep. Every other included
 * line in a multi-page/multi-column selection comes from the geometric line model's own
 * text instead (never from this function or from DOM traversal).
 *
 * Prototype 2.6G2.8D1 root-cause fix: the `<br>` check alone is not reliable. Live-traced
 * (2.6G2.8C) real failure: an italic variable ("k") with literally no DOM text-node
 * representation at all also left pdf.js without a `<br>` at that visual line's true end (its
 * own internal text-item merging saw no boundary there), so the DOM walk silently continued
 * onto the NEXT visual line's own text nodes -- producing a boundary string that already
 * contained two lines' worth of text with the missing glyph's position simply skipped. Now
 * ALSO checks each candidate segment's own rendered geometry against the starting segment's
 * (`isSameVisualLine`, sameLineTextReconstruction.ts) and stops the walk the moment a
 * candidate fails that check, exactly like hitting a `<br>` -- independent of which glyph (if
 * any) is missing, so this generalizes to α/β/x/T/R²/any other extraction-invisible glyph,
 * never a special case for "k".
 */
function extractWithinLine(layer: HTMLElement, node: Text, offset: number, direction: 'forward' | 'backward'): string {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
      if (n.nodeType === Node.ELEMENT_NODE && (n as Element).tagName === 'BR') return NodeFilter.FILTER_ACCEPT
      return NodeFilter.FILTER_SKIP
    },
  })
  const flatNodes: Node[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) flatNodes.push(n)
  const nodeIndex = flatNodes.indexOf(node)
  if (nodeIndex === -1) return node.textContent ?? ''

  const lineReference = segmentGeometry(node)

  if (direction === 'forward') {
    const nodeText = node.textContent ?? ''
    const firstText = sliceBetweenCaretOffsets(nodeText, offset, nodeText.length)
    const segments: TextSegment[] = [{ text: firstText, ...lineReference }]
    for (let i = nodeIndex + 1; i < flatNodes.length; i++) {
      const cur = flatNodes[i]
      if (cur.nodeType === Node.ELEMENT_NODE) break
      const geometry = segmentGeometry(cur as Text)
      if (!isSameVisualLine(lineReference, geometry)) break
      segments.push({ text: cur.textContent ?? '', ...geometry })
    }
    return joinTextSegments(segments)
  }
  const segments: TextSegment[] = []
  for (let i = nodeIndex - 1; i >= 0; i--) {
    const cur = flatNodes[i]
    if (cur.nodeType === Node.ELEMENT_NODE) break
    const geometry = segmentGeometry(cur as Text)
    if (!isSameVisualLine(lineReference, geometry)) break
    segments.unshift({ text: cur.textContent ?? '', ...geometry })
  }
  segments.push({ text: sliceBetweenCaretOffsets(node.textContent ?? '', 0, offset), ...lineReference })
  return joinTextSegments(segments)
}

/**
 * Phase 6.1 — the evidence for resolving line-end hyphens of this document (dehyphenation.ts):
 * every word printed inside a line on any page, plus the English word list. Built once per
 * document in the background; a selection waits for it at most LEXICON_WAIT_MS and otherwise
 * falls back to the pre-6.1 joining rule.
 */
async function buildHyphenationLexicon(pdf: PDFDocumentProxy): Promise<HyphenationLexicon> {
  const dictionary = loadEnglishDictionary()
  const lines: string[] = []
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent()
    let current = ''
    for (const item of content.items) {
      if (!('str' in item)) continue
      current += item.str
      if (item.hasEOL) { lines.push(current); current = '' }
    }
    if (current) lines.push(current)
  }
  return { documentWords: documentWordsOf(lines), dictionary: await dictionary }
}

const LEXICON_WAIT_MS = 3000

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

interface PdfViewerProps {
  /** Prototype 2.4B: always one fragment per touched page (length 1 for an ordinary
   * same-page — including cross-column, item 24-26 — selection; length > 1 only when the
   * drag genuinely crosses a page boundary). The host app combines them (crossPageSelection.ts,
   * unchanged from 2.4A) — this file never joins text itself. */
  /** Phase 6.1: `combinedText` is the fragments joined with this document's hyphenation
   * lexicon (the host app's own `combineFragments` has no lexicon). */
  onSelection: (fragments: SelectionFragment[], combinedText?: string) => void
  /** Fired once, synchronously, whenever the user picks a (new) PDF file — before it's read or parsed — so the host app can clear any selection/analysis state tied to the previous document. */
  onDocumentChange: () => void
  /** Prototype 2.4B-R8 item 37: fired when a cross-block/cross-page selection could not be
   * resolved (the local PyMuPDF layout service is unreachable, or returned an error) --
   * never a silent fallback to the retired custom heuristic (item 6/38). Same-block
   * selections are unaffected and never trigger this, since they don't depend on the
   * service at all. */
  onSelectionFailed?: (message: string) => void
  /** Fired whenever the page nearest the viewport center changes (IntersectionObserver-driven, item 16), for the page indicator. */
  /** Optional: most consumers don't need this now that the page indicator is
   * self-contained in this component's own toolbar (item 16/17). */
  onPageChange?: (pageNumber: number, numPages: number) => void
}

export interface PdfViewerHandle {
  /** Renders `pageNumber` to a detached canvas at `scale`, independent of the viewer's
   * current on-screen zoom. Throws if no document is loaded or the page fails to render;
   * callers are expected to catch (see the OCR fallback's error handling). */
  renderPageForOcr(pageNumber: number, scale: number): Promise<HTMLCanvasElement>
  /** Synchronous, authoritative current-page (viewport-center) / total pages. */
  getPageInfo(): { pageNumber: number; numPages: number }
  /** Returns `pageNumber`'s text lines (cached per page for the lifetime of the current
   * document — item 21/55/66: never scans the whole document eagerly, only the specific
   * pages the marginal-text classifier actually asks for). */
  getPageLines(pageNumber: number): Promise<PageLine[]>
}

const NEIGHBOR_RANGE = 3

export const PdfViewer = forwardRef<PdfViewerHandle, PdfViewerProps>(function PdfViewer(
  { onSelection, onDocumentChange, onSelectionFailed, onPageChange },
  ref,
) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [scale, setScale] = useState(PDF_DEFAULT_SCALE)
  const [status, setStatus] = useState<LoadStatus>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  // the open document's file name, shown in the toolbar
  const [fileName, setFileName] = useState<string | null>(null)
  const fileInputId = useId()
  // Phase 6.2: shown while the formulas of a selection are being recognised
  const [formulaStatus, setFormulaStatus] = useState<string | null>(null)
  const [currentPageNumber, setCurrentPageNumber] = useState(1)
  // First page's own measured size, reused as every other page's placeholder estimate
  // (item 9's continuous layout needs SOME height before a page has been lazily rendered;
  // academic PDFs are overwhelmingly one uniform page size, so this avoids fetching every
  // page's real geometry up front just for placeholder sizing -- item 68).
  const [estimatedPageSize, setEstimatedPageSize] = useState({ width: 600, height: 800 })
  // Prototype 2.6G2.7C part B: a newly-loaded PDF defaults to FIT_WIDTH (scale derived from
  // the pane's own measured width) instead of a fixed default the user has to zoom out/in
  // from by hand every time. Switches to MANUAL the moment the user clicks 縮小/拡大, and
  // stays MANUAL across ordinary resizes until 幅に合わせる is clicked again.
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-width')
  const zoomModeRef = useRef<ZoomMode>('fit-width')
  useEffect(() => {
    zoomModeRef.current = zoomMode
  }, [zoomMode])
  // The current document's first page viewport at scale 1 -- the fixed reference fit-width
  // is computed against; independent of whatever `scale` happens to be right now.
  const basePageSizeRef = useRef<{ width: number; height: number } | null>(null)

  const pageLinesCacheRef = useRef<Map<number, Promise<PageLine[]>>>(new Map())
  // `.pdf-scroll-container` (this ref) is a plain flex column with NO overflow of its own --
  // it exists purely as the page-content wrapper the mouse-selection code queries
  // (pageContainerOf/.closest('[data-page-number]')/etc.), which only need DOM-tree lookups,
  // never scroll-position math, so this ref is fine for that purpose. The element that
  // ACTUALLY scrolls is its parent, `.pdf-canvas-area` (`overflow: auto`, own `height` now
  // user-adjustable -- see the `viewportHeight` state below, Prototype 2.6G2.10) -- see
  // `scrollViewportRef` below, which every current-page/fit-width geometry
  // read must use instead (Prototype 2.6G2.7D root-cause fix; see the doc comment on
  // `recomputeCurrentPage`).
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const scrollViewportRef = useRef<HTMLDivElement>(null)
  const dragStartPointRef = useRef<PointerPoint | null>(null)
  // Phase 6.1: the drag's start as a DOM caret, resolved at mousedown. The start POINT is in
  // viewport coordinates, which no longer address the same text once the PDF scrolled during
  // the drag (every cross-page selection, every auto-scroll): resolving it at mouseup picked
  // whatever text had scrolled under it.
  const dragStartCaretRef = useRef<{ exact: Caret | null; near: Caret | null } | null>(null)
  const dragActiveRef = useRef(false)
  const lexiconPromiseRef = useRef<Promise<HyphenationLexicon> | null>(null)
  /** The current document's hyphenation lexicon, or null when it is not ready in time. */
  const awaitLexicon = useCallback(async (): Promise<HyphenationLexicon | null> => {
    const pending = lexiconPromiseRef.current
    if (!pending) return null
    return Promise.race([pending.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), LEXICON_WAIT_MS))])
  }, [])

  // Prototype 2.6G2.10 -- user-adjustable PDF viewport height. `.pdf-canvas-area`'s own
  // `height` (never `max-height`, and never the PDF's own zoom/render scale -- unrelated to
  // `scale`/`applyFitWidthScale` above, which are WIDTH-driven only) now comes from this
  // state instead of a fixed CSS vh value, dragged via `.pdf-viewport-resize-handle` below.
  // Persisted so the user's chosen height survives reload; re-clamped (never re-persisted)
  // on every read so a value saved on a larger monitor stays usable after moving to a
  // smaller one. The existing ResizeObserver on `scrollViewportRef` (further below) already
  // re-measures current-page/fit-width on ANY box-size change, including height alone, so
  // dragging this handle needs no separate wiring into that logic at all.
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined'
      ? readStoredPdfViewportHeight(window.innerHeight, undefined, window.innerWidth)
      : readStoredPdfViewportHeight(800),
  )
  const viewportHeightRef = useRef(viewportHeight)
  useEffect(() => {
    viewportHeightRef.current = viewportHeight
  }, [viewportHeight])
  // Re-clamp (only, never re-persist) the live height if the window itself shrinks enough
  // that the current value would exceed the new max -- e.g. un-maximizing the browser
  // window. A user who never explicitly resizes keeps their exact stored/default height on
  // an unchanged or growing window.
  useEffect(() => {
    const handleWindowResize = () => {
      setViewportHeight((current) => clampPdfViewportHeight(current, window.innerHeight))
    }
    window.addEventListener('resize', handleWindowResize)
    return () => window.removeEventListener('resize', handleWindowResize)
  }, [])
  const viewportResizeDragRef = useRef<{ startY: number; startHeight: number } | null>(null)
  const handleViewportResizePointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    viewportResizeDragRef.current = { startY: e.clientY, startHeight: viewportHeightRef.current }
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [])
  const handleViewportResizePointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const dragState = viewportResizeDragRef.current
    if (!dragState) return
    const delta = e.clientY - dragState.startY
    setViewportHeight(clampPdfViewportHeight(dragState.startHeight + delta, window.innerHeight))
  }, [])
  const handleViewportResizePointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (!viewportResizeDragRef.current) return
    viewportResizeDragRef.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
    writeStoredPdfViewportHeight(viewportHeightRef.current)
  }, [])
  const handleViewportResizeDoubleClick = useCallback(() => {
    const next = computeDefaultPdfViewportHeight(window.innerHeight, window.innerWidth)
    setViewportHeight(next)
    writeStoredPdfViewportHeight(next)
  }, [])

  const docRef = useRef<PDFDocumentProxy | null>(null)
  useEffect(() => {
    docRef.current = doc
  }, [doc])

  // Prototype 2.4B-R8: the PyMuPDF layout service's own document identity for the
  // currently-loaded PDF (item 14/16) -- a Promise, not a plain value, so `handleMouseUp`
  // can safely await it even if a selection happens before registration has resolved.
  // `null` (after resolving) means registration failed; every cross-block selection on
  // this document will explicitly fail (item 6/38: never a silent fallback) until a new
  // document is opened. Cleared and re-registered on every file change (item 55); the
  // previous document is explicitly closed server-side, never left registered forever.
  const documentIdPromiseRef = useRef<Promise<{ documentId: string; numPages: number } | null> | null>(null)
  const currentDocumentIdRef = useRef<string | null>(null)
  const layoutRequestGuardRef = useRef(createRequestGuard())

  useEffect(() => {
    // Item 55: release the layout service's document handle on unmount, same as an
    // explicit file change.
    return () => {
      const id = currentDocumentIdRef.current
      if (id) void closeLayoutDocument(id)
    }
  }, [])

  const getPageLinesImpl = useCallback((targetPageNumber: number): Promise<PageLine[]> => {
    const cached = pageLinesCacheRef.current.get(targetPageNumber)
    if (cached) return cached
    const currentDoc = docRef.current
    if (!currentDoc) return Promise.resolve([])
    const promise = (async () => {
      const page = await currentDoc.getPage(targetPageNumber)
      const textContent = await page.getTextContent()
      const [x0, y0, x1, y1] = page.view
      const pageHeight = y1 - y0
      const pageWidth = x1 - x0
      // pdf.js's TextItem has far more fields than RawTextItem needs; the runtime check
      // narrows out TextMarkedContent (which never has `str`), and the remainder is an
      // accurate, deliberate cast -- every field RawTextItem reads genuinely exists on the
      // real TextItem objects that survive this filter (see PdfViewer's prior version).
      const items = textContent.items.filter((it) => 'str' in it).map((it) => it as unknown as RawTextItem)
      return extractPageLines(items, pageHeight, pageWidth)
    })()
    pageLinesCacheRef.current.set(targetPageNumber, promise)
    return promise
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      async renderPageForOcr(pageNumber, ocrScale) {
        const currentDoc = docRef.current
        if (!currentDoc) throw new Error('PDFが読み込まれていません。')
        const page = await currentDoc.getPage(pageNumber)
        const viewport = page.getViewport({ scale: ocrScale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('canvasを初期化できませんでした。')
        await page.render({ canvas, canvasContext: ctx, viewport }).promise
        return canvas
      },
      getPageInfo() {
        return { pageNumber: currentPageNumber, numPages }
      },
      getPageLines: getPageLinesImpl,
    }),
    [currentPageNumber, numPages, getPageLinesImpl],
  )

  const handleFileChange = useCallback(
    async (file: File) => {
      onDocumentChange()
      setFileName(file.name)
      setDoc(null)
      setNumPages(0)
      const initial = resetForNewDocument()
      setScale(initial.scale)
      setCurrentPageNumber(1)
      setErrorMessage(null)
      setStatus('loading')
      pageLinesCacheRef.current = new Map()
      lexiconPromiseRef.current = null
      // B2: every newly-loaded document starts in FIT_WIDTH -- never carries over a
      // previous document's MANUAL choice.
      setZoomMode('fit-width')
      zoomModeRef.current = 'fit-width'
      basePageSizeRef.current = null

      // Item 55: release the previous document's layout-service handle before registering
      // the new one -- never left registered indefinitely across a file change.
      const previousDocumentId = currentDocumentIdRef.current
      currentDocumentIdRef.current = null
      if (previousDocumentId) void closeLayoutDocument(previousDocumentId)

      try {
        const data = await file.arrayBuffer()

        // Item 14/16: register the SAME bytes with the local PyMuPDF layout service,
        // in parallel with pdf.js's own load below -- File.arrayBuffer() re-reads the
        // source Blob on each call rather than consuming/transferring it, so this is safe
        // to call a second time independently of the `data` passed to pdf.js. Selections
        // made before this resolves simply await it (see handleMouseUp); the PDF becomes
        // visible/selectable well before registration typically finishes.
        documentIdPromiseRef.current = (async () => {
          const registerBytes = await file.arrayBuffer()
          const result = await registerDocumentWithLayoutService(registerBytes)
          currentDocumentIdRef.current = result?.documentId ?? null
          return result
        })()

        const pdf = await pdfjsLib.getDocument({ data, wasmUrl: PDF_WASM_URL }).promise

        const sampleCount = Math.min(PDF_SCANNED_CHECK_SAMPLE_PAGES, pdf.numPages)
        const sampleLengths: number[] = []
        for (let i = 1; i <= sampleCount; i++) {
          const page = await pdf.getPage(i)
          const textContent = await page.getTextContent()
          const length = textContent.items.reduce((sum, item) => sum + ('str' in item ? item.str.length : 0), 0)
          sampleLengths.push(length)
        }

        if (!hasExtractableText(sampleLengths)) {
          setStatus('error')
          setErrorMessage('このPDFからテキストを取得できません。スキャンした画像だけのPDFには対応していません。')
          return
        }

        const firstPage = await pdf.getPage(1)
        const firstViewport = firstPage.getViewport({ scale: initial.scale })
        setEstimatedPageSize({ width: firstViewport.width, height: firstViewport.height })
        // B1: the fixed scale-1 reference `computeFitWidthScale` measures fit against --
        // independent of `initial.scale`, which is only a provisional placeholder size until
        // the fit-width effect (below) measures the actual pane width and corrects it.
        const baseViewport = firstPage.getViewport({ scale: 1 })
        basePageSizeRef.current = { width: baseViewport.width, height: baseViewport.height }

        setDoc(pdf)
        lexiconPromiseRef.current = buildHyphenationLexicon(pdf)
        setNumPages(pdf.numPages)
        setStatus('ready')
      } catch (err) {
        setStatus('error')
        setErrorMessage(err instanceof Error ? `PDFを開けませんでした: ${err.message}` : 'PDFを開けませんでした。')
      }
    },
    [onDocumentChange],
  )

  // Prototype 2.6G2.7D root cause: `recomputeCurrentPage`/`applyFitWidthScale`/the scroll
  // listener had been reading scrollTop/clientHeight/clientWidth from `scrollContainerRef`
  // (`.pdf-scroll-container`) in every prior attempt (2.7A/B/C) -- but that element has NO
  // `overflow` of its own (confirmed in App.css: only `.pdf-canvas-area`, its PARENT, has
  // `overflow: auto`). A non-scrolling element's `scrollTop` is always 0 by construction (a
  // browser only tracks scroll offset for an element that actually clips its content), and
  // its `clientHeight` equals its own full un-clipped content height -- the sum of every
  // page's height, not the visible ~75vh window. This made `viewportCenter = scrollTop +
  // clientHeight/2` a CONSTANT equal to roughly half the entire document's height, regardless
  // of actual scroll position -- for a uniform 29-page document that constant lands almost
  // exactly on page 14-15, exactly matching the live "stuck near the middle page" symptom
  // seen across all three prior attempts. The `'scroll'` event itself also never fires on a
  // non-scrolling element, so nothing ever corrected it. (The same wrong-root mistake, on
  // this same element, is also why 2.7A/B's IntersectionObserver-based versions failed: an IO
  // `root` with no clipping of its own children reports every target as always-intersecting.)
  // `scrollViewportRef` (`.pdf-canvas-area`) is the actual scrolling ancestor and is now the
  // sole source for every scroll/viewport measurement below; `scrollContainerRef` remains the
  // content wrapper used only for DOM-tree lookups elsewhere in this file (mouse selection),
  // which never needed scroll-position math and are unaffected by this fix.
  const recomputeCurrentPage = useCallback(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    const viewportRect = viewport.getBoundingClientRect()
    const pages: PageGeometry[] = []
    for (const el of viewport.querySelectorAll<HTMLElement>('[data-page-number]')) {
      const attr = el.getAttribute('data-page-number')
      if (!attr) continue
      const rect = el.getBoundingClientRect()
      pages.push({
        pageNumber: Number(attr),
        // Content-coordinate top, directly comparable to `scrollTop` regardless of current
        // scroll position -- A5: never a cached viewport rect.
        offsetTop: rect.top - viewportRect.top + viewport.scrollTop,
        offsetHeight: rect.height,
      })
    }
    const selected = selectCurrentPageByScroll(pages, viewport.scrollTop, viewport.clientHeight)
    if (selected !== null) setCurrentPageNumber(selected)
  }, [])

  // B1-B3: recomputes and applies the FIT_WIDTH scale from the pane's current measured width
  // and the document's own scale-1 base page width -- never a magic fixed percentage. A no-op
  // whenever zoom mode is MANUAL (unless `force`, used by the 幅に合わせる button itself) --
  // B4: an ordinary container resize must never silently override a manual zoom choice.
  const applyFitWidthScale = useCallback((force = false) => {
    if (!force && zoomModeRef.current !== 'fit-width') return
    const viewport = scrollViewportRef.current
    const baseSize = basePageSizeRef.current
    if (!viewport || !baseSize) return
    const fitScale = computeFitWidthScale(viewport.clientWidth, baseSize.width, PDF_MIN_SCALE, PDF_MAX_SCALE)
    setScale(fitScale)
    setEstimatedPageSize({ width: baseSize.width * fitScale, height: baseSize.height * fitScale })
  }, [])

  // A2/A3: scroll-driven, requestAnimationFrame-throttled (at most one pending measurement
  // per frame, never uncontrolled per-scroll-event work) recomputation, plus a ResizeObserver
  // on the actual scrolling viewport so a layout-mode switch, window resize, or auto-layout
  // transition also re-measures (A8) -- and, while in FIT_WIDTH mode, also re-fits the scale
  // (B3). Re-created (and cleanly torn down first) whenever a new document loads (A5/A9: no
  // stale observer/listener can survive into a new document).
  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport || status !== 'ready') return

    let rafId: number | null = null
    const scheduleRecompute = (alsoRefit: boolean) => {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        if (alsoRefit) applyFitWidthScale()
        recomputeCurrentPage()
      })
    }

    // A6: run once immediately after this document's page wrappers have their first layout
    // (this effect runs after commit, i.e. after the DOM has the real wrapper boxes) --
    // establishes fit-width scale and confirms page 1 as current without waiting for a
    // scroll/resize event.
    scheduleRecompute(true)

    const handleScroll = () => scheduleRecompute(false)
    viewport.addEventListener('scroll', handleScroll, { passive: true })

    const resizeObserver = new ResizeObserver(() => scheduleRecompute(true))
    resizeObserver.observe(viewport)

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      viewport.removeEventListener('scroll', handleScroll)
      resizeObserver.disconnect()
    }
  }, [status, numPages, applyFitWidthScale, recomputeCurrentPage])

  // A8/B8: a zoom-mode change (manual 縮小/拡大, or 幅に合わせる) changes every page's
  // rendered geometry once PdfPageView re-renders at the new scale -- re-measure current page
  // afterward, on the next frame (after the DOM has committed the resulting layout).
  useEffect(() => {
    if (status !== 'ready') return
    const raf = requestAnimationFrame(() => recomputeCurrentPage())
    return () => cancelAnimationFrame(raf)
  }, [scale, status, recomputeCurrentPage])

  useEffect(() => {
    if (doc) onPageChange?.(currentPageNumber, numPages)
  }, [doc, currentPageNumber, numPages, onPageChange])

  const handleMeasured = useCallback((_pageNumber: number, _width: number, _height: number) => {
    // Reserved for a future per-page geometry cache; PdfPageView already keeps its own
    // measured size for its own placeholder, so there is nothing else to do here today.
  }, [])

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    const point = { x: e.clientX, y: e.clientY }
    dragStartPointRef.current = point
    dragActiveRef.current = true
    const pageEl = document.elementFromPoint(point.x, point.y)?.closest('[data-page-number]') ?? null
    const layer = pageEl ? textLayerOf(pageEl) : null
    dragStartCaretRef.current = { exact: resolveCaretAtExactPoint(point, layer), near: resolveCaretInLayer(point, layer) }
  }, [])

  const handleMouseUp = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const selection = window.getSelection()
      if (!selection) return
      const scrollContainer = scrollContainerRef.current
      if (!scrollContainer) return
      // Phase 6.1: a drag that starts in the blank just past a line's end starts no native
      // selection at all (collapsed), although both ends are known: the start caret resolved at
      // mousedown, the end from the release point. Such a drag is rebuilt from the carets below;
      // a plain click (no movement) stays ignored.
      const start0 = dragStartPointRef.current
      const moved = start0 !== null && Math.hypot(e.clientX - start0.x, e.clientY - start0.y) > 4
      if (selection.isCollapsed && !(moved && dragStartCaretRef.current?.near)) return

      const selectionLooksValid =
        !selection.isCollapsed && isTextNodeInsideAnyTextLayer(selection.anchorNode) && isTextNodeInsideAnyTextLayer(selection.focusNode)

      let range: Range
      const pointerStart = dragStartPointRef.current
      const pointerEnd: PointerPoint = { x: e.clientX, y: e.clientY }
      const pointerEndPageEl = document.elementFromPoint(pointerEnd.x, pointerEnd.y)?.closest('[data-page-number]') ?? null
      // the start caret was resolved at mousedown (scroll-proof); a node pdf.js has since
      // re-rendered (zoom) is no longer usable
      const startCarets = dragStartCaretRef.current
      const usable = (c: Caret | null | undefined) => (c && c.node.isConnected ? c : null)
      const exactStartCaret = usable(startCarets?.exact)
      const exactEndCaret = resolveCaretAtExactPoint(pointerEnd, pointerEndPageEl ? textLayerOf(pointerEndPageEl) : null)
      if (TRACE_ENABLED) {
        const show = (c: Caret | null) => (c ? { text: c.node.data.slice(Math.max(0, c.offset - 12), c.offset) + '|' + c.node.data.slice(c.offset, c.offset + 6), page: pageNumberOfNode(c.node) } : null)
        console.log('[PGT-TRACE] carets:', JSON.stringify({ start: show(exactStartCaret), end: show(exactEndCaret), endPoint: pointerEnd, endPageFound: pointerEndPageEl !== null, nativeCollapsed: selection.isCollapsed }))
      }

      // Browser drag selection can snap the native focus one glyph beyond the pointer
      // (the real Springer case visually ended after "2022)." but Range.endOffset included
      // the next sentence's "I"). Prefer exact pointer carets when both exist. DOM Range
      // end offsets are half-open, so the caret after the period excludes that next glyph.
      if (pointerStart && exactStartCaret && exactEndCaret) {
        const startIsFirst = isCaretBefore(exactStartCaret, exactEndCaret)
        const [from, to] = startIsFirst ? [exactStartCaret, exactEndCaret] : [exactEndCaret, exactStartCaret]
        const precise = document.createRange()
        precise.setStart(from.node, from.offset)
        precise.setEnd(to.node, to.offset)
        if (precise.collapsed) return
        selection.removeAllRanges()
        selection.addRange(precise)
        range = precise
      } else if (selectionLooksValid) {
        range = selection.getRangeAt(0)
      } else {
        // Prototype 1.1/2.4A: pdf.js's absolutely-positioned line spans can make native
        // hit-testing land outside any text node when a drag passes through the gap
        // between two lines. Rebuild the range from the actual pointer positions instead.
        const start = pointerStart
        if (!start) return
        const end = pointerEnd
        const endPageEl = document.elementFromPoint(end.x, end.y)?.closest('[data-page-number]') ?? null
        const startCaret = usable(startCarets?.near)
        const endCaret = resolveCaretInLayer(end, endPageEl ? textLayerOf(endPageEl) : null)
        if (!startCaret || !endCaret) return

        // Phase 6.1: reading order by page, then by the text layer's DOM order (column-safe)
        const startIsFirst = isCaretBefore(startCaret, endCaret)
        const [from, to] = startIsFirst ? [startCaret, endCaret] : [endCaret, startCaret]
        const rebuilt = document.createRange()
        rebuilt.setStart(from.node, from.offset)
        rebuilt.setEnd(to.node, to.offset)
        if (rebuilt.collapsed) return
        selection.removeAllRanges()
        selection.addRange(rebuilt)
        range = rebuilt
      }

      const startPage = pageNumberOfNode(range.startContainer)
      const endPage = pageNumberOfNode(range.endContainer)
      if (startPage === null || endPage === null) return

      if (TRACE_ENABLED) {
        console.groupCollapsed('[PGT-TRACE] mouseup')
        console.log('A. start page:', startPage)
        console.log('B. end page:', endPage)
        console.log('C. start DOM node text:', JSON.stringify(range.startContainer.textContent), 'offset', range.startOffset)
        console.log('D. end DOM node text:', JSON.stringify(range.endContainer.textContent), 'offset', range.endOffset)
        console.groupEnd()
      }

      async function buildNuisancePredicateFor(pageNumber: number, options: { pageNumbers?: boolean } = {}) {
        const distances: number[] = []
        for (let d = 1; d <= NEIGHBOR_RANGE; d++) {
          if (pageNumber - d >= 1) distances.push(-d)
          if (pageNumber + d <= numPages) distances.push(d)
        }
        const currentLines = await getPageLinesImpl(pageNumber)
        const neighbors = await Promise.all(
          distances.map(async (pageDistance) => ({ pageDistance, lines: await getPageLinesImpl(pageNumber + pageDistance) })),
        )
        const classified = classifyPageLines(currentLines, neighbors)
        return buildNuisancePredicate(classified, options)
      }

      // Captured synchronously (a standing concern since 2.4A: the live window Selection can
      // change before async work below finishes) so these plain DOM references stay valid
      // regardless of how long block/nuisance resolution takes.
      const startContainer = range.startContainer
      const startOffset = range.startOffset
      const endContainer = range.endContainer
      const endOffset = range.endOffset
      if (startContainer.nodeType !== Node.TEXT_NODE || endContainer.nodeType !== Node.TEXT_NODE) return

      const startPageContainer = pageContainerOf(startPage, scrollContainer)
      const endPageContainer = pageContainerOf(endPage, scrollContainer)
      const startLayer = startPageContainer ? textLayerOf(startPageContainer) : null
      const endLayer = endPageContainer ? textLayerOf(endPageContainer) : null
      const startCanvas = startPageContainer?.querySelector('canvas') ?? null
      const endCanvas = endPageContainer?.querySelector('canvas') ?? null
      if (!startPageContainer || !endPageContainer || !startLayer || !endLayer || !startCanvas || !endCanvas) return
      const startCanvasRect = startCanvas.getBoundingClientRect()
      const endCanvasRect = endCanvas.getBoundingClientRect()

      // Prototype 2.4B-R5B item 3/19/35: native-path artifacts, computed synchronously so
      // they're ready immediately if routing (below) lands on "same page, same text block" --
      // the untouched Prototype 1.1 native Range selection, exactly as it has always worked.
      // Prototype 2.6G2.5A: `Range.toString()` concatenates DOM text-node data with no
      // separator at all between adjacent nodes/spans, so it inherits the exact same
      // intra-line word-boundary-loss risk `extractWithinLine` has to defend against --
      // reconstructing from the range's own intersected DOM segments' geometry instead keeps
      // both paths on the same boundary policy. Falls back to the untouched
      // `range.toString()` whenever the reconstruction finds nothing (never a regression).
      const nativeText = reconstructRangeText(range, startLayer) || range.toString()
      const nativeOcrRects = computeNormalizedSelectionRects(Array.from(range.getClientRects()), startCanvasRect)

      const runNativePath = () => {
        if (nativeText.trim().length === 0) return
        if (TRACE_ENABLED) console.log('[PGT-TRACE] mode = SINGLE_PAGE_NATIVE_RANGE', { page: startPage })
        void (async () => {
          const isNuisance = await buildNuisancePredicateFor(startPage)
          const lexicon = await awaitLexicon()
          const normalizedText = normalizePdfSelectionText(nativeText, lexicon)
          const filteredText = buildFilteredFragmentText(nativeText, isNuisance, lexicon)
          if (TRACE_ENABLED) console.log('[PGT-TRACE] SINGLE_PAGE final filtered text:', JSON.stringify(filteredText))
          const selectionResult: PdfSelectionResult = {
            rawText: nativeText,
            normalizedText,
            pageNumber: startPage,
            ocrRects: nativeOcrRects,
          }
          const fragment = { pageNumber: startPage, selection: selectionResult, filteredText }
          onSelection([fragment], combineFragments([fragment], lexicon))
        })()
      }

      // Prototype 2.4B-R8 item 4/29: unified routing via the local PyMuPDF layout service --
      // "same page" alone is no longer sufficient to trust native Range/DOM order (R4's
      // confirmed live failure: a same-page LEFT_COLUMN->RIGHT_COLUMN drag can have
      // footnote/front-matter content sitting in DOM order between the two columns; R7/R8
      // confirmed PyMuPDF's own native blocks solve this with no custom geometry needed).
      // Every selection is sent to the service for block resolution; `sameBlock: true` means
      // "use the native Range text you already have" (below), `sameBlock: false` means "use
      // the service's own reconstructed text." No coordinate-only fast path (item 28): the
      // R4 same-page-cross-column failure is exactly why "same page -> native" can't be
      // assumed safe without checking block identity first.
      const startPoint = normalizedPointOfBoundary(startContainer, startOffset, startCanvasRect)
      const endPoint = normalizedPointOfBoundary(endContainer, endOffset, endCanvasRect)
      const startBoundaryText = extractWithinLine(startLayer, startContainer as Text, startOffset, 'forward')
      const endBoundaryText = extractWithinLine(endLayer, endContainer as Text, endOffset, 'backward')

      if (TRACE_ENABLED) {
        console.log('[PGT-TRACE] PDF.js selected text:', JSON.stringify(nativeText))
        console.log('[PGT-TRACE] layout endpoints:', JSON.stringify({
          start: { pageNumber: startPage, xNorm: startPoint.x, yNorm: startPoint.y, boundaryText: startBoundaryText, offset: startOffset },
          end: { pageNumber: endPage, xNorm: endPoint.x, yNorm: endPoint.y, boundaryText: endBoundaryText, offset: endOffset },
        }))
      }

      void (async () => {
        const requestId = layoutRequestGuardRef.current.next()
        const docInfo = await documentIdPromiseRef.current
        if (!layoutRequestGuardRef.current.isCurrent(requestId)) return // superseded while awaiting registration

        if (!docInfo) {
          if (TRACE_ENABLED) console.log('[PGT-TRACE] mode = SERVICE_UNAVAILABLE (no registered document)')
          onSelectionFailed?.(SERVICE_UNAVAILABLE_MESSAGE)
          return
        }

        const startEndpoint: SelectionEndpointInput = { pageNumber: startPage, xNorm: startPoint.x, yNorm: startPoint.y, boundaryText: startBoundaryText, direction: 'forward' }
        const endEndpoint: SelectionEndpointInput = { pageNumber: endPage, xNorm: endPoint.x, yNorm: endPoint.y, boundaryText: endBoundaryText, direction: 'backward' }

        let response
        try {
          response = await resolveSelectionWithLayoutService(docInfo.documentId, startEndpoint, endEndpoint)
        } catch (err) {
          if (!layoutRequestGuardRef.current.isCurrent(requestId)) return
          // Prototype 2.5B/E: a recognized service error code means the service is telling
          // us THIS specific selection is unresolvable -- either "equation_endpoint_unresolved"
          // (an equation-number endpoint with no recoverable prose) or "missing_glyph_unresolved"
          // (a visually-present glyph the local OCR recovery couldn't confidently resolve) --
          // distinct from the service being unreachable/erroring generically.
          const isKnownUnresolvableSelection = err instanceof SelectionResolutionError && err.code !== null
          if (TRACE_ENABLED) console.log('[PGT-TRACE] mode = SERVICE_UNAVAILABLE (request failed)', { isKnownUnresolvableSelection, err })
          onSelectionFailed?.(isKnownUnresolvableSelection ? UNREADABLE_SYMBOL_MESSAGE : SERVICE_UNAVAILABLE_MESSAGE)
          return
        }
        if (!layoutRequestGuardRef.current.isCurrent(requestId)) return // superseded while awaiting resolution

        // Prototype 2.5E item 38: sameBlock alone is no longer sufficient to trust native
        // Range text -- a same-block selection that needed missing-glyph recovery now
        // carries its OWN repaired reconstructedText/fragments (fragments.length > 0) even
        // though sameBlock is still structurally true. Only the genuinely unaffected common
        // case (no recovery involved at all) has an empty fragments array here.
        if (response.sameBlock && response.fragments.length === 0) {
          if (TRACE_ENABLED) console.log('[PGT-TRACE] mode = SERVICE_SAME_BLOCK_NATIVE', { blockId: response.startBlockId })
          runNativePath()
          return
        }

        if (TRACE_ENABLED) {
          const mode = response.sameBlock ? 'SERVICE_SAME_BLOCK_RECOVERED' : 'SERVICE_RECONSTRUCTION'
          console.log(`[PGT-TRACE] mode = ${mode}`, { startBlockId: response.startBlockId, endBlockId: response.endBlockId })
          console.log('[PGT-TRACE] fragments (pre-filter):', JSON.stringify({ fragments: response.fragments, mathRegions: response.mathRegions }))
        }

        const fragments: SelectionFragment[] = []
        const lexicon = await awaitLexicon()
        for (const frag of response.fragments) {
          if (frag.text.trim().length === 0) continue
          // the service already left page numbers out by position (Phase 6.1)
          const isNuisance = await buildNuisancePredicateFor(frag.pageNumber, { pageNumbers: false })
          const normalizedText = normalizePdfSelectionText(frag.text, lexicon)
          const filteredText = buildFilteredFragmentText(frag.text, isNuisance, lexicon)
          if (TRACE_ENABLED) console.log(`[PGT-TRACE] page ${frag.pageNumber}: filtered fragment text:`, JSON.stringify(filteredText))
          // Item 41/42: OCR stays single-region/native-Range-only -- a service-reconstructed
          // fragment's rects/tokens are never used (the OCR panel gates on fragment count in
          // the host app), so they are left empty here, same as the retired custom path did.
          const selectionResult: PdfSelectionResult = { rawText: frag.text, normalizedText, pageNumber: frag.pageNumber, ocrRects: [] }
          fragments.push({ pageNumber: frag.pageNumber, selection: selectionResult, filteredText, citationSuperscripts: response.citationSuperscripts })
        }

        if (TRACE_ENABLED) console.log('[PGT-TRACE] final text (preview via combineFragments):', combineFragments(fragments))

        if (fragments.length > 0) {
          // Phase 6.2: the formulas of the selection, recognised as LaTeX, replace their
          // placeholders (an unrecognised one keeps the PDF's own text, flagged)
          let combined = combineFragments(fragments, lexicon)
          if (response.mathRegions.length > 0) {
            setFormulaStatus(`数式を認識しています（${response.mathRegions.length}件）…`)
            const results = await recognizeFormulas(docInfo.documentId, response.mathRegions)
            if (!layoutRequestGuardRef.current.isCurrent(requestId)) return
            setFormulaStatus(null)
            combined = substituteFormulas(combined, response.mathRegions, results)
          }
          onSelection(fragments, combined)
        } else if (TRACE_ENABLED) {
          console.log('[PGT-TRACE] no fragments produced -- selection dropped')
        }
      })()
    },
    [numPages, onSelection, onSelectionFailed, getPageLinesImpl, awaitLexicon],
  )

  // Phase 6.1: a drag that started on the PDF ends wherever the button is released -- also
  // outside the PDF pane (dragging past its edge to auto-scroll, or onto the editor), where a
  // mouseup handler on the page container never fired and the selection was silently lost
  useEffect(() => {
    const onWindowMouseUp = (e: MouseEvent) => {
      if (!dragActiveRef.current) return
      dragActiveRef.current = false
      handleMouseUp(e)
    }
    window.addEventListener('mouseup', onWindowMouseUp)
    return () => window.removeEventListener('mouseup', onWindowMouseUp)
  }, [handleMouseUp])

  const pageNumbers = useMemo(() => Array.from({ length: numPages }, (_, i) => i + 1), [numPages])

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <label className="pdf-open-button" htmlFor={fileInputId}>
          <svg viewBox="0 0 16 16" aria-hidden="true" className="button-icon">
            <path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h3.1l1.4 1.5h5A1.25 1.25 0 0 1 14 5.75v6A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
          {status === 'idle' ? 'PDFを開く' : '別のPDFを開く'}
        </label>
        <input
          id={fileInputId}
          className="visually-hidden"
          type="file"
          accept="application/pdf"
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Reset the input so re-selecting the same file path still fires a change
            // event next time — browsers otherwise treat an unchanged FileList as a
            // no-op and never call onChange again for that path.
            e.target.value = ''
            if (file) void handleFileChange(file)
          }}
        />
        {fileName && <span className="pdf-file-name" title={fileName}>{fileName}</span>}
        {status === 'ready' && (
          <>
            {/* Prototype 2.6G2.7A item 2: 前へ/次へ removed now that reading is continuous-
                scroll -- the indicator below is purely observational (IntersectionObserver-
                driven, see the effect above) and updates automatically as the reader
                scrolls; it is no longer a navigation control, so it never needs a
                disabled/boundary state of its own. */}
            <span className="pdf-page-indicator" aria-label="現在のページ">
              {currentPageNumber} / {numPages}
            </span>
            <div className="pdf-zoom" role="group" aria-label="表示倍率">
            <button
              type="button"
              className="pdf-zoom-step"
              title="縮小"
              onClick={() => {
                setZoomMode('manual')
                setScale((s) => Math.max(PDF_MIN_SCALE, Number((s - PDF_SCALE_STEP).toFixed(2))))
              }}
              disabled={scale <= PDF_MIN_SCALE}
            >
              <span aria-hidden="true">−</span><span className="visually-hidden">縮小</span>
            </button>
            <span className="pdf-zoom-value">{Math.round(scale * 100)}%</span>
            <button
              type="button"
              className="pdf-zoom-step"
              title="拡大"
              onClick={() => {
                setZoomMode('manual')
                setScale((s) => Math.min(PDF_MAX_SCALE, Number((s + PDF_SCALE_STEP).toFixed(2))))
              }}
              disabled={scale >= PDF_MAX_SCALE}
            >
              <span aria-hidden="true">+</span><span className="visually-hidden">拡大</span>
            </button>
            </div>
            {/* B5: returns from a manual zoom back to FIT_WIDTH and immediately recomputes --
                `force: true` since zoomModeRef hasn't been updated to 'fit-width' yet at the
                moment this click handler runs (the setZoomMode call below is async/batched). */}
            <button
              type="button"
              onClick={() => {
                setZoomMode('fit-width')
                applyFitWidthScale(true)
              }}
              disabled={zoomMode === 'fit-width'}
            >
              幅に合わせる
            </button>
          </>
        )}
      </div>

      <div className="pdf-canvas-area" ref={scrollViewportRef} style={{ height: `${viewportHeight}px` }}>
        {status === 'idle' && (
          <div className="pdf-empty">
            <svg viewBox="0 0 48 48" aria-hidden="true" className="pdf-empty-icon">
              <path d="M13 6h15l9 9v25a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              <path d="M28 6v9h9M17 24h14M17 29h14M17 34h9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="pdf-empty-title">論文のPDFを開いてください</p>
            <p className="pdf-empty-text">開いたPDFで英文をドラッグして選択すると、その文を解析できます。PDFはこのコンピューターの中だけで処理されます。</p>
            <label className="pdf-open-button is-primary" htmlFor={fileInputId}>PDFを開く</label>
          </div>
        )}
        {status === 'loading' && <p className="empty-note pdf-loading" role="status">読み込み中…</p>}
        {status === 'error' && (
          <p className="analysis-warning" role="alert">
            {errorMessage}
          </p>
        )}
        {status === 'ready' && doc && (
          <div className="pdf-scroll-container" ref={scrollContainerRef} onMouseDown={handleMouseDown}>
            {pageNumbers.map((pageNumber) => (
              <PdfPageView
                key={pageNumber}
                doc={doc}
                pageNumber={pageNumber}
                scale={scale}
                estimatedWidth={estimatedPageSize.width}
                estimatedHeight={estimatedPageSize.height}
                onMeasured={handleMeasured}
              />
            ))}
          </div>
        )}
      </div>
      {formulaStatus && <p className="pdf-status-toast" role="status">{formulaStatus}</p>}
      {/* Prototype 2.6G2.10 -- drag to resize `.pdf-canvas-area`'s own height only; never the
          PDF's own zoom/render scale (`scale`/`applyFitWidthScale`, entirely unrelated,
          WIDTH-driven state above). Pointer capture on the handle itself (rather than a
          window-level listener pair set up/torn down in an effect) keeps drag tracking
          working even when the pointer leaves the thin handle strip mid-drag, with no extra
          cleanup needed beyond the pointerup/releasePointerCapture pair below. */}
      <div
        className="pdf-viewport-resize-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label="PDF表示エリアの高さ"
        title={'ドラッグで高さを調整\nダブルクリックで初期の高さに戻す'}
        tabIndex={0}
        onPointerDown={handleViewportResizePointerDown}
        onPointerMove={handleViewportResizePointerMove}
        onPointerUp={handleViewportResizePointerUp}
        onDoubleClick={handleViewportResizeDoubleClick}
      />
    </div>
  )
})
