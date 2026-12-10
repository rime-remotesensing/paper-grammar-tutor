/**
 * Phase 6.1 — PDF selection in a real (headless) Chrome: each scenario drags with real mouse
 * events from the first character of `start` to the last character of `end` (or the reverse),
 * scrolling the PDF while the button is held when the end is on another page, and records what
 * the English editor (#sentence-input) finally holds, compared with the expected text.
 *
 * node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5188 --papers <dir>
 *   --scenarios benchmark/local-data/phase6-eval/pdf-scenarios.json --out <results.json> [--only id1,id2]
 *   [--floating]  (also run with the analysis area in the Floating Analysis window)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { closePage, evaluate, launchChrome, newPage, PAGE_HELPERS, type Cdp } from '../safety-eval/browser/cdp.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const url = need('url'), papers = need('papers'), out = need('out')
const chrome = arg('chrome') ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const profile = arg('profile') ?? path.join(tmpdir(), 'pgt-phase6-chrome-profile')
const only = arg('only')?.split(',')
const floating = process.argv.includes('--floating')
const trace = process.argv.includes('--trace')
const port = Number(arg('port') ?? '9361')
const js = JSON.stringify

interface Scenario { id: string; file: string; start: { page: number; text: string; occurrence?: number }; end: { page: number; text: string; occurrence?: number }; reverse?: boolean; expected: string; note?: string }
const scenarios: Scenario[] = JSON.parse(readFileSync(need('scenarios'), 'utf8')).filter((s: Scenario) => !only || only.includes(s.id))

/** In-page: make page `n` render, find `text` in its text layer, return the viewport point of its
 * first (edge 'start') or last (edge 'end') character. */
const LOCATE = String.raw`
window.__locate = async (n, text, edge, occurrence = 0) => {
  const page = document.querySelector('[data-page-number="' + n + '"]')
  page.scrollIntoView({ block: 'nearest' })
  await __pgt.waitFor(() => page.querySelector('.textLayer span'), 20000)
  const spans = [...page.querySelectorAll('.textLayer span')].filter((s) => s.firstChild && s.firstChild.nodeType === 3)
  // the text may be split over adjacent spans: search the concatenation
  let all = '', map = []
  for (const s of spans) { for (let i = 0; i < s.firstChild.data.length; i++) map.push([s.firstChild, i]); all += s.firstChild.data }
  let at = all.indexOf(text)
  for (let k = 0; k < occurrence && at >= 0; k++) at = all.indexOf(text, at + 1)
  if (at < 0) throw new Error('text not found on page ' + n + ': ' + text)
  const [node, off] = map[edge === 'start' ? at : at + text.length - 1]
  const r = document.createRange(); r.setStart(node, off); r.setEnd(node, off + 1)
  node.parentElement.scrollIntoView({ block: 'center' })
  await __pgt.sleep(150)
  const b = r.getBoundingClientRect()
  return { x: edge === 'start' ? b.left + Math.min(1, b.width / 3) : b.right + 0.5, y: b.top + b.height / 2 }
}`

async function drag(cdp: Cdp, s: Scenario) {
  const [from, to] = s.reverse ? [{ ...s.end, edge: 'end' }, { ...s.start, edge: 'start' }] : [{ ...s.start, edge: 'start' }, { ...s.end, edge: 'end' }]
  const p1 = await evaluate(cdp, `__locate(${from.page}, ${js(from.text)}, ${js(from.edge)}, ${from.occurrence ?? 0})`)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x, y: p1.y })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p1.x, y: p1.y, button: 'left', buttons: 1, clickCount: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x + (s.reverse ? -3 : 3), y: p1.y, button: 'left', buttons: 1 })
  // scroll to the other end while the button is held (programmatic scroll = the user's wheel)
  const p2 = await evaluate(cdp, `__locate(${to.page}, ${js(to.text)}, ${js(to.edge)}, ${to.occurrence ?? 0})`)
  for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p2.x + ((10 - k) * (s.reverse ? 2 : -2)), y: p2.y, button: 'left', buttons: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p2.x, y: p2.y, button: 'left', buttons: 0, clickCount: 1 })
}

