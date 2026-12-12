import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ConnectionMenu } from './components/ConnectionMenu'
import { ConnectionStatus } from './components/ConnectionStatus'
import { ModelSelector } from './components/ModelSelector'
import {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_TEMPERATURE,
  OCR_MATCH_TOLERANCE_PX,
  OCR_RENDER_SCALE,
  PADDLE_HIGH_RES_SCALE,
  PREFERRED_OLLAMA_MODEL,
  TRANSLATION_MODEL,
  TRANSLATION_OLLAMA_BASE_URL,
} from './config/settings'
import { AnalysisResultPanel } from './features/grammar/components/AnalysisResultPanel'
import { SentenceInputPanel, type AnalyzePhase } from './features/grammar/components/SentenceInputPanel'
import { SampleSentenceList } from './features/grammar/components/SampleSentenceList'
import { useFloatingAnalysis } from './features/grammar/hooks/useFloatingAnalysis'
import { isSyntaxPending, reduceAnalysisSession } from './features/grammar/domain/analysisSession'
import { runAnalysisSession, runGrammarAttempt, sessionLearningSupportContext, sessionVocabularyCandidates, type AnalysisSessionDeps } from './features/grammar/domain/analysisSessionController'
import { selectGrammarAnalysisProjections } from './features/grammar/domain/equationRepresentationSelection'
import { linkedCitationsForAnalysis, locateLinkedSuperscriptCitations, type LinkedCitationEvidence } from './features/grammar/domain/citationNormalization'
import { canStartAnalysis, trimSentenceForAnalysis } from './features/grammar/domain/grammarInputNormalization'
import { analyzeLearningSupportTrack } from './features/grammar/domain/learningSupportTrack'
import { getModelSizeAdvisory } from './features/grammar/domain/modelSizeAdvisory'
import { analyzeSyntaxTrack } from './features/grammar/domain/syntaxTrack'
import { OcrFallbackPanel, type PaddleStatus, type HighResStatus } from './features/ocr/components/OcrFallbackPanel'
import { toPixelRect } from './features/ocr/domain/ocrGeometry'
import { extractPaddleCandidate } from './features/ocr/domain/paddleAdapter'
import { checkPaddleAvailability, recognizePageWithPaddle, resetPaddleCache } from './features/ocr/domain/paddleOcrService'
import { recognizeSelectedLinesHighRes } from './features/ocr/domain/paddleHighResService'
import { resetHighResRenderCache } from './features/ocr/domain/highResPageCache'
import { createRequestGuard } from './features/ocr/domain/requestGuard'
import { PdfViewer, type PdfViewerHandle } from './features/pdf/components/PdfViewer'
import type { PdfSelectionResult } from './features/pdf/domain/pdfViewerState'
import { combineFragments, type SelectionFragment } from './features/pdf/domain/crossPageSelection'
import { LayoutModeSelector } from './features/layout/components/LayoutModeSelector'
import { DEFAULT_INPUT_MODE, InputModeSelector, type InputMode } from './features/layout/components/InputModeSelector'
import { useWorkspaceLayout } from './features/layout/domain/useWorkspaceLayout.ts'
import { useMediaQuery } from './features/layout/domain/useMediaQuery'
import { OllamaProvider } from './llm/providers/ollama/OllamaProvider'
import { PlamoTranslator } from './llm/providers/ollama/PlamoTranslator'
import type { HealthStatus, ModelInfo } from './llm/types'
import './App.css'

/** Phase 7: the translation model beside Qwen (settings.ts TRANSLATION_MODEL; null = Qwen alone). */
const TRANSLATOR = TRANSLATION_MODEL ? new PlamoTranslator(TRANSLATION_OLLAMA_BASE_URL, TRANSLATION_MODEL) : null

/** Phase 2C: the real services behind the two independent analysis tracks. */
const ANALYSIS_SESSION_DEPS: AnalysisSessionDeps = {
  selectProjections: selectGrammarAnalysisProjections,
  analyzeSyntax: analyzeSyntaxTrack,
  analyzeGrammar: (options) => analyzeLearningSupportTrack(TRANSLATOR ? { ...options, translator: TRANSLATOR } : options),
  now: () => performance.now(),
}

