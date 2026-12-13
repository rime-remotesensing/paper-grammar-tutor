export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434'

/** What the services run on: 'gpu' (compose.yaml) or 'cpu' (compose.cpu.yaml: every model on the CPU).
 * Read at build time from VITE_PGT_COMPUTE_MODE (compose.cpu.yaml sets it for the web image); evaluation
 * scripts running the code under Node may set the same name in the process environment. Unset or any
 * other value = 'gpu'. It selects the longer CPU waits below (the GPU values are unchanged) and which
 * OCR service the app accepts: a GPU build never uses a CPU OCR service, nor a CPU build a GPU one. */
export type ComputeMode = 'gpu' | 'cpu'

function configuredComputeMode(): ComputeMode {
  const vite = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PGT_COMPUTE_MODE
  const node = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_PGT_COMPUTE_MODE
  return (vite || node) === 'cpu' ? 'cpu' : 'gpu'
}

export const COMPUTE_MODE: ComputeMode = configuredComputeMode()
const CPU = COMPUTE_MODE === 'cpu'

export const DEFAULT_TEMPERATURE = 0.1

export const HEALTH_CHECK_TIMEOUT_MS = 5_000
export const LIST_MODELS_TIMEOUT_MS = 5_000
/** One Qwen call. CPU mode: qwen2.5:7b on the CPU reads the prompt and writes the answer several times
 * slower than on the GPU (measured in the CPU-mode evaluation, benchmark/cpu-mode-eval). */
export const GENERATE_TIMEOUT_MS = CPU ? 600_000 : 120_000

/** Passed as Ollama's `keep_alive` on every /api/chat call so the model stays resident in
 * memory between analyses instead of unloading on Ollama's 5-minute default and paying a
 * cold-load cost again on the next sentence. '30m' keeps it warm for a normal working
 * session without holding VRAM forever after the app is closed. */
export const OLLAMA_KEEP_ALIVE = '30m'

export const MAX_REPAIR_ATTEMPTS = 1

/** Phase 7: Ollama context (num_ctx) of every learning-support / Reading Guide call -- the same value
 * for both, so the model is never reloaded between them. Ollama's default (4096) truncated long
 * sentences' prompts (the rules first); 8192 leaves room for the parse facts. qwen2.5:7b's KV cache
 * grows ~57 KB per token: about +0.23 GB of GPU memory over 4096. */
export const LLM_CONTEXT_TOKENS = 8192

export const PDF_DEFAULT_SCALE = 1.25
export const PDF_MIN_SCALE = 0.5
export const PDF_MAX_SCALE = 3
export const PDF_SCALE_STEP = 0.25

/** How many leading pages to sample when checking whether a PDF has an extractable text layer. */
export const PDF_SCANNED_CHECK_SAMPLE_PAGES = 3
/** Below this many extracted characters (summed across the sampled pages), treat the PDF as scanned/no text layer. */
export const PDF_SCANNED_CHECK_MIN_CHARS = 20

/** Below this parameter count (in billions, parsed from the model name), show the "not recommended" advisory. */
export const MODEL_SIZE_ADVISORY_THRESHOLD_B = 4

/**
 * Trailing-slash URL pdf.js appends its wasm/JS decoder filenames to (jbig2.wasm,
 * openjpeg.wasm, qcms_bg.wasm, and their no-wasm JS fallbacks) when decoding embedded
 * JBIG2/JPX images and doing color management. Without this, pdf.js silently fails to
 * decode those images (console warnings only, no thrown error) and the page renders
 * blank — this bit real scanned PDFs during Prototype 1.1 testing. The files themselves
 * are pdfjs-dist's own prebuilt `wasm/` bundle, copied as-is into `public/pdfjs/wasm/`
 * so Vite serves them at a stable, unhashed path in both dev and build (see README for
 * the copy command; re-run it after bumping the pdfjs-dist version).
 */
export const PDF_WASM_URL = '/pdfjs/wasm/'

/** Render scale of the page image sent to PaddleOCR for "読み直す" (accuracy plateaued at 2x
 * in the OCR feasibility spikes; higher scales cost more time/memory). */
export const OCR_RENDER_SCALE = 2

/** Selection-rect-to-OCR-word matching tolerance in OCR-canvas pixels, carried over
 * unchanged from the Prototype 1.2C spike (see docs/design-notes.md). Reused by the
 * Paddle path too — the underlying geometry (selection rect vs. word bbox center) is the
 * same regardless of which engine produced the word boxes. */
export const OCR_MATCH_TOLERANCE_PX = 3

/**
 * Local-only PaddleOCR service (Prototype 1.4A/1.4B) — the primary OCR engine.
 * `services/paddle_ocr/` must be started manually in development (see its README); this
 * app never spawns it. 127.0.0.1 only, matching the service's own bind address — this is
 * never a configurable remote host.
 */
export const PADDLE_SERVICE_URL = 'http://127.0.0.1:8008'

/** `/health` should answer near-instantly if the service is up at all; a short timeout
 * here just bounds how long "OCRで読み直す" can hang before falling through to the
 * explicit "利用できません" state when the service isn't running. */
