export interface ModelInfo {
  name: string
  sizeBytes: number | null
}

export interface HealthStatus {
  ok: boolean
  message: string
}

export interface GenerateStructuredRequest {
  model: string
  systemPrompt: string
  userPrompt: string
  /** JSON Schema describing the required output shape, passed to the provider's structured-output mode. */
  jsonSchema: Record<string, unknown>
  temperature: number
  /** Investigation-only instrumentation label identifying which analyzer/repair-attempt this
   * request is (e.g. "grammar-analysis.initial", "grammar-analysis.repair.1"). Purely
   * diagnostic -- providers may ignore it; it never affects the request sent to the LLM. */
  callLabel?: string
  /** Phase 3E: aborting it cancels the request. The provider closes the HTTP request and rejects
   * with an AbortError (llm/abortableCache.ts CancelledError) instead of a provider error. */
  signal?: AbortSignal
  /** Context length (tokens) for this request (Ollama `num_ctx`). Absent: the server default.
   * Changing it makes Ollama reload the model with that context. */
  contextTokens?: number
}

export interface GenerateStructuredResult {
  rawText: string
  elapsedMs: number
  /**
   * Ollama /api/chat-reported metrics, only when the provider actually returned them.
   * Explicitly null (never fabricated/estimated) when unavailable -- see OllamaProvider.ts.
   * Durations are converted from Ollama's nanoseconds to milliseconds.
   */
  promptTokens?: number | null
  outputTokens?: number | null
  totalDurationMs?: number | null
  loadDurationMs?: number | null
  promptEvalDurationMs?: number | null
  evalDurationMs?: number | null
}

/**
 * Boundary between the app and a specific LLM backend. GrammarAnalyzer and the UI
 * depend only on this interface, never on Ollama-specific request/response shapes,
 * so a future provider can be added without touching analysis logic or components.
 */
export interface LLMProvider {
  listModels(): Promise<ModelInfo[]>
  healthCheck(): Promise<HealthStatus>
  generateStructured(request: GenerateStructuredRequest): Promise<GenerateStructuredResult>
}

/** Phase 7: a translation-only model (PLaMo 3 Translate). It takes text, never instructions. */
export interface TranslationRequest {
  /** The text to translate into Japanese. */
  input: string
  /** Surrounding text that decides the sense of `input` (the sentence, for a term). */
  context?: string
  signal?: AbortSignal
  callLabel?: string
}

export interface Translator {
  readonly model: string
  /** The Japanese translation; rejects on a provider error or a cancellation. */
  translate(request: TranslationRequest): Promise<string>
}

export class LLMProviderError extends Error {
  readonly cause?: unknown

  constructor(message: string, cause?: unknown) {
    super(message)
    this.cause = cause
    this.name = 'LLMProviderError'
  }
}

/** Phase 7: the translation model is not installed on the translation service (Ollama HTTP 404) --
 * the user has not downloaded it (e.g. has not accepted the PLaMo Community License). Unlike an
 * unreachable or still-loading service, this is not a temporary failure. */
export class TranslationModelMissingError extends LLMProviderError {
  constructor(message: string) {
    super(message)
    this.name = 'TranslationModelMissingError'
  }
}
