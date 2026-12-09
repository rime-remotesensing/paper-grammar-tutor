import { PYMUPDF_FORMULA_TIMEOUT_MS, PYMUPDF_HEALTH_TIMEOUT_MS, PYMUPDF_LAYOUT_SERVICE_URL, PYMUPDF_REGISTER_TIMEOUT_MS, PYMUPDF_SELECTION_TIMEOUT_MS } from '../../../config/settings'
import {
  pymupdfHealthSchema,
  pymupdfRegisterResponseSchema,
  pymupdfFormulaResponseSchema,
  pymupdfSelectionResponseSchema,
  type PymupdfMathRegion,
  type PymupdfSelectionResponse,
} from '../schemas/pymupdfLayout.schema'
import {
  checkPymupdfHealth,
  closeDocument,
  registerDocument,
  requestFormulaRecognition,
  requestSelectionResolution,
  SelectionResolutionError,
  type SelectionEndpointInput,
} from './pymupdfLayoutClient'

export interface PymupdfAvailability {
  available: boolean
  reason: string | null
}

/** Never cached — a stopped/restarted service must be detected on the very next check, same
 * "explicit fallback" discipline as `checkPaddleAvailability` (Prototype 1.4B). */
export async function checkPymupdfAvailability(): Promise<PymupdfAvailability> {
  try {
    const raw = await checkPymupdfHealth(PYMUPDF_LAYOUT_SERVICE_URL, PYMUPDF_HEALTH_TIMEOUT_MS)
    const parsed = pymupdfHealthSchema.safeParse(raw)
    if (!parsed.success) return { available: false, reason: 'health応答の形式が不正です。' }
    if (parsed.data.status !== 'ok') return { available: false, reason: 'サービスの状態がokではありません。' }
    return { available: true, reason: null }
  } catch (err) {
    return { available: false, reason: err instanceof Error ? err.message : 'health checkに失敗しました。' }
  }
}

/**
 * Registers `pdfBytes` with the layout service and returns its `documentId`, or `null` if
 * registration failed for any reason (service down, invalid PDF, timeout) — every
 * cross-block selection on this document will be unavailable until a later successful
 * register call (item 25: internal "cross-block reconstruction unavailable" state, no retry
 * loop or connection-status UI as heavy as the Ollama/Paddle ones).
 */
export async function registerDocumentWithLayoutService(pdfBytes: ArrayBuffer): Promise<{ documentId: string; numPages: number } | null> {
  try {
    const raw = await registerDocument(PYMUPDF_LAYOUT_SERVICE_URL, pdfBytes, PYMUPDF_REGISTER_TIMEOUT_MS)
    const parsed = pymupdfRegisterResponseSchema.safeParse(raw)
    if (!parsed.success) return null
    return parsed.data
  } catch {
    return null
  }
}

export async function closeLayoutDocument(documentId: string): Promise<void> {
  await closeDocument(PYMUPDF_LAYOUT_SERVICE_URL, documentId, PYMUPDF_REGISTER_TIMEOUT_MS)
}

/**
 * Resolves a selection's start/end endpoints against the layout service. Throws (never
 * returns a best-guess fallback) on any failure — network error, timeout, or a response
 * that fails schema validation — so the caller's explicit-failure UX (item 6/37/38: no
 * silent fallback to the retired custom heuristic) always has a clear signal to act on.
 */
export async function resolveSelectionWithLayoutService(
  documentId: string,
  start: SelectionEndpointInput,
  end: SelectionEndpointInput,
  signal?: AbortSignal,
): Promise<PymupdfSelectionResponse> {
  const raw = await requestSelectionResolution(PYMUPDF_LAYOUT_SERVICE_URL, documentId, start, end, PYMUPDF_SELECTION_TIMEOUT_MS, signal)
  const parsed = pymupdfSelectionResponseSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(`レイアウトサービスの応答を検証できませんでした: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
  }
  return parsed.data
}

/** Phase 6.2: LaTeX (or an error) for each region, in order; every region gets an entry --
 * a service failure yields an error entry per region rather than throwing. */
export async function recognizeFormulas(documentId: string, allRegions: readonly PymupdfMathRegion[]): Promise<Array<{ latex: string | null; error: string | null }>> {
  // a formula the service already wrote from the PDF's own text needs no recognition
  const pending = allRegions.map((r, i) => ({ r, i })).filter(({ r }) => !r.latex)
  const recognized = await recognizeRegions(documentId, pending.map(({ r }) => r))
  const out: Array<{ latex: string | null; error: string | null }> = allRegions.map((r) => ({ latex: r.latex ?? null, error: null }))
  pending.forEach(({ i }, k) => { out[i] = recognized[k]! })
  return out
}

async function recognizeRegions(documentId: string, regions: readonly PymupdfMathRegion[]): Promise<Array<{ latex: string | null; error: string | null }>> {
  if (regions.length === 0) return []
  try {
    const raw = await requestFormulaRecognition(PYMUPDF_LAYOUT_SERVICE_URL, documentId, regions, PYMUPDF_FORMULA_TIMEOUT_MS)
    const parsed = pymupdfFormulaResponseSchema.safeParse(raw)
    if (!parsed.success) return regions.map(() => ({ latex: null, error: 'invalid_response' }))
    return regions.map((_, i) => ({ latex: parsed.data.results[i]?.latex ?? null, error: parsed.data.results[i]?.error ?? (parsed.data.results[i]?.latex ? null : 'missing_result') }))
  } catch (err) {
    return regions.map(() => ({ latex: null, error: err instanceof Error ? err.message : 'formula_recognition_failed' }))
  }
}

export type { PymupdfMathRegion }
export type { SelectionEndpointInput }
export { SelectionResolutionError }