export const PADDLE_HEALTH_TIMEOUT_MS = 3_000

/** `/ocr/page` warm latency measured 0.47-1.06s across the pages tested in
 * Prototype 1.3B/1.4A; this leaves generous headroom (the service's model is already
 * loaded by the time `/health` reports `modelLoaded: true`, so a "cold" inference within
 * a session shouldn't occur) without leaving the user staring at a hung UI indefinitely
 * if the service becomes unresponsive mid-session. */
export const PADDLE_OCR_TIMEOUT_MS = CPU ? 120_000 : 10_000

/**
 * Render scale for the user-selected-line high-resolution second-pass (Prototype 1.5D).
 * Fixed at 6x per the Prototype 1.5B/1.5C benchmarks (2x/3x/4x page-wide scale changes
 * showed no meaningful accuracy gain — see docs/design-notes.md — but a 6x *targeted*
 * re-render of just the selected line(s), recognition-only, reliably recovered the
 * dropped-µ failure case with zero incorrect patches across the benchmarked corpus). Not
 * re-tuned here — re-validate against the same benchmark methodology before changing it.
 */
export const PADDLE_HIGH_RES_SCALE = 6

/**
 * Local-only PyMuPDF layout service (Prototype 2.4B-R6/R7/R8) — the selection-
 * reconstruction authority for cross-block/cross-page PDF text selection, replacing the
 * retired PDF.js-only geometry/typography heuristic (see docs/design-notes.md, Prototype
 * 2.4B-R1 through R8). `services/pymupdf_layout/` must be started manually in development
 * (see its README); the app never spawns it. 127.0.0.1 only, matching the service's own
 * bind address — never a configurable remote host. Port 8009, chosen to sit next to the
 * PaddleOCR service's 8008 without colliding.
 */
export const PYMUPDF_LAYOUT_SERVICE_URL = 'http://127.0.0.1:8009'

/** `/document/register` uploads the whole PDF once per document open; generous relative to
 * `/health` since it involves a real file upload + PyMuPDF opening the document. */
export const PYMUPDF_REGISTER_TIMEOUT_MS = 10_000

/**
 * Local-only Stanza syntax authority service (Prototype 2.6G1) — the canonical S/V/O/C
 * syntax authority (see docs/design-notes.md, Prototype 2.6F/2.6G1). `services/
 * stanza_syntax/` must be started manually in development (see its README); the app never
 * spawns it. 127.0.0.1 only, matching the service's own bind address. Port 8010, chosen to
 * sit next to the PyMuPDF (8009) / PaddleOCR (8008) services without colliding.
 */
export const STANZA_SYNTAX_SERVICE_URL = 'http://127.0.0.1:8010'

/**
 * Phase 5 — the parser model configuration the app expects from the syntax service (default: Bt,
 * adopted in Phase 5)
 * (services/stanza_syntax/main.py STANZA_MODEL, set by the service's PGT_STANZA_MODEL):
 *  - 'default'      Stanza `default` package (tokenize / lemma / pos / depparse, charlm models);
 *  - 'accurate-dep' Bt: `default`'s tokenizer and lemmatizer + `default_accurate`'s electra-large
 *                   pos and depparse.
 * It is part of every syntax cache key, and a response from a service running another model is
 * rejected as "syntax unavailable" instead of being mixed into the cache. Switching back to the
 * previous model = set PGT_STANZA_MODEL=default (it drives both the web build and the service).
 */
export type StanzaSyntaxModel = 'default' | 'accurate-dep'

/** Read at build time from VITE_PGT_STANZA_MODEL (compose passes PGT_STANZA_MODEL, the same variable
 * that selects the service's model); evaluation scripts running the code under Node may set the same
 * name in the process environment. Unset = 'accurate-dep' (Bt). Any other value is kept as is, so the client
 * rejects every response (a visible 'syntax unavailable') instead of silently using another model. */
function configuredStanzaModel(): string {
  const vite = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PGT_STANZA_MODEL
  const node = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_PGT_STANZA_MODEL
  return vite || node || 'accurate-dep'
}

export const STANZA_SYNTAX_MODEL: StanzaSyntaxModel | string = configuredStanzaModel()

/** Phase 7: the Ollama model the app selects by default when it is installed -- read at build time
 * from VITE_PGT_OLLAMA_MODEL (compose passes PGT_OLLAMA_MODEL, the same variable scripts/start.ps1
 * pulls). Without it the first listed model was taken, and Ollama lists the most recently pulled
 * model first, so pulling another model silently changed the app's default. */
function configuredOllamaModel(): string {
  const vite = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PGT_OLLAMA_MODEL
  const node = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_PGT_OLLAMA_MODEL
  return vite || node || 'qwen2.5:7b-instruct'
}

export const PREFERRED_OLLAMA_MODEL: string = configuredOllamaModel()

