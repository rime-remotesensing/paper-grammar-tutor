import {
  TRANSLATION_CONNECT_TIMEOUT_MS,
  TRANSLATION_CPU_THREADS,
  TRANSLATION_KEEP_ALIVE,
  TRANSLATION_REACHABLE_TTL_MS,
  TRANSLATION_TIMEOUT_MS,
} from '../../../config/settings.ts'
import { CancelledError } from '../../abortableCache.ts'
import { recordOllamaCall } from '../../timing.ts'
import { LLMProviderError, TranslationModelMissingError, type TranslationRequest, type Translator } from '../../types.ts'

/**
 * Phase 7 — PLaMo 3 Translate through Ollama, in the official PFML3 translation format
 * (huggingface.co/pfnet/plamo-3-translate-2b-GGUF): the raw prompt goes to `/api/generate` with
 * `raw: true`, greedy decoding and the format's stop tags. The model is not instruction-tuned: it
 * receives only the text (and, for a term, the sentence as `context`), never a prompt.
 */
const TAG = '<|plamo:tag|>'
const STOP = ['<|plamo:tag|>', '<|plamo:bos|>']

export function buildPlamoTranslationPrompt(input: string, context?: string): string {
  return `${TAG}dataset<|plamo:msg|>translation`
    + (context ? `${TAG}context<|plamo:msg|>${context}` : '')
    + `${TAG}input<|plamo:msg|>${input}`
    + `${TAG}output<|plamo:key|>lang<|plamo:val|>ja<|plamo:msg|>`
}

interface OllamaGenerateResponse {
  response?: string
  prompt_eval_count?: number
  eval_count?: number
  total_duration?: number
  load_duration?: number
  prompt_eval_duration?: number
  eval_duration?: number
}

export class PlamoTranslator implements Translator {
  readonly model: string
  private readonly baseUrl: string
  /** When the last successful reachability check ended (performance.now()); 0 = none valid. */
  private reachableAt = 0
  /** The reachability check in flight, shared by the calls of one analysis. */
  private reachability: Promise<boolean> | null = null

  constructor(baseUrl: string, model: string) {
    this.baseUrl = baseUrl
    this.model = model
  }

  /** Whether the translation service answers, checked with a short timeout (a stopped service, or a
   * connection that hangs, must not hold the translation for the full inference timeout). A success
   * is reused for TRANSLATION_REACHABLE_TTL_MS; a failure is never remembered, so the next analysis
   * checks again (the service may be back). */
  private isReachable(): Promise<boolean> {
    if (this.reachableAt > 0 && performance.now() - this.reachableAt < TRANSLATION_REACHABLE_TTL_MS) return Promise.resolve(true)
    this.reachability ??= fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(TRANSLATION_CONNECT_TIMEOUT_MS) })
      .then((res) => res.ok, () => false)
      .then((ok) => {
        this.reachableAt = ok ? performance.now() : 0
        this.reachability = null
        return ok
      })
    return this.reachability
  }

  async translate(request: TranslationRequest): Promise<string> {
    const startedAt = performance.now()
    if (!(await this.isReachable())) {
      if (request.signal?.aborted) throw new CancelledError()
      throw new LLMProviderError('Could not reach the translation model')
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TRANSLATION_TIMEOUT_MS)
    const onAbort = () => controller.abort()
    if (request.signal?.aborted) controller.abort()
    else request.signal?.addEventListener('abort', onAbort, { once: true })
    let data: OllamaGenerateResponse
    try {
      const res = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt: buildPlamoTranslationPrompt(request.input, request.context),
          raw: true,
          stream: false,
          options: { temperature: 0, num_ctx: 4096, num_predict: 1024, num_thread: TRANSLATION_CPU_THREADS, stop: STOP },
          keep_alive: TRANSLATION_KEEP_ALIVE,
        }),
        signal: controller.signal,
      })
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        const message = `Translation model responded with HTTP ${res.status}: ${body.slice(0, 200)}`
        throw res.status === 404 ? new TranslationModelMissingError(message) : new LLMProviderError(message)
      }
      data = (await res.json()) as OllamaGenerateResponse
    } catch (err) {
      if (request.signal?.aborted) throw new CancelledError()
      // a failed connection: check reachability again before the next call
      this.reachableAt = 0
      if (err instanceof LLMProviderError) throw err
      throw new LLMProviderError(err instanceof DOMException && err.name === 'AbortError' ? 'Translation model did not respond in time (timeout)' : 'Could not reach the translation model', err)
    } finally {
      clearTimeout(timer)
      request.signal?.removeEventListener('abort', onAbort)
    }
    if (typeof data.response !== 'string') throw new LLMProviderError('Translation model response did not contain text')
    const ms = (ns: number | undefined) => (typeof ns === 'number' ? ns / 1_000_000 : null)
    recordOllamaCall({
      label: request.callLabel ?? 'translation',
      model: this.model,
      wallMs: performance.now() - startedAt,
      promptTokens: typeof data.prompt_eval_count === 'number' ? data.prompt_eval_count : null,
      outputTokens: typeof data.eval_count === 'number' ? data.eval_count : null,
      totalDurationMs: ms(data.total_duration),
      loadDurationMs: ms(data.load_duration),
      promptEvalDurationMs: ms(data.prompt_eval_duration),
      evalDurationMs: ms(data.eval_duration),
    })
    return data.response.trim()
  }
}
