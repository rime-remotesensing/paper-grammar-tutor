/**
 * Phase 3E — an in-memory promise cache whose pending entries can be CANCELLED when nobody needs
 * them any more.
 *
 * Every caller of `run` passes its own AbortSignal. A pending entry counts the callers still
 * interested in it; when the last one aborts, the entry is cancelled -- its AbortController is
 * aborted (the provider then closes the HTTP request, so Ollama can stop generating) and the entry
 * is removed so a later request starts fresh. Cancellation waits `graceMs` first: a new request
 * for the SAME key arriving within that time (the same sentence analysed again, a panel that
 * remounts when Floating Analysis is toggled) takes the entry over and the generation continues
 * instead of being thrown away and restarted.
 *
 * A caller whose own signal aborts gets an AbortError right away, whatever happens to the shared
 * entry. A settled result is kept only when `keep` accepts it (failures are not cached), and a
 * cancelled run is never cached.
 */
export const CANCELLATION_GRACE_MS = 500

export class CancelledError extends Error {
  constructor(message = 'cancelled') {
    super(message)
    this.name = 'AbortError'
  }
}

export function isCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

interface Entry<T> {
  promise: Promise<T>
  controller: AbortController
  refs: number
  settled: boolean
  timer: ReturnType<typeof setTimeout> | null
}

export interface AbortableCacheStats {
  started: number
  shared: number
  cancelled: number
}

export class AbortableCache<T> {
  private entries = new Map<string, Entry<T>>()
  private readonly graceMs: number
  readonly stats: AbortableCacheStats = { started: 0, shared: 0, cancelled: 0 }

  constructor(graceMs: number = CANCELLATION_GRACE_MS) {
    this.graceMs = graceMs
  }

  clear(): void {
    for (const entry of this.entries.values()) if (entry.timer) clearTimeout(entry.timer)
    this.entries = new Map()
  }

  has(key: string): boolean {
    return this.entries.has(key)
  }

  /**
   * Returns the (shared) result for `key`, starting `factory` when there is no live entry.
   * `keep(result)` decides whether a settled result stays cached.
   */
  run(key: string, factory: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, keep: (value: T) => boolean = () => true): Promise<T> {
    if (signal?.aborted) return Promise.reject(new CancelledError())
    let entry = this.entries.get(key)
    if (entry && !entry.settled) {
      this.stats.shared++
      entry.refs++
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = null }
    } else if (!entry) {
      this.stats.started++
      const controller = new AbortController()
      const created: Entry<T> = { promise: undefined as unknown as Promise<T>, controller, refs: 1, settled: false, timer: null }
      created.promise = factory(controller.signal).then(
        (value) => {
          created.settled = true
          if ((controller.signal.aborted || !keep(value)) && this.entries.get(key) === created) this.entries.delete(key)
          return value
        },
        (error: unknown) => {
          created.settled = true
          if (this.entries.get(key) === created) this.entries.delete(key)
          throw error
        },
      )
      // a rejection is handled by whoever awaits; never an unhandled rejection from the cache itself
      created.promise.catch(() => undefined)
      this.entries.set(key, created)
      entry = created
    }
    const live = entry
    if (live.settled || !signal) return live.promise
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        this.release(key, live)
        reject(new CancelledError())
      }
      signal.addEventListener('abort', onAbort, { once: true })
      live.promise.then(
        (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
        (error: unknown) => { signal.removeEventListener('abort', onAbort); reject(error) },
      )
    })
  }

  private release(key: string, entry: Entry<T>): void {
    if (entry.settled) return
    entry.refs--
    if (entry.refs > 0 || entry.timer) return
    entry.timer = setTimeout(() => {
      entry.timer = null
      if (entry.refs > 0 || entry.settled) return
      this.stats.cancelled++
      entry.controller.abort()
      if (this.entries.get(key) === entry) this.entries.delete(key)
    }, this.graceMs)
  }
}
