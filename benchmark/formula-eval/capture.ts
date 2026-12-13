/**
 * PDF formulas -- what the real app does with a PDF selection (condition A of the formula evaluation):
 * opens the PDF in the PDF view, drags each scenario's selection the way a user does (start and end
 * found in PDF.js's text layer, the same drag as phase6-eval/pdf-select.ts), and records every stage:
 * the browser's selection text, the /layout/selection request and response (math regions), the
 * /layout/formula request and response (LaTeX), the editor text, the preview, a screenshot; with
 * --analyse also the Basic Skeleton, the Structure Tree, a pinned row's highlight and reading note.
 * Its selection requests are what replay.py feeds to another version of the PyMuPDF service.
 *
 * node --no-warnings benchmark/formula-eval/capture.ts --papers <dir> --scenarios <scenarios.json>
 *   [--only id,...] [--floating] [--analyse] [--url http://127.0.0.1:5173] [--out <json>] [--shots <dir>]
 * Scenarios: [{ id, file, start: { page, text, occurrence? }, end: {...}, reverse?, formulas? }].
 * Paths and clean-up: safety-eval/browser/session.ts (PGT_BENCHMARK_TMP, else benchmark/results/).
 */
import path from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { evaluate, newPage, closePage, PAGE_HELPERS, type Cdp } from '../safety-eval/browser/cdp.ts'
import { arg, need, outputPath, startChrome } from '../safety-eval/browser/session.ts'
const url = arg('url') ?? 'http://127.0.0.1:5173', papers = need('papers')
const scenarios = JSON.parse(readFileSync(need('scenarios'), 'utf8')).filter((s: any) => !arg('only') || arg('only')!.split(',').includes(s.id))
const out = outputPath('out', ['formula-eval', 'capture.json']), shots = outputPath('shots', ['formula-eval', 'shots'], { dir: true })
const floating = process.argv.includes('--floating')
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
const js = JSON.stringify
async function drag(cdp: Cdp, s: any) {
  const [from, to] = s.reverse ? [{ ...s.end, edge: 'end' }, { ...s.start, edge: 'start' }] : [{ ...s.start, edge: 'start' }, { ...s.end, edge: 'end' }]
  const p1 = await evaluate(cdp, `__locate(${from.page}, ${js(from.text)}, ${js(from.edge)}, ${from.occurrence ?? 0})`)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x, y: p1.y })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p1.x, y: p1.y, button: 'left', buttons: 1, clickCount: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x + (s.reverse ? -3 : 3), y: p1.y, button: 'left', buttons: 1 })
  const p2 = await evaluate(cdp, `__locate(${to.page}, ${js(to.text)}, ${js(to.edge)}, ${to.occurrence ?? 0})`)
  for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p2.x + ((10 - k) * (s.reverse ? 2 : -2)), y: p2.y, button: 'left', buttons: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p2.x, y: p2.y, button: 'left', buttons: 0, clickCount: 1 })
  return { from: p1, to: p2 }
}
const chrome = await startChrome('formula-capture', 9392)
const results: any[] = []
try {
  for (const s of scenarios) {
    const page = await newPage(9392, url); const cdp = page.cdp
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1100, deviceScaleFactor: 1, mobile: false })
    const net: any[] = []; const pending = new Map<string, any>()
    cdp.on('Network.requestWillBeSent', (p: any) => { if (/\/layout\/(selection|formula)|\/formula$/.test(p.request.url)) pending.set(p.requestId, { url: p.request.url, body: p.request.postData ?? null, t: Date.now() }) })
    cdp.on('Network.loadingFinished', async (p: any) => { const r = pending.get(p.requestId); if (!r) return; pending.delete(p.requestId); let body = null; try { body = (await cdp.send('Network.getResponseBody', { requestId: p.requestId })).body } catch { /* gone */ } net.push({ ...r, ms: Date.now() - r.t, response: body }) })
    await evaluate(cdp, PAGE_HELPERS); await evaluate(cdp, LOCATE + `; 0`)
    await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('PDFを読む')).then(() => 0)`)
    await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
    const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(papers, s.file)] })
    await evaluate(cdp, `__pgt.waitFor(() => [...document.querySelectorAll('.textLayer span')].some((x) => x.textContent.trim().length > 0), 30000)`)
    await new Promise((r) => setTimeout(r, 1500))
    let pip = false
    if (floating) { const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(800); return !!documentPictureInPicture.window })()`, awaitPromise: true, returnByValue: true, userGesture: true }); pip = r.result?.value === true }
    const D = pip ? 'documentPictureInPicture.window.document' : 'document'
    const t0 = Date.now(); let points = null, failure = null
    try { points = await drag(cdp, s) } catch (e) { failure = String(e) }
    const selected = await evaluate(cdp, `String(window.getSelection())`)
    // wait until the editor holds text and no formula is still being recognised
    const r = await evaluate(cdp, `__pgt.waitFor(() => { const v = ${D}.getElementById('sentence-input')?.value; return v && !/認識中|recogniz/i.test(${D}.body.innerText) ? v : null }, 60000).catch(() => null)`)
    await new Promise((res) => setTimeout(res, 1500))
    const editor = await evaluate(cdp, `${D}.getElementById('sentence-input')?.value ?? null`)
    const preview = await evaluate(cdp, `(() => { const p = ${D}.querySelector('.math-preview, .sentence-preview, [class*=preview]'); return p ? p.innerText.slice(0, 1500) : null })()`)
    let analysis: any = null
    if (process.argv.includes('--analyse')) {
      // "骨格を見る": the Basic Skeleton, the Structure Tree and a pinned row's highlight / reading note
      analysis = await evaluate(cdp, `(async () => {
        const D = ${D}; const btn = [...D.querySelectorAll('button')].find((b) => b.textContent.trim() === '骨格を見る'); if (!btn) return { error: 'no analyse button' }
        btn.click()
        await __pgt.waitFor(() => D.querySelector('.structure-tree button.structure-tree-node') && D.querySelector('.syntax-kind'), 120000).catch(() => 0)
        await __pgt.sleep(1500)
        const sk = [...D.querySelectorAll('section')].find((x) => x.querySelector('h2')?.textContent.trim() === '基本の骨格')
        const rows = [...(sk?.querySelectorAll('dl dt') ?? [])].map((dt) => dt.innerText.trim() + ': ' + (dt.nextElementSibling?.innerText ?? '').replace(/\\s+/g, ' ').trim())
        const tree = [...D.querySelectorAll('button.structure-tree-node')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()).slice(0, 30)
        const row = [...D.querySelectorAll('button.structure-tree-node')].find((b) => /目的語|補語|主語/.test(b.innerText))
        let pinned = null
        if (row) { row.click(); await __pgt.sleep(500); await __pgt.waitFor(() => !/解析中|生成中/.test(D.querySelector('.tree-reading-context')?.innerText ?? ''), 120000).catch(() => 0); await __pgt.sleep(500)
          pinned = { row: row.innerText.replace(/\\s+/g, ' ').trim(), highlight: [...D.querySelectorAll('mark.source-active-span')].map((m) => m.innerText).join(' | '), note: (D.querySelector('.tree-reading-context')?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 300) } }
        return { kind: sk?.querySelector('.syntax-kind strong')?.innerText ?? null, skeleton: rows, tree, pinned, errors: [...D.querySelectorAll('.analysis-warning')].map((w) => w.innerText).slice(0, 3) }
      })()`, 300000)
    }
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(shots, `${s.id}${pip ? '-floating' : ''}.png`), Buffer.from(shot.data, 'base64'))
    results.push({ id: s.id, file: s.file, floating: pip, ms: Date.now() - t0, failure, points, browserSelection: selected, editor: editor ?? r, preview, analysis, net })
    console.log(`${s.id}${pip ? ' [floating]' : ''}: ${failure ?? ''}\n  editor: ${String(editor).slice(0, 600)}`)
    await closePage(9392, page)
  }
} finally { chrome.close() }
writeFileSync(out, JSON.stringify(results, null, 1))
