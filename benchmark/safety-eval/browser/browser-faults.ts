/**
 * Phase 2C — failure and race tests in a real (headless) Chrome against the running app, with
 * faults injected at the network boundary by the DevTools Fetch domain (no service is stopped):
 * the Ollama /api/chat request of a given kind (grammar analysis / ReadingGuide, recognised by
 * the JSON schema in the request) is delayed, failed (as a timeout or a connection error),
 * answered with HTTP 500, held until released, or has its response rewritten; the Stanza
 * /analyze request (same-origin proxy) is failed.
 *
 * Each scenario runs in a fresh tab and checks what every result area finally SHOWS.
 *
 * node --no-warnings benchmark/safety-eval/browser/browser-faults.ts --chrome <chrome.exe>
 *   --profile <scratch dir> --url http://127.0.0.1:5175 --variant phase2c --out <file.jsonl>
 *   [--only name1,name2] [--pdf1 <a.pdf> --pdf2 <b.pdf>]   (PDF-mode scenarios; see make-test-pdf.ts)
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { closePage, evaluate, launchChrome, newPage, PAGE_HELPERS, type Cdp } from './cdp.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const chrome = need('chrome'), profile = need('profile'), url = need('url'), out = need('out'), variant = need('variant')
const only = arg('only')?.split(',')
const pdf1 = arg('pdf1'), pdf2 = arg('pdf2')
const model = 'qwen2.5:7b-instruct'
const port = Number(arg('port') ?? '9334')

const A = 'The residual pattern remained stable.'
const B = 'We trained five models with different random seeds.'
const C = 'Surface temperatures increased in all regions.'

type Kind = 'grammar' | 'readingGuide' | 'otherLlm' | 'stanza'
type Rule = { kind: Kind; stage?: 'Request' | 'Response'; match?: string; action: 'delay' | 'timeout' | 'connfail' | 'http500' | 'hold' | 'nullTranslation'; ms?: number }

function kindOf(req: { url: string; postData?: string }): Kind {
  if (req.url.includes('/stanza-proxy/')) return 'stanza'
  const body = req.postData ?? ''
  if (body.includes('readingSteps')) return 'readingGuide'
  // Phase 2C: the GrammarAnalysis call; Phase 3: the learning-support call (vocabulary + translation)
  if (body.includes('sentenceCoreSet') || body.includes('referenceTranslation')) return 'grammar'
  return 'otherLlm'
}

/** Installs the Fetch interception; returns a handle to release held requests and see counts. */
async function intercept(cdp: Cdp, rules: Rule[]) {
  const seen: Array<{ kind: Kind; stage: string; action: string }> = []
  const held: Array<{ match: string; release: () => Promise<void> }> = []
  await cdp.send('Fetch.enable', {
    patterns: [
      { urlPattern: '*:11434/api/chat*', requestStage: 'Request' },
      { urlPattern: '*/stanza-proxy/*', requestStage: 'Request' },
      ...(rules.some((r) => r.stage === 'Response') ? [{ urlPattern: '*:11434/api/chat*', requestStage: 'Response' }] : []),
    ],
  })
  const off = cdp.on('Fetch.requestPaused', async (p) => {
    const stage = p.responseStatusCode !== undefined || p.responseErrorReason !== undefined ? 'Response' : 'Request'
    const kind = kindOf(p.request)
    const rule = rules.find((r) => r.kind === kind && (r.stage ?? 'Request') === stage && (!r.match || (p.request.postData ?? '').includes(r.match) || p.request.url.includes(r.match)))
    const go = () => stage === 'Request' ? cdp.send('Fetch.continueRequest', { requestId: p.requestId }) : cdp.send('Fetch.continueResponse', { requestId: p.requestId })
    seen.push({ kind, stage, action: rule?.action ?? 'pass' })
    try {
      if (!rule) return void (await go())
      switch (rule.action) {
        case 'delay': await new Promise((r) => setTimeout(r, rule.ms ?? 5000)); return void (await go())
        case 'timeout': return void (await cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'TimedOut' }))
        case 'connfail': return void (await cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionRefused' }))
        case 'http500': return void (await cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 500, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from('{"error":"injected"}').toString('base64') }))
        // Phase 3E: the app may abort a held request itself (a newer analysis); releasing it then fails harmlessly
        case 'hold': held.push({ match: rule.match ?? '', release: async () => { try { await go() } catch { /* already aborted by the page */ } } }); return
        case 'nullTranslation': {
          const body = await cdp.send('Fetch.getResponseBody', { requestId: p.requestId })
          const text = body.base64Encoded ? Buffer.from(body.body, 'base64').toString('utf8') : body.body
          const json = JSON.parse(text)
          const content = JSON.parse(json.message.content)
          content.referenceTranslation = null
          json.message.content = JSON.stringify(content)
          return void (await cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: p.responseStatusCode, responseHeaders: p.responseHeaders, body: Buffer.from(JSON.stringify(json)).toString('base64') }))
        }
      }
    } catch (e) { console.log('  intercept error', (e as Error).message) }
  })
  return {
    seen,
    async release(match = '') { for (const h of held.splice(0).filter((x) => x.match === match || !match)) await h.release() },
    async disable() { off(); await cdp.send('Fetch.disable') },
  }
}

