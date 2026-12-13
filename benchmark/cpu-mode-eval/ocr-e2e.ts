/**
 * CPU mode -- the OCR re-read in the real app: drag-selects text of a PDF (as phase6-eval/pdf-select.ts),
 * then presses 読み直す and records what the reader is offered: the page-OCR candidate (/ocr/page) and,
 * when it differs, the candidate of the selected-line high-resolution second pass (/ocr/lines), or
 * the "unavailable" message. Run against the GPU product and a CPU-mode stack to compare both.
 *
 * node --no-warnings benchmark/cpu-mode-eval/ocr-e2e.ts --url http://127.0.0.1:5173 --papers <dir>
 *   --scenarios benchmark/cpu-mode-eval/ocr-scenarios.json --out <results.json> [--profile <dir>]
 * A stack beside the product is reached through benchmark/cpu-mode-eval/netproxy.py (PGT_E2E_PROXY).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { closePage, evaluate, launchChrome, newPage, PAGE_HELPERS, type Cdp } from '../safety-eval/browser/cdp.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const url = need('url'), papers = need('papers'), out = need('out')
const chrome = arg('chrome') ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const profile = arg('profile') ?? path.join(tmpdir(), 'pgt-cpu-ocr-chrome-profile')
const port = Number(arg('port') ?? '9381')
const js = JSON.stringify

interface Endpoint { page: number; text: string }
interface Scenario { id: string; file: string; start: Endpoint; end: Endpoint }
const scenarios: Scenario[] = JSON.parse(readFileSync(need('scenarios'), 'utf8'))

const LOCATE = String.raw`
window.__locate = async (n, text, edge) => {
  const page = document.querySelector('[data-page-number="' + n + '"]')
  page.scrollIntoView({ block: 'nearest' })
  await __pgt.waitFor(() => page.querySelector('.textLayer span'), 20000)
  const spans = [...page.querySelectorAll('.textLayer span')].filter((s) => s.firstChild && s.firstChild.nodeType === 3)
  let all = '', map = []
  for (const s of spans) { for (let i = 0; i < s.firstChild.data.length; i++) map.push([s.firstChild, i]); all += s.firstChild.data }
  const at = all.indexOf(text)
  if (at < 0) throw new Error('text not found on page ' + n + ': ' + text)
  const [node, off] = map[edge === 'start' ? at : at + text.length - 1]
  const r = document.createRange(); r.setStart(node, off); r.setEnd(node, off + 1)
  node.parentElement.scrollIntoView({ block: 'center' })
  await __pgt.sleep(150)
  const b = r.getBoundingClientRect()
  return { x: edge === 'start' ? b.left + Math.min(1, b.width / 3) : b.right + 0.5, y: b.top + b.height / 2 }
}`

async function drag(cdp: Cdp, s: Scenario) {
  const p1 = await evaluate(cdp, `__locate(${s.start.page}, ${js(s.start.text)}, 'start')`)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x, y: p1.y })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p1.x, y: p1.y, button: 'left', buttons: 1, clickCount: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x + 3, y: p1.y, button: 'left', buttons: 1 })
  const p2 = await evaluate(cdp, `__locate(${s.end.page}, ${js(s.end.text)}, 'end')`)
  for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p2.x - (10 - k) * 2, y: p2.y, button: 'left', buttons: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p2.x, y: p2.y, button: 'left', buttons: 0, clickCount: 1 })
}

/** The OCR panel once the re-read has settled (page OCR done, high-resolution pass no longer running). */
const SETTLED = String.raw`(() => {
  const panel = document.querySelector('.ocr-fallback-panel')
  if (!panel) return null
  const button = panel.querySelector('.ocr-request-button')
  const busy = !button || button.disabled || panel.querySelector('.ocr-highres-loading')
  const unavailable = panel.querySelector('.ocr-paddle-unavailable')
  const warnings = [...panel.querySelectorAll('.analysis-warning')].map((w) => w.textContent.trim())
  const candidates = [...panel.querySelectorAll('.ocr-candidate')].map((c) => ({
    label: c.querySelector('.ocr-candidate-label')?.textContent.trim() ?? null,
    text: c.querySelector('.ocr-candidate-text')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
  }))
  if (busy && !unavailable) return null
  if (!candidates.length && !warnings.length) return null
  return { candidates, warnings, unavailable: !!unavailable }
})()`

const proc = await launchChrome(chrome, profile, port)
const results: any[] = []
try {
  for (const s of scenarios) {
    const page = await newPage(port, url)
    const cdp = page.cdp
    await evaluate(cdp, PAGE_HELPERS)
    await evaluate(cdp, LOCATE + '; 0')
    await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('PDFを読む')).then(() => 0)`)
    await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
    const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(papers, s.file)] })
    await evaluate(cdp, `__pgt.waitFor(() => [...document.querySelectorAll('.textLayer span')].some((x) => x.textContent.trim().length > 0), 30000)`)
    await new Promise((r) => setTimeout(r, 1500))
    let editor: string | null = null, result: any = null, failure: string | null = null, selectMs = 0, ocrMs = 0
    try {
      const t0 = Date.now()
      await drag(cdp, s)
      editor = (await evaluate(cdp, `__pgt.waitFor(() => document.getElementById('sentence-input')?.value || null, 90000).catch(() => null)`)) ?? null
      selectMs = Date.now() - t0
      const t1 = Date.now()
      await evaluate(cdp, `__pgt.waitFor(() => document.querySelector('.ocr-request-button'), 10000).then((b) => { b.click(); return 0 })`)
      await new Promise((r) => setTimeout(r, 300))
      result = await evaluate(cdp, `__pgt.waitFor(() => ${SETTLED}, 600000)`, 620000)
      ocrMs = Date.now() - t1
    } catch (err) { failure = String(err).slice(0, 300) }
    results.push({ id: s.id, editor, ...(result ?? {}), failure, selectMs, ocrMs })
    console.log(`${s.id}: select ${selectMs} ms, OCR ${ocrMs} ms, ${result?.unavailable ? 'UNAVAILABLE' : `${result?.candidates?.length ?? 0} candidate(s)`} ${failure ?? ''}`)
    await closePage(port, page)
  }
} finally { proc.kill() }
writeFileSync(out, JSON.stringify(results, null, 1) + '\n')