export default function App() {
  const [baseUrlInput, setBaseUrlInput] = useState(DEFAULT_OLLAMA_BASE_URL)
  const [activeBaseUrl, setActiveBaseUrl] = useState(DEFAULT_OLLAMA_BASE_URL)
  const provider = useMemo(() => new OllamaProvider(activeBaseUrl), [activeBaseUrl])
  const floatingAnalysis = useFloatingAnalysis()

  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [checkingHealth, setCheckingHealth] = useState(false)

  const [models, setModels] = useState<ModelInfo[]>([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [selectedModel, setSelectedModel] = useState<string | null>(null)

  const [sentence, setSentence] = useState('')
  // Text mode's own draft, deliberately a SEPARATE state from `sentence` (which stays the
  // PDF-selection box) -- so switching PDF -> Text -> PDF (selecting a different sentence
  // along the way) -> Text again never loses what was typed. Never read by handleAnalyze
  // directly; Text mode's "解析する" passes it in as handleAnalyze's `sentenceOverride`
  // (see handleAnalyze's own doc comment), and it is never copied into `sentence`.
  const [textDraft, setTextDraft] = useState('')
  // Which input surface is visible -- PdfViewer or a plain textarea. Both ultimately reach
  // the exact same handleAnalyze()/analysis pipeline below; this never gates or branches
  // analysis logic itself, only which input UI (and which of `sentence`/`textDraft`) is
  // shown. Always starts on 'pdf' (never persisted) so a fresh load keeps today's default
  // behavior.
  const [inputMode, setInputMode] = useState<InputMode>(DEFAULT_INPUT_MODE)
  const [selectionPageNumber, setSelectionPageNumber] = useState<number | null>(null)
  // Phase 2C: one analysis request = one AnalysisSession (analysisSession.ts), progressively
  // filled by the syntax track (Stanza -> CSR, shown as soon as it is ready) and the grammar
  // track (Qwen: vocabulary, translation), each with its own status / value / error. The session
  // keeps the source sentence and its projections captured at analysis time (the "英文" panel
  // shows that source text, never the Stanza-facing projection), so a later PDF selection or
  // Text-mode edit can never drift from the displayed result. Stale requests are ignored by the
  // reducer (request id) and by analyzeRequestGuardRef below.
  const [session, dispatchSession] = useReducer(reduceAnalysisSession, null)
  const analyzePhase: AnalyzePhase = isSyntaxPending(session) ? 'parsing' : 'idle'
  const [analyzeError, setAnalyzeError] = useState<string | null>(null)
  // Guards the analysis flow (both tracks, and grammar retries) against a slow in-flight call
  // landing after a newer request, a clear, a new selection or a new PDF -- same pattern as
  // ocrRequestGuardRef below, but a separate guard since these are two independent async flows.
  const analyzeRequestGuardRef = useRef(createRequestGuard())
  // Phase 3E: the AbortController of the current analysis request (its LLM calls)
  const analysisAbortRef = useRef<AbortController | null>(null)
  /** Supersedes the current analysis request: stale results are discarded (request guard) and
   * its LLM work is cancelled. */
  const invalidateAnalysis = () => {
    analyzeRequestGuardRef.current.next()
    analysisAbortRef.current?.abort()
    analysisAbortRef.current = null
  }

  const workspaceLayout = useWorkspaceLayout()
  // wide enough for the three-column workspace (the same 1200px line as App.css)
  const wideViewport = useMediaQuery('(min-width: 1200px)')

  const pdfViewerRef = useRef<PdfViewerHandle>(null)
  // Bumped on every new PDF load; scopes the OCR page cache to "this document" (a
  // filename alone isn't a safe cache key — two different PDFs can share a name).
  const [documentToken, setDocumentToken] = useState(0)
  const [selectionMetadata, setSelectionMetadata] = useState<PdfSelectionResult | null>(null)
  // Prototype 2.4B-R8 item 37: set whenever PdfViewer reports that a cross-block/cross-page
  // selection couldn't be resolved (the local PyMuPDF layout service is unreachable, or
  // returned an error) -- never a silent fallback, so the user sees an explicit message
  // instead of a wrong/partial sentence. Same-block selections never trigger this.
  const [selectionFailedMessage, setSelectionFailedMessage] = useState<string | null>(null)

  // Prototype 2.4B: PdfViewer now reconstructs cross-page/cross-column selections itself
  // (continuous scroll + a single drag) and reports one fragment per touched page in a
  // single onSelection call — no more manual "次ページの続きを選ぶ" step (2.4A's
  // CrossPageContinuationControl/continuationStatus are gone; only the underlying,
  // still-useful fragment/classifier/join modules from 2.4A remain). `crossPageFragments`
  // is kept purely as UI provenance (the "Nページから選択" note, and gating OCR to
  // single-page selections only) — App.tsx no longer builds fragments itself.
  const [crossPageFragments, setCrossPageFragments] = useState<SelectionFragment[]>([])
  // where the selection's superscript citations proven by PDF links are in the text it put in the editor
  const [linkedCitationEvidence, setLinkedCitationEvidence] = useState<LinkedCitationEvidence | null>(null)

  // PaddleOCR is the OCR engine. "unavailable"/"alignmentFailed" are distinct terminal states,
  // not folded into "error" — the UI needs to tell them apart (unavailable offers "再確認").
  const [paddleStatus, setPaddleStatus] = useState<PaddleStatus>('idle')
  const [paddleCandidate, setPaddleCandidate] = useState<string | null>(null)
  const [paddleUnavailableReason, setPaddleUnavailableReason] = useState<string | null>(null)

  // High-resolution selected-line second-pass (Prototype 1.5D). Triggered by the same
  // "OCRで読み直す" click, right after the 2x baseline succeeds — never by confidence,
  // regex, or any other automatic signal. Its own independent candidate; never merged
  // into paddleCandidate (see docs/design-notes.md, Prototype 1.5C's consensus findings
  // for why an automatic m/µm merge is not safe).
  const [highResStatus, setHighResStatus] = useState<HighResStatus>('idle')
  const [highResCandidate, setHighResCandidate] = useState<string | null>(null)

  // Shared by both engines: guards against a slow OCR request's result landing after the
  // user has already made a newer selection or loaded a different PDF.
  const ocrRequestGuardRef = useRef(createRequestGuard())

  const refreshModels = useCallback(async () => {
    setModelsLoading(true)
    try {
      const list = await provider.listModels()
      setModels(list)
      setSelectedModel((current) => {
        if (current && list.some((m) => m.name === current)) return current
        // Phase 7: the configured model when installed, never just the most recently pulled one
        if (list.some((m) => m.name === PREFERRED_OLLAMA_MODEL)) return PREFERRED_OLLAMA_MODEL
        return list[0]?.name ?? null
      })
    } catch {
      setModels([])
    } finally {
      setModelsLoading(false)
    }
  }, [provider])

  const refreshConnection = useCallback(async () => {
    setCheckingHealth(true)
    const status = await provider.healthCheck()
    setHealth(status)
    setCheckingHealth(false)
    if (status.ok) {
      void refreshModels()
    } else {
      setModels([])
      setSelectedModel(null)
    }
  }, [provider, refreshModels])

  useEffect(() => {
    void refreshConnection()
  }, [refreshConnection])

  const handleApplyBaseUrl = () => {
    setActiveBaseUrl(baseUrlInput.trim() || DEFAULT_OLLAMA_BASE_URL)
  }

  // `sentenceOverride`: Text mode passes `textDraft` directly here rather than calling
  // `setTextDraft`/`setSentence` and then `handleAnalyze()` back-to-back -- React state
  // updates aren't visible until the next render, so a `setSentence(x); handleAnalyze()`
  // sequence would read the STALE pre-update `sentence` inside this closure. Passing the
  // value straight through as a parameter sidesteps that entirely; PDF mode's call site
  // omits the argument and keeps reading `sentence` state exactly as before.
  const handleAnalyze = async (sentenceOverride?: string) => {
    const inputSentence = sentenceOverride ?? sentence
    // `canStartAnalysis` expresses the same rule (used for the button's `canAnalyze` prop
    // below); written inline here too so TypeScript narrows `selectedModel` to `string` for
    // the rest of this function.
    if (!selectedModel || !canStartAnalysis(inputSentence, selectedModel)) return
    const requestId = analyzeRequestGuardRef.current.next()
    // Phase 3E: the previous request's LLM work is cancelled (shared work for the same sentence
    // survives the grace period in llm/abortableCache.ts)
    analysisAbortRef.current?.abort()
    const controller = new AbortController()
    analysisAbortRef.current = controller
    setAnalyzeError(null)
    try {
      // Text mode/manual typing can leave incidental leading/trailing whitespace (a stray
      // textarea newline, a pasted trailing space) that a PDF selection rarely does --
      // trimmed once here, before it becomes the analysis input / the source text shown /
      // the ReadingGuide input, regardless of which input mode produced the sentence.
      //
      // Phase 2C: runAnalysisSession starts the syntax track (Stanza -> CSR; no LLM) and the
      // grammar track (Qwen) together after the projections are chosen; the Basic Skeleton /
      // Structure Tree appear as soon as the syntax track settles, and a grammar failure only
      // affects the vocabulary / translation areas (see analysisSessionController.ts).
      await runAnalysisSession({
        requestId,
        sourceText: trimSentenceForAnalysis(inputSentence),
        // the PDF's link evidence, only for the unedited text of the PDF selection (never for text mode)
        linkedCitations: sentenceOverride === undefined && inputMode === 'pdf' ? linkedCitationsForAnalysis(linkedCitationEvidence, inputSentence) : [],
        provider,
        model: selectedModel,
        temperature: DEFAULT_TEMPERATURE,
        dispatch: dispatchSession,
        isCurrent: (id) => analyzeRequestGuardRef.current.isCurrent(id),
        deps: ANALYSIS_SESSION_DEPS,
        signal: controller.signal,
      })
    } catch {
      // runAnalysisSession reports every track failure as session state; this only catches a
      // programming error, and never touches a newer request.
      if (analyzeRequestGuardRef.current.isCurrent(requestId)) setAnalyzeError('解析中に予期しないエラーが発生しました。')
    }
  }

  // Re-runs ONLY the grammar track (vocabulary / translation) of the current session; the
  // syntax result, Tree state and note are untouched, and Stanza is not called again.
  const handleRetryGrammar = () => {
    if (!session || !session.projection || !selectedModel) return
    void runGrammarAttempt({
      requestId: session.requestId,
      attempt: session.grammarAttempt + 1,
      analysisText: (session.llmProjection ?? session.projection).text,
      candidates: sessionVocabularyCandidates(session),
      context: sessionLearningSupportContext(session),
      provider,
      model: selectedModel,
      temperature: DEFAULT_TEMPERATURE,
      dispatch: dispatchSession,
      isCurrent: (id) => analyzeRequestGuardRef.current.isCurrent(id),
      deps: ANALYSIS_SESSION_DEPS,
      signal: analysisAbortRef.current?.signal,
    })
  }

  const handleNoteChange = (note: string) => {
    if (session) dispatchSession({ type: 'note', requestId: session.requestId, note })
  }

  const clearOcrState = () => {
    setPaddleStatus('idle')
    setPaddleCandidate(null)
    setPaddleUnavailableReason(null)
    setHighResStatus('idle')
    setHighResCandidate(null)
  }

  // Prototype 2.4B: PdfViewer now reconstructs reading order itself (continuous scroll +
  // a single drag can cross a page or column boundary) and hands back one fragment per
  // touched page from a single mouseup -- no more manual "next page" step (2.4A's
  // CrossPageContinuationControl/continuationStatus are gone; the underlying fragment/
  // classifier/join modules from 2.4A remain and are now called inside PdfViewer itself).
  // A new selection always REPLACES the old one, whether it touched one page or several
  // (item 45).
  const handlePdfSelection = (fragments: SelectionFragment[], combinedText?: string) => {
    if (fragments.length === 0) return
    setSelectionFailedMessage(null)
    // Phase 6.1: the viewer joins the fragments with the document's hyphenation lexicon
    const text = combinedText ?? combineFragments(fragments)
    setSentence(text)
    setLinkedCitationEvidence({ text, ranges: locateLinkedSuperscriptCitations(fragments.map((f) => ({ rawText: f.selection.rawText, filteredText: f.filteredText, citationRuns: f.citationRuns })), text) })
    setSelectionPageNumber(fragments[0].pageNumber)
    dispatchSession({ type: 'clear' })
    setAnalyzeError(null)
    setSelectionMetadata(fragments[0].selection)
    setCrossPageFragments(fragments)
    clearOcrState()
    ocrRequestGuardRef.current.next()
    invalidateAnalysis()
  }

  // Prototype 2.4B-R8 item 37: a resolution failure never touches the current
  // sentence/selection/analysis state -- only surfaces the message, so a previously
  // accepted selection is never wiped out by an unrelated failed drag.
  const handlePdfSelectionFailed = (message: string) => {
    setSelectionFailedMessage(message)
  }

  // Bound to "クリア" (item 4/44): explicit escape hatch for a failed/unwanted selection.
  // Never touches the PDF itself or the current scroll position -- only the same
  // sentence/analysis/OCR/selection-provenance state a fresh selection would also reset.
  const handleClear = () => {
    setSentence('')
    setSelectionPageNumber(null)
    dispatchSession({ type: 'clear' })
    setAnalyzeError(null)
    setSelectionMetadata(null)
    setCrossPageFragments([])
    setLinkedCitationEvidence(null)
    setSelectionFailedMessage(null)
    clearOcrState()
    ocrRequestGuardRef.current.next()
    invalidateAnalysis()
  }

  // Text mode's own "クリア" -- only ever touches `textDraft` and the shared
  // result/error/phase state, never `sentence`/selection/OCR provenance (all PDF-only and
  // irrelevant to a typed draft).
  const handleClearTextDraft = () => {
    setTextDraft('')
    dispatchSession({ type: 'clear' })
    setAnalyzeError(null)
    invalidateAnalysis()
  }

  // A different PDF may describe different content entirely; carrying over a selection,
  // sentence, or analysis result from the previous document would be misleading.
  const handlePdfDocumentChange = () => {
    setSentence('')
    setSelectionPageNumber(null)
    dispatchSession({ type: 'clear' })
    setAnalyzeError(null)
    setDocumentToken((t) => t + 1)
    setSelectionMetadata(null)
    // Item 64: a new PDF's fragment provenance never carries over.
    setCrossPageFragments([])
    setLinkedCitationEvidence(null)
    setSelectionFailedMessage(null)
    clearOcrState()
    ocrRequestGuardRef.current.next()
    invalidateAnalysis()
    resetPaddleCache()
    resetHighResRenderCache()
  }

  // Bound to "OCRで読み直す": PaddleOCR on the selected page.
  const handleRequestPaddleOcr = async () => {
    const selection = selectionMetadata
    const viewer = pdfViewerRef.current
    if (!selection || !viewer) return

    const requestId = ocrRequestGuardRef.current.next()
    setPaddleStatus('checking')
    setPaddleCandidate(null)
    setPaddleUnavailableReason(null)

    const availability = await checkPaddleAvailability()
    if (!ocrRequestGuardRef.current.isCurrent(requestId)) return

    if (!availability.available) {
      setPaddleStatus('unavailable')
      setPaddleUnavailableReason(availability.reason)
      return
    }

    setPaddleStatus('loading')
    let pageResult: Awaited<ReturnType<typeof recognizePageWithPaddle>>
    let pixelRects: ReturnType<typeof toPixelRect>[]
    try {
      const canvas = await viewer.renderPageForOcr(selection.pageNumber, OCR_RENDER_SCALE)
      pageResult = await recognizePageWithPaddle(
        { documentToken: String(documentToken), pageNumber: selection.pageNumber, scale: OCR_RENDER_SCALE },
        canvas,
      )
      pixelRects = selection.ocrRects.map((rect) => toPixelRect(rect, pageResult.imageWidth, pageResult.imageHeight))
      const extraction = extractPaddleCandidate(pageResult.lines, pixelRects, OCR_MATCH_TOLERANCE_PX)

      if (!ocrRequestGuardRef.current.isCurrent(requestId)) return // superseded by a newer selection/document

      if (extraction.failed || extraction.text === null) {
        setPaddleStatus('alignmentFailed')
        return
      }
      setPaddleCandidate(extraction.text)
      setPaddleStatus('success')
    } catch {
      if (!ocrRequestGuardRef.current.isCurrent(requestId)) return
      setPaddleStatus('error')
      return
    }

    // Prototype 1.5D: high-resolution selected-line second-pass, run right after the 2x
    // baseline succeeds, still gated only by this same button click. Its own independent
    // candidate — never merged into paddleCandidate (see paddleHighResService.ts). A
    // failure here is silent (no error UI): the baseline candidate above is already
    // shown and remains fully usable regardless of how this second pass turns out.
    setHighResStatus('loading')
    try {
      const result = await recognizeSelectedLinesHighRes({
        key: { documentToken: String(documentToken), pageNumber: selection.pageNumber, scale: PADDLE_HIGH_RES_SCALE },
        lines: pageResult.lines,
        baselineImageWidth: pageResult.imageWidth,
        baselineImageHeight: pageResult.imageHeight,
        selectionRectsPixel: pixelRects,
        tolerancePx: OCR_MATCH_TOLERANCE_PX,
        renderHighRes: () => viewer.renderPageForOcr(selection.pageNumber, PADDLE_HIGH_RES_SCALE),
      })

      if (!ocrRequestGuardRef.current.isCurrent(requestId)) return

      if (result.failed || result.text === null) {
        setHighResStatus('failed')
        return
      }
      setHighResCandidate(result.text)
      setHighResStatus('success')
    } catch {
      if (!ocrRequestGuardRef.current.isCurrent(requestId)) return
      setHighResStatus('failed')
    }
  }

  const handleRecheckPaddle = () => void handleRequestPaddleOcr()

  const handleAcceptPaddleCandidate = () => {
    if (paddleCandidate === null) return
    setSentence(paddleCandidate)
    dispatchSession({ type: 'clear' })
    invalidateAnalysis()
    setAnalyzeError(null)
  }

  const handleAcceptHighResCandidate = () => {
    if (highResCandidate === null) return
    setSentence(highResCandidate)
    dispatchSession({ type: 'clear' })
    invalidateAnalysis()
    setAnalyzeError(null)
  }

  const modelAdvisory = selectedModel ? getModelSizeAdvisory(selectedModel) : null
  // Text mode in the main window is its own wide workspace (three columns, App.css), where the
  // PDF-only layout switch has nothing to act on.
  const textWorkspace = inputMode === 'text' && !floatingAnalysis.isFloating
  // PDF reading on a wide portrait screen: the PDF across the top, the analysis below it in the
  // same three columns as Text mode, instead of one very wide column (App.css).
  const pdfColumns = inputMode === 'pdf' && !floatingAnalysis.isFloating && workspaceLayout.effective === 'stacked' && wideViewport
  const columnsWorkspace = textWorkspace || pdfColumns

  const analysisWorkspace = (
    <section className={`side-pane${columnsWorkspace ? ' columns-workspace' : ''}${textWorkspace ? ' text-workspace' : ''}`}>
      <div className="input-pane">
        {inputMode === 'pdf' && selectionPageNumber !== null && (
          <p className="pdf-source-note">
            PDFの p.{selectionPageNumber} から取得
            {crossPageFragments.length > 1 &&
              `（${crossPageFragments.length}ページから選択）`}
          </p>
        )}

        <SentenceInputPanel
          sentence={inputMode === 'text' ? textDraft : sentence}
          onChange={inputMode === 'text' ? setTextDraft : setSentence}
          onAnalyze={() => void handleAnalyze(inputMode === 'text' ? textDraft : undefined)}
          onClear={inputMode === 'text' ? handleClearTextDraft : handleClear}
          phase={analyzePhase}
          canAnalyze={canStartAnalysis(inputMode === 'text' ? textDraft : sentence, selectedModel)}
          placeholder={inputMode === 'text' ? '解析したい英語の1文を入力または貼り付けてください' : 'PDFで英文をドラッグして選択するか、ここに英文を入力してください。'}
          idleLabel={inputMode === 'text' ? '解析する' : undefined}
          rows={inputMode === 'text' ? 7 : 3}
          foldedSummary={!columnsWorkspace}
          analyzed={session !== null && session.sourceText === trimSentenceForAnalysis(inputMode === 'text' ? textDraft : sentence)}
          hint={inputMode === 'text'
            ? '現在は1文の解析に対応しています。複数文を貼り付けた場合も、自動分割はせず1つの入力としてまとめて解析します。'
            : crossPageFragments.length > 1
              ? '複数ページの読み直しは次の対応で追加予定です。'
              : undefined}
        />

        <OcrFallbackPanel
          visible={inputMode === 'pdf' && selectionMetadata !== null && crossPageFragments.length <= 1}
          paddleStatus={paddleStatus}
          paddleCandidateText={paddleCandidate}
          paddleUnavailableReason={paddleUnavailableReason}
          onRequestPaddleOcr={() => void handleRequestPaddleOcr()}
          onRecheckPaddle={handleRecheckPaddle}
          onAcceptPaddleCandidate={handleAcceptPaddleCandidate}
          highResStatus={highResStatus}
          highResCandidateText={highResCandidate}
          onAcceptHighResCandidate={handleAcceptHighResCandidate}
        />

        {!checkingHealth && health !== null && !health.ok && (
          <p className="analysis-warning" role="alert">
            Ollama に接続できないため、解析を開始できません。右上の接続設定（Ollama URL）と、サービスが起動していることを確認してください。
          </p>
        )}

        {analyzeError && (
          <p className="analysis-warning" role="alert">
            {analyzeError}
          </p>
        )}
      </div>

      <div className="result-pane">
        {session && session.projection && session.llmProjection ? (
          // keyed on the source sentence: progressive updates of the same request (syntax ->
          // grammar -> ReadingGuide) never remount the panel, so Tree pin / note / scroll stay.
          <AnalysisResultPanel
            key={session.sourceText}
            session={session}
            projection={session.projection}
            llmProjection={session.llmProjection}
            provider={provider}
            model={selectedModel}
            onRetryGrammar={handleRetryGrammar}
            onNoteChange={handleNoteChange}
            arrangement={columnsWorkspace ? 'columns' : 'single'}
          />
        ) : session ? (
          <p className="empty-note result-pending" role="status">構文を解析中…</p>
        ) : textWorkspace ? (
          // Wide windows: these blocks sit in the three result columns. Tall or narrow windows: the
          // workspace becomes one centered column -- guide, editor, examples (App.css).
          <>
            <div className="text-empty-main">
              <div className="text-empty-intro">
                <p className="result-empty-title">英文を入力して「解析する」を押してください</p>
                <ol className="result-empty-steps">
                  <li><span className="text-empty-step-layout is-columns">左の欄に</span>英文を入力または貼り付ける（数式は $…$、独立した数式は $$…$$ で囲む）</li>
                  <li>「解析する」を押す</li>
                  <li><span className="text-empty-step-layout is-columns">この列の</span>文の構造（Structure Tree）で行を指すかクリックして、その部分の読み方を確認する</li>
                </ol>
                <p className="result-empty-note text-empty-step-layout is-columns">左の列には英文・基本の骨格・自分の解釈（メモ）・参考訳、右の列には語彙と表現・語法が表示されます。</p>
                <p className="result-empty-note text-empty-step-layout is-single">解析結果には、英文・基本の骨格・自分の解釈（メモ）・参考訳、語彙と表現・語法が続きます。</p>
              </div>
              <SampleSentenceList onSelect={setTextDraft} />
            </div>
            <div className="text-empty-aside">
              <p className="text-empty-aside-title">語彙・表現・語法</p>
              <p className="result-empty-note">解析すると、この列に重要な語彙と表現・語法が表示されます。語彙は、文の構造で指している部分に合わせて絞り込まれます。</p>
            </div>
          </>
        ) : (
          <div className="result-empty">
            <p className="result-empty-title">英文を選んで解析すると、ここに結果が表示されます</p>
            <ol className="result-empty-steps">
              {inputMode === 'pdf' ? (
                <>
                  <li>論文のPDFを開く</li>
                  <li>読みたい英文をドラッグして選択する（ページや段をまたいでも選択できます）</li>
                  <li>「骨格を見る」を押す</li>
                </>
              ) : (
                <>
                  <li>英文を入力または貼り付ける（数式は $…$ で囲む）</li>
                  <li>「解析する」を押す</li>
                </>
              )}
            </ol>
            <p className="result-empty-note">文の骨格、文の構造（Structure Tree）、語彙、表現・語法、参考訳を確認できます。</p>
          </div>
        )}
      </div>
    </section>
  )

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <svg className="app-brand-mark" viewBox="0 0 20 20" aria-hidden="true">
            <rect x="2.5" y="2.5" width="15" height="15" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M6 7h8M6 10h5M6 13h6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <h1>Paper Grammar Tutor</h1>
        </div>

        <InputModeSelector mode={inputMode} onChange={setInputMode} />

        <div className="app-header-spacer" />

        {!textWorkspace && <LayoutModeSelector mode={workspaceLayout.mode} onChange={workspaceLayout.setMode} />}

        <button
          type="button"
          className={`floating-button${floatingAnalysis.isFloating ? ' is-active' : ''}`}
          onClick={() => void floatingAnalysis.open()}
          disabled={!floatingAnalysis.supported}
          title={floatingAnalysis.supported
            ? (inputMode === 'pdf' ? '解析結果を別の小さなウィンドウに表示し、PDFを画面いっぱいに使います' : '解析結果を別の小さなウィンドウに表示し、ほかのアプリで論文を読みながら参照できます')
            : 'このブラウザーはフローティング表示（Document Picture-in-Picture）に対応していません'}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="button-icon">
            <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
            <rect x="8" y="7.5" width="4.75" height="4.25" rx="0.75" fill="currentColor" />
          </svg>
          フローティング表示
        </button>

        <ConnectionMenu health={health} checking={checkingHealth} selectedModel={selectedModel} advisory={modelAdvisory}>
          <div className="settings-field">
            <label htmlFor="base-url">Ollama URL</label>
            <div className="settings-inline">
              <input
                id="base-url"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
              />
              <button type="button" onClick={handleApplyBaseUrl}>
                適用
              </button>
            </div>
          </div>
          <ConnectionStatus
            status={health}
            checking={checkingHealth}
            baseUrl={activeBaseUrl}
            onRefresh={() => void refreshConnection()}
          />
          <ModelSelector
            models={models}
            selectedModel={selectedModel}
            loading={modelsLoading}
            onSelect={setSelectedModel}
            onRefresh={() => void refreshModels()}
          />
          {TRANSLATION_MODEL && (
            <p className="settings-note">参考訳・専門用語の訳：PLaMo 3 Translate（Built with PLaMo）</p>
          )}
        </ConnectionMenu>
      </header>

      <main
        className={`app-main-pdf layout-${workspaceLayout.effective}${
          floatingAnalysis.isFloating ? ' floating-mode' : ''
        }${inputMode === 'text' ? ' text-only-mode' : ''}`}
      >
        {/* Prototype text-mode item 9: hidden via the `hidden` attribute, never conditionally
            unmounted -- PdfViewer owns its own doc/page/zoom state internally (see its own
            file), so switching to Text mode and back must not lose the loaded PDF or its
            scroll position. `hidden` only toggles `display: none`; the component instance,
            and everything it holds, stays alive underneath. */}
        <section className="pdf-pane" hidden={inputMode !== 'pdf'}>
          <PdfViewer
            ref={pdfViewerRef}
            onSelection={handlePdfSelection}
            onDocumentChange={handlePdfDocumentChange}
            onSelectionFailed={handlePdfSelectionFailed}
          />
          {selectionFailedMessage && (
            <p className="analysis-warning pdf-selection-warning" role="alert">
              {selectionFailedMessage}
            </p>
          )}
        </section>

        {!floatingAnalysis.isFloating && analysisWorkspace}

        {/* Text mode with the analysis floated: say where it went instead of an empty window */}
        {floatingAnalysis.isFloating && inputMode === 'text' && (
          <p className="floating-elsewhere">解析結果はフローティング表示のウィンドウに表示されています。</p>
        )}

      </main>
      {floatingAnalysis.pipWindow &&
        createPortal(
          analysisWorkspace,
          floatingAnalysis.pipWindow.document.body,
        )}

      <footer className="app-footer">
        <p>
          AIによる文法解析であり、常に正しいとは限りません。既知の限界は
          <code>README.md</code> を参照してください。
        </p>
        <nav className="legal-links" aria-label="Legal and source links">
          <a href="https://github.com/rime-remotesensing/paper-grammar-tutor" target="_blank" rel="noreferrer">
            Source
          </a>
          <a
            href="https://github.com/rime-remotesensing/paper-grammar-tutor/blob/main/LICENSE"
            target="_blank"
            rel="noreferrer"
          >
            License
          </a>
          {TRANSLATION_MODEL && (
            <>
              {/* Phase 7: the translation model's attribution (PLaMo Community License, Article 4) */}
              <a href="https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF" target="_blank" rel="noreferrer">
                Built with PLaMo
              </a>
              <a href="https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF/blob/main/LICENSE/ja" target="_blank" rel="noreferrer">
                PLaMo License
              </a>
            </>
          )}
        </nav>
      </footer>
    </div>
  )
}