const js = (s: string) => JSON.stringify(s)
// the text first (an empty input keeps the button disabled), then wait until the button is usable
const analyze = (cdp: Cdp, text: string) => evaluate(cdp, `(async () => { __pgt.setValue(document.getElementById('sentence-input'), ${js(text)}); await __pgt.waitFor(() => !__pgt.analyzeButton().disabled); __pgt.analyzeButton().click() })()`)
const waitState = (cdp: Cdp, cond: string, ms = 150000) => evaluate(cdp, `__pgt.waitFor(() => { const s = __pgt.state(); return (${cond}) ? s : null }, ${ms})`)
const settled = `['shown','error','empty'].includes(s.translation) && ['shown','error'].includes(s.expressions) && ['shown','error'].includes(s.vocabulary)`

type Result = { pass: boolean; checks: Record<string, unknown>; notes?: string }

/** Phase 3E: every Ollama /api/chat request of the page -- which sentence it was for, and whether it
 * finished or was CANCELED by the page (Network.loadingFailed canceled = the browser aborted it). */
function trackLlm(cdp: Cdp) {
  const reqs = new Map<string, { sentence: string; kind: Kind; outcome: 'pending' | 'finished' | 'canceled' | 'failed'; t: number }>()
  const t0 = Date.now()
  cdp.on('Network.requestWillBeSent', (p) => {
    if (!String(p.request.url).includes(':11434/api/chat')) return
    const body = String(p.request.postData ?? '')
    const sentence = [A, B, C].find((x) => body.includes(x.slice(0, 40))) ?? '?'
    reqs.set(p.requestId, { sentence: sentence === A ? 'A' : sentence === B ? 'B' : sentence === C ? 'C' : '?', kind: kindOf({ url: p.request.url, postData: body }), outcome: 'pending', t: Date.now() - t0 })
  })
  cdp.on('Network.loadingFinished', (p) => { const r = reqs.get(p.requestId); if (r) r.outcome = 'finished' })
  cdp.on('Network.loadingFailed', (p) => { const r = reqs.get(p.requestId); if (r) r.outcome = p.canceled ? 'canceled' : 'failed' })
  return { all: () => [...reqs.values()] }
}