/** Phase 7: the translation model -- PLaMo 3 Translate, served by its own Ollama (compose service
 * `ollama-translate`, CPU, a newer Ollama than the Qwen service: PLaMo 3 needs a llama.cpp with the
 * plamo3 tokenizer). It writes the reference translation and the Japanese of the technical terms;
 * Qwen keeps the vocabulary choice, notes and expressions. Read at build time like the model above
 * (VITE_PGT_TRANSLATION_OLLAMA_URL / VITE_PGT_TRANSLATION_MODEL); the model 'off' disables it, and an
 * unreachable server or a failed call falls back to Qwen's own translation. */
function configuredTranslation(name: 'VITE_PGT_TRANSLATION_OLLAMA_URL' | 'VITE_PGT_TRANSLATION_MODEL', fallback: string): string {
  const vite = (import.meta as { env?: Record<string, string | undefined> }).env?.[name]
  const node = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name]
  return vite || node || fallback
}

export const TRANSLATION_OLLAMA_BASE_URL: string = configuredTranslation('VITE_PGT_TRANSLATION_OLLAMA_URL', 'http://localhost:11436')
const translationModel = configuredTranslation('VITE_PGT_TRANSLATION_MODEL', 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M')
export const TRANSLATION_MODEL: string | null = translationModel === 'off' ? null : translationModel
/** One translation call (a sentence or a term). CPU inference takes 0.3-2 s; the first call also loads
 * the model (~10 s). */
export const TRANSLATION_TIMEOUT_MS = CPU ? 120_000 : 30_000
/** Reachability check of the translation service before translating (Ollama answers /api/version at
 * once, even while it is loading a model). A stopped or unreachable service then falls back to Qwen
 * within this time instead of the translation timeout above. */
export const TRANSLATION_CONNECT_TIMEOUT_MS = 3_000
/** A successful reachability check is reused for this long: the calls of one analysis (the sentence,
 * then its terms a few seconds later) share it, while a service stopped between two analyses is still
 * noticed at once. The check itself takes a few milliseconds. */
export const TRANSLATION_REACHABLE_TTL_MS = 5_000
/** The translation model stays loaded (~2 GB RAM, no VRAM): a cold load on the CPU after an idle period
 * made the first calls take 15-27 s in the Phase 7 evaluation (they then fall back to Qwen's text). */
export const TRANSLATION_KEEP_ALIVE = '24h'
/** CPU threads of a translation call. llama.cpp's default (every logical core, 20 here) stalls whenever
 * anything else runs: a sentence + 4 terms took 11-47 s at 20 threads and 2.5-3.6 s at 6-12 threads
 * (Phase 7 measurement, with and without a concurrent Qwen generation); 8 leaves cores to Stanza. */
export const TRANSLATION_CPU_THREADS = 8

/** A single-sentence dependency parse; generous relative to `/health` for CPU-only inference
 * on very long (80+ word) sentences. */
export const STANZA_SYNTAX_ANALYZE_TIMEOUT_MS = CPU ? 60_000 : 15_000


/** `/layout/selection` measured 3-72ms across every fixture tested in Prototype 2.4B-R7 —
 * this leaves generous headroom without leaving the user staring at a hung selection
 * indefinitely if the service becomes unresponsive mid-session. */
export const PYMUPDF_SELECTION_TIMEOUT_MS = CPU ? 60_000 : 5_000

/** Phase 6.2: `/layout/formula` -- ~0.5 s per formula once the formula model is loaded; the
 * first request of a session loads it (~10 s), the very first one also downloads it once. */
export const PYMUPDF_FORMULA_TIMEOUT_MS = CPU ? 900_000 : 180_000

/**
 * Padding added around each selected line's bbox before cropping for the high-res
 * second-pass, as a fraction of that line's own character height. Validated at 10% in
 * Prototype 1.5B/1.5C/1.5D and this remains the production value.
 *
 * Prototype 1.5E found a real failure case ("Data was recorded...", Reno) where 10%
 * padding was insufficient for a *recognition-only* model to keep a µ it otherwise
 * dropped. Raising padding to 20% (1.5F) or adding a synthetic blank-margin border at
 * 10%+10% (1.5G) both fixed that case but introduced new dropped-µ/decimal-point
 * failures elsewhere (dense multi-line captions on Reno p11) — both were rejected. The
 * actual fix (1.5H/1.5I) was not a padding change at all: the selected-line second-pass
 * now runs through the same full det+rec pipeline `/ocr/page` uses (see
 * `PADDLE_LINES_TIMEOUT_MS` below), not a separate recognition-only model, which
 * resolved the 1.5E failure case without the padding-driven regressions. See
 * docs/design-notes.md, Prototype 1.5E-1.5I.
 */
export const PADDLE_HIGH_RES_PADDING_FRAC = 0.1

/** `/ocr/lines` now runs the selected line crop(s) through the same full det+rec
 * PP-OCRv6 pipeline `/ocr/page` uses (Prototype 1.5I) — not a separate recognition-only
 * model, which Prototype 1.5H found to be less accurate on line crops despite being
 * faster. Measured ~35ms/line once warm (vs ~13ms/line for the recognition-only
 * approach it replaced) — still small next to the 6x render's own cost on a cache miss,
 * so the timeout is not cut tight. */
export const PADDLE_LINES_TIMEOUT_MS = CPU ? 60_000 : 10_000
