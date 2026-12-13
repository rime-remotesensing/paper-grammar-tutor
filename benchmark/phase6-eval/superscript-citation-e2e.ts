/**
 * Superscript citations in the browser: drag-select English holding superscripts in a PDF, analyse
 * it, and check (normal screen, then Floating Analysis) what reaches each analysis input.
 *  - the editor text keeps every superscript as in the PDF;
 *  - for each `removed` pair [with the run, without it]: the Stanza (:8010), Qwen (:11434) and
 *    PLaMo (:11436) request bodies hold the text without the run, never with it, and no Structure
 *    Tree row shows it;
 *  - each `kept` text reaches every input unchanged;
 *  - the source highlight of the Tree row holding `pin` (recorded as `highlightContext`, the marked
 *    part between ⟦ ⟧).
 * A scenario can drag backwards (`reverse`) and edit the editor text before analysing (`edit`:
 * `prepend`, or `find` / `replace`).
 *
 * node --no-warnings benchmark/phase6-eval/superscript-citation-e2e.ts --url http://127.0.0.1:5173 \
 *   --papers <dir with the PDFs> --scenarios benchmark/phase6-eval/superscript-citation-scenarios.json \
 *   [--out <results.json>] [--profile <empty or new folder>] [--only <id,...>]
 *   Paths (safety-eval/browser/session.ts): the default output and the throw-away Chrome profile
 *   (--profile, removed at the end) go under PGT_BENCHMARK_TMP, else benchmark/results/; --chrome / PGT_CHROME.
 * The synthetic PDF (links-e2e.pdf) is written by py/superscript_links_pdf.py.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { closePage, evaluate, newPage, PAGE_HELPERS, type Cdp } from '../safety-eval/browser/cdp.ts'
import { arg, need, outputPath, startChrome } from '../safety-eval/browser/session.ts'

const url = need('url'), scenariosPath = need('scenarios'), papers = need('papers')
const out = outputPath('out', ['phase6-eval', 'superscript-citation-e2e.json'])
const port = 9371
const js = JSON.stringify
const only = arg('only')?.split(',')

interface Scenario { id: string; file: string; start: { page: number; text: string }; end: { page: number; text: string }; pin?: string; reverse?: boolean; edit?: { prepend?: string; find?: string; replace?: string }; removed: [string, string][]; kept: string[] }
const scenarios: Scenario[] = JSON.parse(readFileSync(scenariosPath, 'utf8')).filter((s: Scenario) => !only || only.includes(s.id))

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
  const [a, b] = s.reverse ? [[s.end, 'end'], [s.start, 'start']] as const : [[s.start, 'start'], [s.end, 'end']] as const
  const p1 = await evaluate(cdp, `__locate(${a[0].page}, ${js(a[0].text)}, '${a[1]}')`)
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x, y: p1.y })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p1.x, y: p1.y, button: 'left', buttons: 1, clickCount: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x + 3, y: p1.y, button: 'left', buttons: 1 })
  const p2 = await evaluate(cdp, `__locate(${b[0].page}, ${js(b[0].text)}, '${b[1]}')`)
  const dir = s.reverse ? -1 : 1
  for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p2.x - dir * (10 - k) * 2, y: p2.y, button: 'left', buttons: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p2.x, y: p2.y, button: 'left', buttons: 0, clickCount: 1 })
}

/** Tree words and, after pinning the row holding `pin`, the highlighted source text. */
const TREE = String.raw`async (doc, pin) => {
  const tree = doc.querySelector('.structure-tree')
  if (!tree) return { error: 'no structure tree' }
  // expand every collapsed node so every word of the Tree is visible
  for (let k = 0; k < 6; k++) {
    const closed = [...tree.querySelectorAll('button.structure-tree-toggle[aria-expanded="false"]')]
    if (!closed.length) break
    closed.forEach((b) => b.click()); await __pgt.sleep(250)
  }
  const rows = [...tree.querySelectorAll('button.structure-tree-node')].map((b) => b.innerText.replace(/\s+/g, ' ').trim())
  const r = { rows }
  if (pin) {
    const row = [...tree.querySelectorAll('button.structure-tree-node')].find((b) => b.innerText.includes(pin))
    if (row) {
      row.click(); await __pgt.sleep(400)
      r.pinnedRow = row.innerText.replace(/\s+/g, ' ').trim()
      r.highlight = [...doc.querySelectorAll('mark.source-active-span')].map((m) => m.textContent)
      const box = doc.querySelector('mark.source-active-span')?.parentElement
      r.highlightContext = box ? box.innerHTML.replace(/<mark[^>]*>/g, '⟦').replace(/<\/mark>/g, '⟧').replace(/<[^>]+>/g, '') : null
      row.click(); await __pgt.sleep(200)
    } else r.pinnedRow = null
  }
  return r
}`

