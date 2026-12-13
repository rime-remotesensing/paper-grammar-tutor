/**
 * Coordinated predicates — screenshots of the Floating Analysis window (Document Picture-in-Picture):
 * analyses one sentence, opens Floating Analysis, pins the shared row there and saves the window's
 * top (Basic Skeleton) and its Structure Tree.
 *
 * node --no-warnings benchmark/coordination-eval/browser/floating-screenshot.ts <id> <sentence> [--url <app>]
 *   [--shots <dir>] [--profile <dir>] [--chrome <path>]
 * Paths as in browser-check.ts (paths.ts): under PGT_BENCHMARK_TMP, else benchmark/results/ of this
 * checkout; never the OS temporary folder. The Chrome profile is removed after the run.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { connect, evaluate, launchChrome, newPage, PAGE_HELPERS } from '../../safety-eval/browser/cdp.ts'
import { arg, chromeExecutable, chromeProfile, outputPath } from './paths.ts'
const port = 9344
const [id, text] = [process.argv[2]!, process.argv[3]!]
const url = arg('url') ?? 'http://127.0.0.1:5173'
const shots = outputPath('shots', 'coordination', 'shots')
mkdirSync(shots, { recursive: true })
const profile = chromeProfile('coordination-floating')
const proc = await launchChrome(chromeExecutable(), profile.dir, port)
try {
  const { cdp } = await newPage(port, url)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1250, deviceScaleFactor: 1, mobile: false })
  await evaluate(cdp, PAGE_HELPERS)
  await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('テキストを解析')).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('テキストを解析').click()`)
  await evaluate(cdp, `__pgt.waitFor(() => document.getElementById('sentence-input')).then(() => 0)`)
  await evaluate(cdp, `(() => { __pgt.setValue(document.getElementById('sentence-input'), ${JSON.stringify(text)}); return 0 })()`)
  await evaluate(cdp, `__pgt.waitFor(() => { const b = __pgt.button('解析する'); return b && !b.disabled }).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('解析する').click()`)
  await evaluate(cdp, `__pgt.waitFor(() => document.querySelector('.structure-tree'), 120000).then(() => __pgt.sleep(1500)).then(() => 0)`)
  const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(2500); const w = documentPictureInPicture.window; w.resizeTo?.(700, 1100); await __pgt.sleep(800); return !!w })()`, awaitPromise: true, returnByValue: true, userGesture: true })
  console.log('pip', r.result?.value)
  await evaluate(cdp, `__pgt.waitFor(() => documentPictureInPicture.window.document.querySelector('.structure-tree'), 30000).then(() => __pgt.sleep(1500)).then(() => 0)`)
  // pin the shared row inside the floating window
  await evaluate(cdp, `(() => { const d = documentPictureInPicture.window.document; const b=[...d.querySelectorAll('button.structure-tree-node')].find(b=>/共通/.test(b.innerText)); b?.click(); return 0 })()`)
  await evaluate(cdp, `__pgt.sleep(500).then(() => __pgt.waitFor(() => !/解析中|生成中/.test(documentPictureInPicture.window.document.querySelector('.tree-reading-context')?.innerText ?? ''), 150000)).catch(()=>0).then(() => __pgt.sleep(1500)).then(() => 0)`)
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as any[]
  const pipT = targets.find((t) => t.type === 'page' && t.url === 'about:blank' && t.title === 'Paper Grammar Tutor')
  if (pipT) {
    const c2 = await connect(pipT.webSocketDebuggerUrl)
    const s = await c2.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(shots, `${id}-4-floating.png`), Buffer.from(s.data, 'base64')); console.log('saved')
    await evaluate(cdp, `(() => { const d = documentPictureInPicture.window.document; d.querySelector('.structure-tree').scrollIntoView({ block: 'start' }); documentPictureInPicture.window.scrollBy(0, -40); return 0 })()`)
    await new Promise((r) => setTimeout(r, 500))
    const s2 = await c2.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(shots, `${id}-5-floating-tree.png`), Buffer.from(s2.data, 'base64')); console.log('saved tree')
  }
} finally {
  proc.kill()
  await new Promise((r) => setTimeout(r, 1000))
  profile.dispose()
}
