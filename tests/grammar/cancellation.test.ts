import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AbortableCache, CANCELLATION_GRACE_MS, isCancellation } from '../../src/llm/abortableCache.ts'
import { OllamaProvider } from '../../src/llm/providers/ollama/OllamaProvider.ts'
import { analyzeLearningSupportTrack, learningSupportCacheStats, resetLearningSupportCache } from '../../src/features/grammar/domain/learningSupportTrack.ts'
import type { GenerateStructuredRequest, LLMProvider } from '../../src/llm/types.ts'

/** A factory whose promise the test settles, recording the signal it was given. */
function controllable<T>() {
  const calls: Array<{ signal: AbortSignal; resolve: (v: T) => void; reject: (e: unknown) => void }> = []
  const factory = (signal: AbortSignal) => new Promise<T>((resolve, reject) => { calls.push({ signal, resolve, reject }) })
  return { calls, factory }
}
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('Phase 3E AbortableCache', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('two callers share one run; one cancelling does not stop it for the other', async () => {
    const cache = new AbortableCache<string>()
    const { calls, factory } = controllable<string>()
    const a = new AbortController()
    const b = new AbortController()
    const pa = cache.run('k', factory, a.signal)
    const pb = cache.run('k', factory, b.signal)
    expect(calls).toHaveLength(1)
    a.abort()
    await expect(pa).rejects.toSatisfy(isCancellation)
    vi.advanceTimersByTime(CANCELLATION_GRACE_MS * 2)
    expect(calls[0]!.signal.aborted).toBe(false)
    calls[0]!.resolve('done')
    await expect(pb).resolves.toBe('done')
  })

  it('when every caller cancels, the run is aborted after the grace period and not cached', async () => {
    const cache = new AbortableCache<string>()
    const { calls, factory } = controllable<string>()
    const a = new AbortController()
    const pa = cache.run('k', factory, a.signal)
    a.abort()
    await expect(pa).rejects.toSatisfy(isCancellation)
    expect(calls[0]!.signal.aborted).toBe(false) // grace period
    vi.advanceTimersByTime(CANCELLATION_GRACE_MS)
    expect(calls[0]!.signal.aborted).toBe(true)
    expect(cache.has('k')).toBe(false)
    expect(cache.stats.cancelled).toBe(1)
    cache.run('k', factory)
    expect(calls).toHaveLength(2) // a fresh run
  })

  it('the same key requested again within the grace period takes the run over (no restart)', async () => {
    const cache = new AbortableCache<string>()
    const { calls, factory } = controllable<string>()
    const a = new AbortController()
    void cache.run('k', factory, a.signal).catch(() => undefined)
    a.abort()
    vi.advanceTimersByTime(CANCELLATION_GRACE_MS / 2)
    const p2 = cache.run('k', factory, new AbortController().signal)
    vi.advanceTimersByTime(CANCELLATION_GRACE_MS * 2)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.signal.aborted).toBe(false)
    calls[0]!.resolve('kept')
    await expect(p2).resolves.toBe('kept')
  })

  it('keeps an accepted result, drops a rejected or unaccepted one', async () => {
    const cache = new AbortableCache<string>()
    let n = 0
    const factory = async () => `r${++n}`
    expect(await cache.run('ok', factory, undefined, () => true)).toBe('r1')
    expect(await cache.run('ok', factory, undefined, () => true)).toBe('r1')
    expect(await cache.run('bad', factory, undefined, () => false)).toBe('r2')
    expect(await cache.run('bad', factory, undefined, () => false)).toBe('r3')
    await expect(cache.run('err', async () => { throw new Error('x') })).rejects.toThrow('x')
    expect(cache.has('err')).toBe(false)
  })

  it('an already-aborted caller is rejected without starting anything', async () => {
    const cache = new AbortableCache<string>()
    const { calls, factory } = controllable<string>()
    const a = new AbortController()
    a.abort()
    await expect(cache.run('k', factory, a.signal)).rejects.toSatisfy(isCancellation)
    expect(calls).toHaveLength(0)
  })
})

describe('Phase 3E OllamaProvider closes the HTTP request on cancellation', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('aborting the request signal aborts fetch and rejects with an AbortError (not a provider error)', async () => {
    let fetchSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      fetchSignal = init.signal ?? undefined
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const provider = new OllamaProvider('http://ollama.invalid')
    const controller = new AbortController()
    const pending = provider.generateStructured({ model: 'm', systemPrompt: 's', userPrompt: 'u', jsonSchema: {}, temperature: 0, signal: controller.signal })
    await flush()
    controller.abort()
    await expect(pending).rejects.toSatisfy(isCancellation)
    expect(fetchSignal?.aborted).toBe(true)
  })
})

describe('Phase 3E learning-support track cancellation', () => {
  beforeEach(() => { vi.useFakeTimers(); resetLearningSupportCache() })
  afterEach(() => vi.useRealTimers())

  it('a superseded request stops waiting at once; the LLM call is aborted after the grace period', async () => {
    const requests: GenerateStructuredRequest[] = []
    const provider: LLMProvider = {
      async listModels() { return [] },
      async healthCheck() { return { ok: true, message: 'ok' } },
      generateStructured(request) {
        requests.push(request)
        return new Promise((_resolve, reject) => request.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
      },
    }
    const controller = new AbortController()
    const pending = analyzeLearningSupportTrack({ provider, model: 'm', sentence: 'It works.', temperature: 0.1, signal: controller.signal })
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    expect(await pending).toEqual({ success: false, error: 'cancelled' })
    expect(requests[0]!.signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(CANCELLATION_GRACE_MS)
    expect(requests[0]!.signal?.aborted).toBe(true)
    expect(learningSupportCacheStats().cancelled).toBeGreaterThanOrEqual(1)
  })
})