const chrome = await startChrome('phase6-superscript-citation', port)
const results: any[] = []
try {
  for (const s of scenarios) {
    for (const floating of [false, true]) {
      const page = await newPage(port, url)
      const cdp = page.cdp
      const requests: { port: string; path: string; body: string }[] = []
      cdp.on('Network.requestWillBeSent', (e: any) => {
        const m = /^http:\/\/(?:127\.0\.0\.1|localhost):(8010|11434|11436)(\/[^?]*)/.exec(e.request.url)
        if (m && e.request.method === 'POST') requests.push({ port: m[1]!, path: m[2]!, body: e.request.postData ?? '' })
      })
      await evaluate(cdp, PAGE_HELPERS)
      await evaluate(cdp, LOCATE + '; 0')
      await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('PDFを読む')).then(() => 0)`)
      await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
      const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(papers, s.file)] })
      await evaluate(cdp, `__pgt.waitFor(() => [...document.querySelectorAll('.textLayer span')].some((x) => x.textContent.trim().length > 0), 30000)`)
      await new Promise((r) => setTimeout(r, 1500))
      let pip = false
      if (floating) {
        const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(800); return !!documentPictureInPicture.window })()`, awaitPromise: true, returnByValue: true, userGesture: true })
        pip = r.result?.value === true
      }
      const d = pip ? 'documentPictureInPicture.window.document' : 'document'
      const row: any = { id: s.id, floating: pip }
      try {
        await drag(cdp, s)
        const r = await evaluate(cdp, `__pgt.waitFor(() => ${d}.getElementById('sentence-input')?.value || null, 15000).catch(() => null)`)
        row.selection = r
        if (s.edit) {
          const e = s.edit
          await evaluate(cdp, `(() => { const ta = ${d}.getElementById('sentence-input'); const v = ${e.prepend ? `${js(e.prepend)} + ta.value` : `ta.value.replace(${js(e.find)}, ${js(e.replace)})`}; Object.getOwnPropertyDescriptor(ta.ownerDocument.defaultView.HTMLTextAreaElement.prototype, 'value').set.call(ta, v); ta.dispatchEvent(new Event('input', { bubbles: true })); return 0 })()`)
          await new Promise((res) => setTimeout(res, 300))
        }
        row.editor = await evaluate(cdp, `${d}.getElementById('sentence-input').value`)
        await evaluate(cdp, `__pgt.waitFor(() => { const b = [...${d}.querySelectorAll('button')].find((x) => ['解析する', '骨格を見る'].includes(x.textContent.trim())); return b && !b.disabled }, 15000).then(() => 0)`)
        await evaluate(cdp, `[...${d}.querySelectorAll('button')].find((x) => ['解析する', '骨格を見る'].includes(x.textContent.trim())).click()`)
        await evaluate(cdp, `__pgt.waitFor(() => ${d}.querySelector('.structure-tree'), 120000).then(() => __pgt.sleep(1500)).then(() => 0)`)
        // wait for the LLM calls (Qwen, PLaMo) to be sent
        for (let k = 0; k < 120 && !(requests.some((q) => q.port === '11434') && requests.some((q) => q.port === '11436')); k++) await new Promise((res) => setTimeout(res, 500))
        row.tree = await evaluate(cdp, `(${TREE})(${d}, ${js(s.pin ?? null)})`)
      } catch (err) { row.failure = String(err) }
      const texts = (q: { body: string }) => { try { const b = JSON.parse(q.body); return b.text ?? b.prompt ?? (b.messages ? b.messages.map((m: any) => m.content).join('\n') : q.body) } catch { return q.body } }
      row.stanza = requests.filter((q) => q.port === '8010').map(texts)
      row.qwen = requests.filter((q) => q.port === '11434').map((q) => ({ path: q.path, text: texts(q) }))
      row.plamo = requests.filter((q) => q.port === '11436').map((q) => ({ path: q.path, text: texts(q) }))
      const llm = (xs: { text: string }[]) => xs.map((x) => x.text)
      const inputs: Record<string, string[]> = { stanza: row.stanza, qwen: llm(row.qwen), plamo: llm(row.plamo) }
      const problems: string[] = []
      const has = (xs: string[], t: string) => xs.some((x) => x.includes(t))
      for (const [withRun, without] of s.removed) {
        if (!row.editor?.includes(withRun)) problems.push(`editor lacks ${withRun}`)
        for (const [k, xs] of Object.entries(inputs)) {
          if (!xs.length) { problems.push(`no ${k} request`); continue }
          if (has(xs, withRun) || !has(xs, without)) problems.push(`${k}: ${withRun} not removed`)
        }
        if (row.tree?.rows?.some((r: string) => r.includes(withRun))) problems.push(`tree shows ${withRun}`)
      }
      for (const k of s.kept) {
        if (!row.editor?.includes(k)) problems.push(`editor lacks ${k}`)
        for (const [n, xs] of Object.entries(inputs)) if (xs.length && !has(xs, k)) problems.push(`${n}: lost ${k}`)
      }
      row.problems = problems
      results.push(row)
      console.log(`${s.id}${pip ? ' [floating]' : ''}: editor=${js(row.editor)}\n  stanza=${js(row.stanza)}\n  tree rows=${row.tree?.rows?.length} pinned=${js(row.tree?.pinnedRow)} highlight=${js(row.tree?.highlight)}\n  qwen=${row.qwen.length} plamo=${row.plamo.length} ${row.failure ?? ''}\n  context=${js(row.tree?.highlightContext)}\n  ${problems.length ? 'PROBLEMS: ' + problems.join('; ') : 'OK'}`)
      await closePage(port, page)
    }
  }
} finally { chrome.close() }
writeFileSync(out, JSON.stringify(results, null, 1) + '\n')
