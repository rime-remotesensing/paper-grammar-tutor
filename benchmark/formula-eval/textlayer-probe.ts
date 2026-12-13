// scratch probe: PDF.js text layer of one page in the real app (spans with viewport-relative positions in PDF points)
import path from 'node:path'
import { writeFileSync } from 'node:fs'
import { evaluate, newPage, PAGE_HELPERS } from '../safety-eval/browser/cdp.ts'
import { arg, need, outputPath, startChrome } from '../safety-eval/browser/session.ts'
const url = arg('url') ?? 'http://127.0.0.1:5173', file = need('pdf'), pageNo = Number(need('page'))
const out = outputPath('out', ['formula-eval', 'textlayer.json'])
const pageWidth = Number(arg('page-width') ?? '595.22') // PDF points (A4 by default)
const chrome = await startChrome('formula-textlayer-probe', 9391)
try {
  const { cdp } = await newPage(9391, url)
  await evaluate(cdp, PAGE_HELPERS)
  await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('PDFを読む')).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
  const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(file)] })
  const spans = await evaluate(cdp, `(async () => {
    const page = await __pgt.waitFor(() => document.querySelector('[data-page-number="${pageNo}"]'), 30000)
    page.scrollIntoView(); await __pgt.waitFor(() => page.querySelector('.textLayer span'), 20000); await __pgt.sleep(800)
    const pr = page.getBoundingClientRect(); const k = ${pageWidth} / pr.width
    return [...page.querySelectorAll('.textLayer span')].filter((s) => s.firstChild && s.firstChild.nodeType === 3).map((s, i) => { const r = s.getBoundingClientRect(); return { i, t: s.textContent, x: +((r.left - pr.left) * k).toFixed(1), y: +((r.top - pr.top) * k).toFixed(1), x2: +((r.right - pr.left) * k).toFixed(1) } })
  })()`)
  writeFileSync(out, JSON.stringify(spans, null, 1))
  console.log(out, spans.length)
} finally { chrome.close() }
