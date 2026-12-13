/**
 * Coordinated predicates — the real app in Chrome (normal screen and Floating Analysis): types each
 * sentence into the text-mode editor, analyses it, records the Basic Skeleton (kind, rows, pattern),
 * the Structure Tree rows (label, tooltip, nesting), then pins the shared (or object) row and records
 * the source highlight and the reading note, expands / collapses that row, and opens Floating Analysis.
 *
 * node --no-warnings benchmark/coordination-eval/browser/browser-check.ts [--url http://127.0.0.1:5173]
 *   [--out <json>] [--shots <dir>] [--profile <dir>] [--chrome <path>] [--only <id,...>]
 * Defaults (paths.ts): the record, screenshots and the throw-away Chrome profile go under the scratch
 * root -- PGT_BENCHMARK_TMP, else benchmark/results/ of this checkout -- never to the OS temporary
 * folder; the profile is removed after the run. Chrome: --chrome, PGT_CHROME, else the platform's usual
 * location. (Floating Analysis window screenshots: floating-screenshot.ts)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { evaluate, launchChrome, newPage, PAGE_HELPERS, type Cdp } from '../../safety-eval/browser/cdp.ts'
import { arg, chromeExecutable, chromeProfile, outputPath } from './paths.ts'

const url = arg('url') ?? 'http://127.0.0.1:5173'
const out = outputPath('out', 'coordination', 'browser-check.json')
const shots = outputPath('shots', 'coordination', 'shots')
const chrome = chromeExecutable()
const port = 9341
mkdirSync(shots, { recursive: true })
mkdirSync(path.dirname(out), { recursive: true })

const CASES = [
  { id: 'c1-deriving', text: 'Deriving and Combining Time Series of Conditional NF Probabilities (Step 1)' },
  { id: 'c2-shared-object', text: 'We collected and analyzed the data.' },
  { id: 'c3-own-objects', text: 'We collected the samples and analyzed the data.' },
  { id: 'c5-copula', text: 'The model is and remains stable.' },
  { id: 'c8-slept', text: 'We collected the data and slept.' },
  { id: 'c6-three', text: 'We collected, processed, and analyzed the data.' },
].filter((c) => !arg('only') || arg('only')!.split(',').includes(c.id))

const READ = String.raw`(doc) => {
  const vis = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : '')
  const sk = [...doc.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent.trim() === '基本の骨格')
  const dl = sk?.querySelector('dl')
  const rows = dl ? [...dl.querySelectorAll('dt')].map((dt) => [vis(dt), vis(dt.nextElementSibling)]) : []
  const depth = (el) => { let d = 0; let e = el; while (e) { if (e.tagName === 'UL' && e.classList.contains('structure-tree')) d++; e = e.parentElement } return d - 1 }
  const tree = [...doc.querySelectorAll('button.structure-tree-node')].map((b) => {
    const toggle = b.parentElement.querySelector('button.structure-tree-toggle')
    const inBox = !!b.closest('.coordination-group')
    return { depth: depth(b), text: vis(b.querySelector('.structure-tree-text')) || vis(b.querySelector('.structure-tree-marker')), label: vis(b.querySelector('.structure-tree-role')), title: b.getAttribute('title'), toggle: toggle ? toggle.getAttribute('aria-expanded') : null, inCoordinationBox: inBox }
  })
  const connectors = [...doc.querySelectorAll('.coordination-group-connector')].map(vis)
  return { kind: vis(sk?.querySelector('.syntax-kind strong')), skeleton: rows, tree, connectors }
}`

async function shot(cdp: Cdp, selector: string, file: string) {
  const rect = await evaluate(cdp, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'start' }); const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: Math.min(r.height, 2400) } })()`)
  if (!rect) return null
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...rect, scale: 1 } })
  writeFileSync(path.join(shots, file), Buffer.from(r.data, 'base64'))
  return file
}

const profile = chromeProfile('coordination-browser-check')
const proc = await launchChrome(chrome, profile.dir, port)
const results: unknown[] = []
try {
  for (const c of CASES) {
    const { cdp } = await newPage(port, url)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1250, deviceScaleFactor: 1, mobile: false })
    await evaluate(cdp, PAGE_HELPERS)
    await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('テキストを解析')).then(() => 0)`)
    await evaluate(cdp, `__pgt.button('テキストを解析').click()`)
    await evaluate(cdp, `__pgt.waitFor(() => document.getElementById('sentence-input')).then(() => 0)`)
    await evaluate(cdp, `(() => { __pgt.setValue(document.getElementById('sentence-input'), ${JSON.stringify(c.text)}); return 0 })()`)
    await evaluate(cdp, `__pgt.waitFor(() => { const b = __pgt.button('解析する'); return b && !b.disabled }).then(() => 0)`)
    await evaluate(cdp, `__pgt.button('解析する').click()`)
    await evaluate(cdp, `__pgt.waitFor(() => document.querySelector('.structure-tree') && document.querySelector('.syntax-kind'), 120000).then(() => __pgt.sleep(1500)).then(() => 0)`)
    const initial = await evaluate(cdp, `(${READ})(document)`)
    const shotInitial = await shot(cdp, 'main', `${c.id}-1-initial.png`)

    // the row to check: the shared element, else the first object / complement row
    const pick = String.raw`(() => { const bs = [...document.querySelectorAll('button.structure-tree-node')]; return bs.find((b) => /共通/.test(b.querySelector('.structure-tree-role')?.textContent ?? '')) ?? bs.find((b) => /^(目的語|補語)/.test(b.querySelector('.structure-tree-role')?.textContent ?? '')) })()`
    const rowLabel = await evaluate(cdp, `(() => { const b = ${pick}; if (!b) return null; b.click(); return b.getAttribute('aria-label') })()`)
    await evaluate(cdp, `__pgt.sleep(500).then(() => __pgt.waitFor(() => !/解析中|生成中/.test(document.querySelector('.tree-reading-context')?.innerText ?? ''), 150000)).catch(() => 0).then(() => __pgt.sleep(800)).then(() => 0)`)
    const pinned = await evaluate(cdp, String.raw`(() => ({
      highlight: [...document.querySelectorAll('mark.source-active-span')].map((m) => m.innerText).join(' | '),
      readingNote: (document.querySelector('.tree-reading-context')?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 700),
      pressed: [...document.querySelectorAll('button.structure-tree-node[aria-pressed="true"]')].map((b) => b.getAttribute('aria-label')),
    }))()`)
    const shotPinned = await shot(cdp, 'main', `${c.id}-2-pinned.png`)

    // expand / collapse the checked row
    const toggled = await evaluate(cdp, String.raw`(async () => {
      const b = ${pick}; const t = b?.parentElement.querySelector('button.structure-tree-toggle'); if (!t) return null
      const before = t.getAttribute('aria-expanded'); t.click(); await __pgt.sleep(300)
      const t2 = (${pick})?.parentElement.querySelector('button.structure-tree-toggle')
      const after = t2?.getAttribute('aria-expanded'); const rowsAfter = document.querySelectorAll('button.structure-tree-node').length
      return { before, after, rowsAfter }
    })()`)
    const shotToggled = toggled ? await shot(cdp, 'main', `${c.id}-3-toggled.png`) : null
    const toggledBack = toggled ? await evaluate(cdp, String.raw`(async () => { const t = (${pick})?.parentElement.querySelector('button.structure-tree-toggle'); t.click(); await __pgt.sleep(300); return (${pick})?.parentElement.querySelector('button.structure-tree-toggle')?.getAttribute('aria-expanded') })()`) : null

    // Floating Analysis
    const opened = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(2000); return !!(window.documentPictureInPicture && documentPictureInPicture.window) })()`, awaitPromise: true, returnByValue: true, userGesture: true })
    let floating: unknown = null
    let floatingWindow: string | null = null
    if (opened.result?.value === true) {
      await evaluate(cdp, `__pgt.waitFor(() => documentPictureInPicture.window.document.querySelector('.structure-tree'), 30000).then(() => __pgt.sleep(1000)).then(() => 0)`)
      floating = await evaluate(cdp, `(${READ})(documentPictureInPicture.window.document)`)
      floatingWindow = await evaluate(cdp, `(async () => { const w = documentPictureInPicture.window; return w.innerWidth + 'x' + w.innerHeight })()`)
    }
    results.push({ id: c.id, text: c.text, initial, row: rowLabel, pinned, toggled, toggledBack, floating, floatingWindow, shots: [shotInitial, shotPinned, shotToggled] })
    console.log(c.id, JSON.stringify((initial as any).skeleton))
  }
} finally {
  proc.kill()
  await new Promise((r) => setTimeout(r, 1000))
  profile.dispose()
}
writeFileSync(out, JSON.stringify(results, null, 1))
console.log(`record: ${out}\nscreenshots: ${shots}`)