const norm = (t: string) => t.replace(/\s+/g, ' ').trim()

/** Word-level diff summary: words missing from / extra in the result (multiset), and order. */
function compare(expected: string, actual: string) {
  const e = norm(expected).split(' '), a = norm(actual).split(' ')
  const count = (xs: string[]) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())
  const ce = count(e), ca = count(a)
  const missing = [...ce].flatMap(([w, n]) => Array(Math.max(0, n - (ca.get(w) ?? 0))).fill(w))
  const extra = [...ca].flatMap(([w, n]) => Array(Math.max(0, n - (ce.get(w) ?? 0))).fill(w))
  return { exact: norm(expected) === norm(actual), missing, extra }
}

const proc = await launchChrome(chrome, profile, port)
const results: any[] = []
try {
  for (const s of scenarios) {
    const page = await newPage(port, url)
    const cdp = page.cdp
    const errors: string[] = []
    cdp.on('Runtime.exceptionThrown', (e: any) => errors.push(e.exceptionDetails?.exception?.description ?? 'exception'))
    const traces: string[] = []
    if (trace) cdp.on('Runtime.consoleAPICalled', (e: any) => { const t = e.args.map((a: any) => a.value !== undefined ? (typeof a.value === 'string' ? a.value : JSON.stringify(a.value)) : a.preview ? JSON.stringify(Object.fromEntries((a.preview.properties ?? []).map((q: any) => [q.name, q.value]))) : a.description).join(' '); if (t.includes('PGT-TRACE')) traces.push(t.slice(0, 50000)) })
    await evaluate(cdp, PAGE_HELPERS)
    await evaluate(cdp, LOCATE + `; 0`)
    await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('PDFを読む')).then(() => 0)`)
    await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
    const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(papers, s.file)] })
    await evaluate(cdp, `__pgt.waitFor(() => [...document.querySelectorAll('.textLayer span')].some((x) => x.textContent.trim().length > 0), 30000)`)
    await new Promise((r) => setTimeout(r, 1500)) // document registration with the layout service
    let pip = false
    if (floating) {
      const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(800); return !!documentPictureInPicture.window })()`, awaitPromise: true, returnByValue: true, userGesture: true })
      pip = r.result?.value === true
    }
    const editor = pip ? `documentPictureInPicture.window.document.getElementById('sentence-input')` : `document.getElementById('sentence-input')`
    const t0 = Date.now()
    let actual: string | null = null, failure: string | null = null
    try {
      await drag(cdp, s)
      const r = await evaluate(cdp, `__pgt.waitFor(() => { const v = ${editor}?.value; const w = [...document.querySelectorAll('.pdf-pane .analysis-warning')].map((x) => x.textContent).join(' '); return v ? { v } : w ? { w } : null }, 15000).catch(() => ({ timeout: true }))`)
      actual = r.v ?? null
      failure = r.w ?? (r.timeout ? 'nothing reflected in the editor' : null)
    } catch (err) { failure = String(err) }
    const ms = Date.now() - t0
    const cmp = actual !== null ? compare(s.expected, actual) : null
    results.push({ id: s.id, floating: pip, ok: cmp?.exact ?? false, actual, failure, ...(cmp ?? {}), ms, errors, ...(trace ? { traces } : {}) })
    console.log(`${s.id}${pip ? ' [floating]' : ''}: ${cmp?.exact ? 'OK' : 'NG'} ${failure ?? ''} ${cmp && !cmp.exact ? `missing=${JSON.stringify(cmp.missing.slice(0, 8))} extra=${JSON.stringify(cmp.extra.slice(0, 8))}` : ''}`)
    if (actual && !cmp?.exact) console.log(`   actual: ${actual.slice(0, 400)}`)
    await closePage(port, page)
  }
} finally { proc.kill() }
writeFileSync(out, JSON.stringify(results, null, 1) + '\n')
console.log(JSON.stringify({ scenarios: results.length, ok: results.filter((r) => r.ok).length }))
