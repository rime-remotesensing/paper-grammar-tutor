/**
 * Phase 2C browser measurement — minimal Chrome DevTools Protocol client (Node's built-in
 * WebSocket; no extra dependency) plus the page helpers shared by browser-timeline.ts and
 * browser-faults.ts. Chrome runs headless with a throw-away profile directory given by the
 * caller (session.ts); no browser security feature is disabled (the app is served by the measurement dev
 * server, vite.measure.config.mjs, which proxies the Stanza service same-origin).
 */
import { spawn, type ChildProcess } from 'node:child_process'

export interface Cdp {
  send: (method: string, params?: Record<string, unknown>) => Promise<any>
  on: (method: string, handler: (params: any) => void) => () => void
  close: () => void
}

export async function connect(wsUrl: string): Promise<Cdp> {
  const ws = new WebSocket(wsUrl)
  await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = (e) => reject(e) })
  let id = 0
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  const handlers = new Map<string, Set<(p: any) => void>>()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data))
    if (msg.id !== undefined) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) p?.reject(new Error(`${msg.error.message} ${msg.error.data ?? ''}`))
      else p?.resolve(msg.result)
    } else if (msg.method) {
      for (const h of handlers.get(msg.method) ?? []) h(msg.params)
    }
  }
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => {
      const n = ++id
      pending.set(n, { resolve, reject })
      ws.send(JSON.stringify({ id: n, method, params }))
    }),
    on: (method, handler) => {
      if (!handlers.has(method)) handlers.set(method, new Set())
      handlers.get(method)!.add(handler)
      return () => handlers.get(method)!.delete(handler)
    },
    close: () => ws.close(),
  }
}

/** PGT_E2E_PROXY=host:port: the browser reaches the app and its services (fixed local ports) through
 * this proxy, e.g. benchmark/cpu-mode-eval/netproxy.py in the network of a stack run beside the product.
 * Scripts call it through session.ts (startChrome), which chooses the profile folder and cleans up. On
 * POSIX Chrome gets its own process group, so that its child processes can be stopped with it. */
export async function launchChrome(chromePath: string, profileDir: string, port: number): Promise<ChildProcess> {
  const proxy = process.env.PGT_E2E_PROXY ? [`--proxy-server=${process.env.PGT_E2E_PROXY}`, '--proxy-bypass-list=<-loopback>'] : []
  const child = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, ...proxy,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1400,1000', 'about:blank',
  ], { stdio: 'ignore', detached: process.platform !== 'win32' })
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) return child } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100))
  }
  child.kill()
  throw new Error('Chrome did not start')
}

/** Opens a fresh tab (fresh JS heap: every in-memory cache of the app is empty). */
export async function newPage(port: number, url: string): Promise<{ cdp: Cdp; targetId: string }> {
  const r = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })
  const t = await r.json() as { webSocketDebuggerUrl: string; id: string }
  const cdp = await connect(t.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Network.enable')
  const loaded = new Promise<void>((resolve) => { const off = cdp.on('Page.loadEventFired', () => { off(); resolve() }) })
  await cdp.send('Page.navigate', { url })
  await loaded
  return { cdp, targetId: t.id }
}

export async function closePage(port: number, page: { cdp: Cdp; targetId: string }) {
  page.cdp.close()
  await fetch(`http://127.0.0.1:${port}/json/close/${page.targetId}`)
}

/** PGT_E2E_WAIT_SCALE=n: every wait of the browser checks (evaluate and __pgt.waitFor) is n times longer,
 * for a stack that answers more slowly than the GPU product, such as the CPU mode. */
const WAIT_SCALE = Number(process.env.PGT_E2E_WAIT_SCALE ?? '1') || 1

export async function evaluate<T = any>(cdp: Cdp, expression: string, timeoutMs = 180000): Promise<T> {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: timeoutMs * WAIT_SCALE })
  if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
  return r.result.value as T
}

/** In-page helpers (installed once per page). Everything is found by visible text / roles the
 * user also sees; React-controlled inputs are set through the native value setter + input event. */
