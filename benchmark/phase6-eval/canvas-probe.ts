/**
 * Phase 6 confirmation fix -- diagnostic: the canvases of a rendered PDF page and the rectangles the
 * selection code could normalise against (page div, text layer, every canvas), after scrolling a
 * given text into view. Shows whether `querySelector('canvas')` is the full-page canvas.
 *
 * node --no-warnings benchmark/phase6-eval/canvas-probe.ts --url <app> --pdf <file> --page <n> --text <anchor>
 */
import { tmpdir } from 'node:os'
import path from 'node:path'
import { evaluate, launchChrome, newPage, PAGE_HELPERS } from '../safety-eval/browser/cdp.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const url = arg('url')!, pdf = arg('pdf')!, pageNo = Number(arg('page')), text = arg('text')!
const chrome = arg('chrome') ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const port = 9333
const proc = await launchChrome(chrome, path.join(tmpdir(), 'pgt-phase6-chrome-probe'), port)
try {
  const { cdp } = await newPage(port, url)
  await evaluate(cdp, PAGE_HELPERS)
  await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('PDFを読む')).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
  const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(pdf)] })
  await evaluate(cdp, `__pgt.waitFor(() => [...document.querySelectorAll('.textLayer span')].some((x) => x.textContent.trim().length > 0), 30000)`)
  const out = await evaluate(cdp, `(async () => {
    const page = document.querySelector('[data-page-number="${pageNo}"]')
    page.scrollIntoView({ block: 'nearest' })
    await __pgt.waitFor(() => page.querySelector('.textLayer span'), 20000)
    const all = [...page.querySelectorAll(".textLayer span")]; const span = all.find((s) => s.textContent.includes(${JSON.stringify(text)}))
    span.scrollIntoView({ block: 'center' })
    await __pgt.sleep(1500)
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] }
    const s = span.getBoundingClientRect()
    return {
      page: r(page), textLayer: r(page.querySelector('.textLayer')),
      canvases: [...page.querySelectorAll('canvas')].map((c) => ({ cls: c.className, rect: r(c), parent: c.parentElement.className })),
      span: r(span), spanText: span.textContent, matches: all.filter((s) => s.textContent.includes(${JSON.stringify(text)})).map((s) => [s.textContent.slice(0, 40), Math.round(1000 * (s.getBoundingClientRect().top - page.getBoundingClientRect().top) / page.getBoundingClientRect().height) / 1000]),
      dump: all.filter((_, i) => i % 12 === 0).map((s) => [s.textContent.slice(0, 30), Math.round(1000 * (s.getBoundingClientRect().top - page.getBoundingClientRect().top) / page.getBoundingClientRect().height) / 1000, s.style.top]),
      css: (() => { const tl = page.querySelector(".textLayer"); const cs = getComputedStyle(tl); const sp = page.querySelector(".textLayer span"); const ss = getComputedStyle(sp); return { tlPos: cs.position, tlTransform: cs.transform, tlTop: cs.top, tlInset: cs.inset, tlOffsetParent: tl.offsetParent && tl.offsetParent.className, spanPos: ss.position, spanTransform: ss.transform, spanOffsetParent: sp.offsetParent && sp.offsetParent.className, spanOffsetTop: sp.offsetTop, tlScrollTop: tl.scrollTop, pageScrollTop: page.scrollTop, tlOverflow: cs.overflow, tlHeight: cs.height, tlRect: r(tl) } })(),
      yNormByTextLayer: (s.top + s.height / 2 - page.querySelector('.textLayer').getBoundingClientRect().top) / page.querySelector('.textLayer').getBoundingClientRect().height,
      yNormByFirstCanvas: (s.top + s.height / 2 - page.querySelector('canvas').getBoundingClientRect().top) / page.querySelector('canvas').getBoundingClientRect().height,
    }
  })()`)
  console.log(JSON.stringify(out, null, 1))
} finally {
  proc.kill()
}