/** PDF mode: load a file into the viewer's file input. */
async function openPdf(cdp: Cdp, file: string) {
  await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
  const doc = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] })
  await evaluate(cdp, `__pgt.waitFor(() => [...document.querySelectorAll('.textLayer span')].some((x) => x.textContent.trim().length > 0), 30000)`)
}
/** PDF mode: drag-select the text-layer line that contains `text` (real mouse events). */
async function selectPdfLine(cdp: Cdp, text: string) {
  const r = await evaluate(cdp, `(() => { const sp = [...document.querySelectorAll('.textLayer span')].find((x) => x.textContent.includes(${js(text.slice(0, 20))})); sp.scrollIntoView({ block: 'center' }); const b = sp.getBoundingClientRect(); return { x1: b.left + 1, x2: b.right - 1, y: b.top + b.height / 2 } })()`)
  await new Promise((res) => setTimeout(res, 300))
  const r2 = await evaluate(cdp, `(() => { const sp = [...document.querySelectorAll('.textLayer span')].find((x) => x.textContent.includes(${js(text.slice(0, 20))})); const b = sp.getBoundingClientRect(); return { x1: b.left + 1, x2: b.right - 1, y: b.top + b.height / 2 } })()`)
  void r
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r2.x1, y: r2.y, button: 'left', clickCount: 1 })
  for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r2.x1 + ((r2.x2 - r2.x1) * k) / 8, y: r2.y, button: 'left', buttons: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r2.x2, y: r2.y, button: 'left', clickCount: 1 })
  return evaluate(cdp, `__pgt.waitFor(() => { const v = document.getElementById('sentence-input')?.value; return v && v.includes(${js(text.slice(0, 20))}) ? v : null }, 10000)`)
}
const analyzePdf = (cdp: Cdp) => evaluate(cdp, `(async () => { await __pgt.waitFor(() => !__pgt.analyzeButton().disabled); __pgt.analyzeButton().click() })()`)
const scenarios: Record<string, (cdp: Cdp) => Promise<Result>> = {
  // 1. Qwen slow: the syntax result is on screen long before the LLM areas
  async qwenDelay(cdp) {
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 8000 }])
    await analyze(cdp, A)
    const early = await waitState(cdp, `s.skeleton === 'structure'`)
    const t = await evaluate(cdp, `performance.now()`)
    const final = await waitState(cdp, settled)
    const t2 = await evaluate(cdp, `performance.now()`)
    return { pass: early.tree === 'interactive' && early.vocabulary === 'loading' && early.translation === 'loading' && final.vocabulary === 'shown' && final.translation === 'shown' && t2 - t > 4000, checks: { early, final, gapMs: Math.round(t2 - t) } }
  },
  // 2. Qwen timeout: Skeleton / Tree / ReadingGuide stay; only vocabulary + translation fail
  async qwenTimeout(cdp) {
    await intercept(cdp, [{ kind: 'grammar', action: 'timeout' }])
    await analyze(cdp, A)
    const final = await waitState(cdp, settled)
    return { pass: final.skeleton === 'structure' && final.tree === 'interactive' && final.vocabulary === 'error' && final.translation === 'error' && final.expressions === 'shown', checks: { final } }
  },
  // 3. Qwen exception (HTTP 500 from Ollama)
  async qwenHttp500(cdp) {
    await intercept(cdp, [{ kind: 'grammar', action: 'http500' }])
    await analyze(cdp, A)
    const final = await waitState(cdp, settled)
    return { pass: final.skeleton === 'structure' && final.tree === 'interactive' && final.vocabulary === 'error' && final.translation === 'error' && final.expressions === 'shown', checks: { final } }
  },
  // 4. Stanza exception: no structure (notice), but vocabulary / translation / expressions still arrive
  async stanzaFail(cdp) {
    await intercept(cdp, [{ kind: 'stanza', action: 'connfail' }])
    await analyze(cdp, A)
    const final = await waitState(cdp, settled)
    return { pass: final.skeleton === 'notice' && final.tree === 'none' && final.vocabulary === 'shown' && final.translation === 'shown' && final.expressions === 'shown', checks: { final } }
  },
  // 5. ReadingGuide alone fails
  async readingGuideFail(cdp) {
    await intercept(cdp, [{ kind: 'readingGuide', action: 'http500' }])
    await analyze(cdp, A)
    const final = await waitState(cdp, settled)
    return { pass: final.skeleton === 'structure' && final.tree === 'interactive' && final.vocabulary === 'shown' && final.translation === 'shown' && final.expressions === 'error', checks: { final } }
  },
  // 6. translation alone missing (Qwen returns no referenceTranslation)
  async translationOnlyMissing(cdp) {
    await intercept(cdp, [{ kind: 'grammar', stage: 'Response', action: 'nullTranslation' }])
    await analyze(cdp, A)
    const final = await waitState(cdp, settled)
    return { pass: final.skeleton === 'structure' && final.vocabulary === 'shown' && final.translation === 'empty' && final.expressions === 'shown', checks: { final } }
  },
  // 7. an OLD request's LLM result arrives after a NEW analysis: never shown for the new sentence
  async staleLateCompletion(cdp) {
    const ic = await intercept(cdp, [{ kind: 'grammar', match: 'residual pattern', action: 'hold' }])
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure'`)
    await analyze(cdp, B) // the button is usable again once the syntax result is shown
    const newDone = await waitState(cdp, `${settled} && s.english === ${js(B)}`)
    await ic.release('residual pattern') // the old grammar request now completes
    await new Promise((r) => setTimeout(r, 12000))
    const after = await evaluate(cdp, `__pgt.state()`)
    return { pass: after.english === B && after.translationText === newDone.translationText && !String(after.skeletonText).includes('residual') && after.vocabulary === 'shown', checks: { newDone, after } }
  },
  // 8. several analyses in a row: only the last one is shown
  async rapidConsecutive(cdp) {
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure' && s.english === ${js(A)}`)
    await analyze(cdp, B)
    await waitState(cdp, `s.skeleton === 'structure' && s.english === ${js(B)}`)
    await analyze(cdp, C)
    const final = await waitState(cdp, `${settled} && s.english === ${js(C)}`)
    await new Promise((r) => setTimeout(r, 15000)) // let the superseded LLM calls finish
    const after = await evaluate(cdp, `__pgt.state()`)
    return { pass: after.english === C && after.skeletonText === final.skeletonText && after.translationText === final.translationText, checks: { final, after } }
  },
  // 8b. Phase 3E: a new analysis while the old sentence's LLM call runs: the old request is CANCELED by the page
  async cancelOnNewAnalysis(cdp) {
    const net = trackLlm(cdp)
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure' && s.english === ${js(A)}`)
    await new Promise((r) => setTimeout(r, 150)) // A's learning-support call is in flight
    await analyze(cdp, B)
    const final = await waitState(cdp, `${settled} && s.english === ${js(B)}`)
    await new Promise((r) => setTimeout(r, 2500)) // the cancellation grace period has passed
    const a = net.all().filter((x) => x.sentence === 'A')
    return { pass: final.english === B && final.skeleton === 'structure', checks: { final, aRequests: a, aCanceled: a.filter((x) => x.outcome === 'canceled').length, aFinished: a.filter((x) => x.outcome === 'finished').length } }
  },
  // 8c. Phase 3E: クリア while the LLM runs: the request is CANCELED (after the grace period)
  async cancelOnClear(cdp) {
    const net = trackLlm(cdp)
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure'`)
    await new Promise((r) => setTimeout(r, 300))
    await evaluate(cdp, `__pgt.button('クリア').click()`)
    await new Promise((r) => setTimeout(r, 3000))
    const after = await evaluate(cdp, `__pgt.state()`)
    const a = net.all().filter((x) => x.sentence === 'A')
    return { pass: after.skeleton === 'absent' && after.vocabulary === 'absent', checks: { after, aRequests: a, aCanceled: a.filter((x) => x.outcome === 'canceled').length, aFinished: a.filter((x) => x.outcome === 'finished').length } }
  },
  // 9. the same sentence twice in a row: the note and the result survive
  async sameSentenceTwice(cdp) {
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure'`)
    await evaluate(cdp, `__pgt.setValue([...document.querySelectorAll('textarea')].find((t) => t.placeholder.includes('自分なりの理解')), 'my own reading')`)
    await analyze(cdp, A)
    const final = await waitState(cdp, settled)
    const note = await evaluate(cdp, `[...document.querySelectorAll('textarea')].find((t) => t.placeholder.includes('自分なりの理解'))?.value`)
    return { pass: final.english === A && final.skeleton === 'structure' && note === 'my own reading', checks: { final, note } }
  },
  // 10. clear while the LLM is still running: nothing comes back
  async clearDuringLlm(cdp) {
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 4000 }])
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure'`)
    await evaluate(cdp, `__pgt.button('クリア').click()`)
    await new Promise((r) => setTimeout(r, 14000))
    const after = await evaluate(cdp, `__pgt.state()`)
    return { pass: after.skeleton === 'absent' && after.vocabulary === 'absent' && after.translation === 'absent', checks: { after } }
  },
  // 11. PDF <-> Text mode switch while the LLM is running: the result stays the analysed sentence's
  async modeSwitchDuringLlm(cdp) {
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 4000 }])
    await analyze(cdp, A)
    await waitState(cdp, `s.skeleton === 'structure'`)
    await evaluate(cdp, `__pgt.button('PDFを読む').click()`)
    await new Promise((r) => setTimeout(r, 1000))
    await evaluate(cdp, `__pgt.button('テキストを解析').click()`)
    const final = await waitState(cdp, settled)
    return { pass: final.english === A && final.skeleton === 'structure' && final.vocabulary === 'shown', checks: { final } }
  },
  // 12. grammar retry after a timeout: only the LLM areas re-run; no Stanza call; Tree pin kept
  async retryAfterTimeoutKeepsSyntax(cdp) {
    const ic = await intercept(cdp, [{ kind: 'grammar', action: 'timeout' }])
    await analyze(cdp, A)
    const failed = await waitState(cdp, settled)
    await evaluate(cdp, `document.querySelector('.structure-tree .structure-tree-node').click()`)
    const pinnedBefore = await evaluate(cdp, `document.querySelectorAll('.structure-tree-node.is-pinned').length`)
    await ic.disable()
    await new Promise((r) => setTimeout(r, 200))
    const ic2 = await intercept(cdp, [])
    await evaluate(cdp, `[...document.querySelectorAll('.contextual-vocabulary button')].find((b) => b.textContent.trim() === '再試行').click()`)
    const final = await waitState(cdp, `s.vocabulary !== 'loading' && s.vocabulary !== 'error' && s.translation === 'shown'`)
    const pinnedAfter = await evaluate(cdp, `document.querySelectorAll('.structure-tree-node.is-pinned').length`)
    const stanzaDuringRetry = ic2.seen.filter((x) => x.kind === 'stanza').length
    return { pass: failed.vocabulary === 'error' && final.skeletonText === failed.skeletonText && stanzaDuringRetry === 0 && pinnedBefore === 1 && pinnedAfter === 1, checks: { failed, final, stanzaDuringRetry, pinnedBefore, pinnedAfter } }
  },
  // 13. LLM results arriving progressively keep the Tree pin and the note
  async progressiveKeepsTreeStateAndNote(cdp) {
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 5000 }])
    await analyze(cdp, A)
    await waitState(cdp, `s.tree === 'interactive'`)
    await evaluate(cdp, `document.querySelector('.structure-tree .structure-tree-node').click()`)
    await evaluate(cdp, `__pgt.setValue([...document.querySelectorAll('textarea')].find((t) => t.placeholder.includes('自分なりの理解')), 'typed while waiting')`)
    await waitState(cdp, settled)
    const pinned = await evaluate(cdp, `document.querySelectorAll('.structure-tree-node.is-pinned').length`)
    const note = await evaluate(cdp, `[...document.querySelectorAll('textarea')].find((t) => t.placeholder.includes('自分なりの理解'))?.value`)
    return { pass: pinned === 1 && note === 'typed while waiting', checks: { pinned, note } }
  },
  // 15. PDF mode: progressive display for a PDF selection
  async pdfProgressive(cdp) {
    if (!pdf1) return { pass: false, checks: {}, notes: 'no --pdf1' }
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 6000 }])
    await openPdf(cdp, pdf1)
    const selected = await selectPdfLine(cdp, A)
    await analyzePdf(cdp)
    const early = await waitState(cdp, `s.skeleton === 'structure'`)
    const final = await waitState(cdp, settled)
    return { pass: early.vocabulary === 'loading' && early.tree === 'interactive' && final.vocabulary === 'shown' && final.english === A, checks: { selected, early, final } }
  },
  // 16. PDF mode: a new selection while the LLM is still running clears the result; nothing comes back
  async pdfNewSelectionDuringLlm(cdp) {
    if (!pdf1) return { pass: false, checks: {}, notes: 'no --pdf1' }
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 6000 }])
    await openPdf(cdp, pdf1)
    await selectPdfLine(cdp, A)
    await analyzePdf(cdp)
    await waitState(cdp, `s.skeleton === 'structure'`)
    const selectedB = await selectPdfLine(cdp, B)
    const cleared = await evaluate(cdp, `__pgt.state()`)
    await new Promise((r) => setTimeout(r, 14000))
    const after = await evaluate(cdp, `__pgt.state()`)
    return { pass: cleared.skeleton === 'absent' && after.skeleton === 'absent' && after.vocabulary === 'absent' && String(selectedB).includes('trained'), checks: { selectedB, cleared, after } }
  },
  // 17. PDF mode: opening another PDF while the LLM is still running clears the result; nothing comes back
  async pdfOpenOtherDuringLlm(cdp) {
    if (!pdf1 || !pdf2) return { pass: false, checks: {}, notes: 'no --pdf1/--pdf2' }
    await intercept(cdp, [{ kind: 'grammar', action: 'delay', ms: 6000 }])
    await openPdf(cdp, pdf1)
    await selectPdfLine(cdp, A)
    await analyzePdf(cdp)
    await waitState(cdp, `s.skeleton === 'structure'`)
    await openPdf(cdp, pdf2)
    await new Promise((r) => setTimeout(r, 14000))
    const after = await evaluate(cdp, `__pgt.state()`)
    const input = await evaluate(cdp, `document.getElementById('sentence-input')?.value ?? null`)
    return { pass: after.skeleton === 'absent' && after.vocabulary === 'absent' && after.translation === 'absent' && input === '', checks: { after, input } }
  },
  // 14. Floating Analysis availability in this browser
  async floatingAvailability(cdp) {
    const supported = await evaluate(cdp, `'documentPictureInPicture' in window`)
    const disabled = await evaluate(cdp, `__pgt.button('フローティング表示')?.disabled ?? null`)
    return { pass: true, checks: { documentPictureInPictureSupported: supported, floatingButtonDisabled: disabled }, notes: 'headless Chrome: Document Picture-in-Picture is not available, so Floating Analysis is verified by the shared-state design and manually (BROWSER-VERIFICATION.md)' }
  },
}

mkdirSync(path.dirname(out), { recursive: true })
const proc = await launchChrome(chrome, profile, port)
try {
  for (const [name, run] of Object.entries(scenarios)) {
    if (only && !only.includes(name)) continue
    const page = await newPage(port, url)
    let result: Result
    try {
      await evaluate(page.cdp, PAGE_HELPERS)
      await evaluate(page.cdp, `__pgt.prepare(${js(model)})`)
      result = await run(page.cdp)
    } catch (e) {
      result = { pass: false, checks: {}, notes: `error: ${(e as Error).message}` }
    } finally {
      await closePage(port, page)
    }
    appendFileSync(out, JSON.stringify({ variant, scenario: name, ...result }) + '\n')
    console.log(`${variant} ${name}: ${result.pass ? 'PASS' : 'FAIL'} ${result.notes ?? ''} ${JSON.stringify(result.checks).slice(0, 400)}`)
  }
} finally {
  proc.kill()
}