export const PAGE_HELPERS = String.raw`
window.__pgt = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  async waitFor(fn, timeoutMs = 60000) {
    timeoutMs *= ${WAIT_SCALE}
    const t = performance.now()
    for (;;) { const v = fn(); if (v) return v; if (performance.now() - t > timeoutMs) throw new Error('timeout waiting'); await new Promise((r) => setTimeout(r, 25)) }
  },
  button(label) { return [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label) },
  setValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  },
  section(title) { return [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent.trim() === title) },
  async prepare(model) {
    const select = await this.waitFor(() => { const s = document.getElementById('model-select'); return s && [...s.options].some((o) => o.value === model) ? s : null })
    if (select.value !== model) this.setValue(select, model)
    this.button('テキストを解析')?.click()
    await this.waitFor(() => document.getElementById('sentence-input'))
  },
  analyzeButton() { return [...document.querySelectorAll('.sentence-input-controls button')][0] },
  /** Visible state of every result area. */
  state() {
    const sk = this.section('基本の骨格')
    const vocab = document.querySelector('.contextual-vocabulary')
    const expr = document.querySelector('.expression-section')
    const details = [...document.querySelectorAll('details')].find((d) => d.querySelector('summary')?.textContent.includes('参考訳'))
    const translation = details ? [...details.children].filter((c) => c.tagName !== 'SUMMARY').map((c) => c.textContent.trim()).join(' ') : null
    const english = document.querySelector('.source-reference-text')?.textContent ?? null
    return {
      skeleton: sk ? (sk.querySelector('.syntax-kind') ? 'structure' : sk.querySelector('.analysis-warning') ? 'notice' : sk.textContent.includes('構文を解析中') ? 'loading' : 'other') : 'absent',
      kind: sk?.querySelector('.syntax-kind strong')?.textContent ?? null,
      skeletonText: sk?.querySelector('dl')?.textContent ?? null,
      tree: document.querySelector('.structure-tree button') ? 'interactive' : 'none',
      vocabulary: !vocab ? 'absent' : vocab.textContent.includes('語彙を生成中') ? 'loading' : vocab.querySelector('.analysis-warning') ? 'error' : 'shown',
      expressions: !expr ? 'absent' : expr.textContent.includes('表現を解析中') ? 'loading' : expr.querySelector('.analysis-warning') ? 'error' : 'shown',
      translation: translation === null ? 'absent' : translation.includes('参考訳を生成中') ? 'loading' : translation.includes('作成できませんでした') ? 'error' : translation.includes('生成されていません') ? 'empty' : 'shown',
      translationText: translation,
      english,
      appError: document.querySelector('.input-pane .analysis-warning')?.textContent ?? null,
      button: this.analyzeButton()?.textContent ?? null,
    }
  },
  /** Clicks analyze and records, per area, the first DOM commit time and the next-frame (paint) time. */
  measure(timeoutMs = 150000) {
    const marks = {}
    const rafMark = (name) => requestAnimationFrame(() => requestAnimationFrame(() => { marks[name + 'Paint'] = performance.now() - t0 }))
    const checks = {
      skeleton: (s) => s.skeleton === 'structure' || s.skeleton === 'notice',
      tree: (s) => s.tree === 'interactive',
      vocabulary: (s) => s.vocabulary === 'shown' || s.vocabulary === 'error',
      readingGuide: (s) => s.expressions === 'shown' || s.expressions === 'error',
      translation: (s) => s.translation === 'shown' || s.translation === 'empty' || s.translation === 'error',
    }
    let t0 = 0
    return new Promise((resolve) => {
      const check = () => {
        const s = this.state()
        for (const [name, ok] of Object.entries(checks)) if (marks[name] === undefined && ok(s)) { marks[name] = performance.now() - t0; rafMark(name) }
        const done = ['skeleton', 'vocabulary', 'readingGuide', 'translation'].every((n) => marks[n] !== undefined) || s.appError
        if (done) { observer.disconnect(); clearTimeout(timer); setTimeout(() => resolve({ marks, final: this.state() }), 150) }
      }
      const observer = new MutationObserver(check)
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
      const timer = setTimeout(() => { observer.disconnect(); resolve({ marks, final: this.state(), timedOut: true }) }, timeoutMs)
      t0 = performance.now()
      this.analyzeButton().click()
    })
  },
}
`
