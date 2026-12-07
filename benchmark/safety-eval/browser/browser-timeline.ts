/**
 * Phase 2C — RENDERED timeline in a real (headless) Chrome: for each case, Phase 2B and Phase 2C
 * are run alternately (order flipped per case), each in a fresh tab (cold: empty in-memory
 * caches), then the same sentence is analysed again in that tab (warm: caches hit).
 *
 * Recorded per area (ms from the click on the analyze button): the first DOM commit showing the
 * area's result (MutationObserver) and the frame after it (two requestAnimationFrame callbacks,
 * i.e. after the browser could paint): skeleton, tree (interactive Tree buttons), vocabulary,
 * readingGuide (表現・語法 final), translation (参考訳 final); plus Ollama /api/chat requests
 * seen by the browser.
 *
 * node --no-warnings benchmark/safety-eval/browser/browser-timeline.ts --chrome <chrome.exe>
 *   --profile <scratch profile dir> --a http://127.0.0.1:5174 --b http://127.0.0.1:5175
 *   --ids a,b,... --out <file.jsonl> [--model qwen2.5:7b-instruct] [--port 9333]
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { GENERALIZATION_DATASET } from '../../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES } from '../cases.ts'
import { PHASE2A_CASES } from '../cases-phase2a.ts'
import { PHASE2B_CASES } from '../cases-phase2b.ts'
import { closePage, evaluate, launchChrome, newPage, PAGE_HELPERS } from './cdp.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const chrome = need('chrome'), profile = need('profile'), out = need('out')
const urls: Record<string, string> = { phase2b: need('a'), phase2c: need('b') }
const model = arg('model') ?? 'qwen2.5:7b-instruct'
const port = Number(arg('port') ?? '9333')
const ALL = [...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2, ...SAFETY_EVAL_CASES, ...PHASE2A_CASES, ...PHASE2B_CASES].map((c) => ({ id: c.id, text: c.text }))
const items = need('ids').split(',').map((id) => ALL.find((c) => c.id === id) ?? (() => { throw new Error(`unknown id ${id}`) })())

mkdirSync(path.dirname(out), { recursive: true })
const proc = await launchChrome(chrome, profile, port)
try {
  for (const [i, item] of items.entries()) {
    const order = i % 2 === 0 ? ['phase2b', 'phase2c'] : ['phase2c', 'phase2b']
    for (const variant of order) {
      const page = await newPage(port, urls[variant]!)
      let llm = 0
      page.cdp.on('Network.requestWillBeSent', (p) => { if (String(p.request.url).includes(':11434/api/chat')) llm++ })
      try {
        await evaluate(page.cdp, PAGE_HELPERS)
        await evaluate(page.cdp, `__pgt.prepare(${JSON.stringify(model)})`)
        await evaluate(page.cdp, `__pgt.setValue(document.getElementById('sentence-input'), ${JSON.stringify(item.text)})`)
        for (const cache of ['cold', 'warm']) {
          llm = 0
          if (cache === 'warm') {
            // empty the result areas first (クリア), so every area is measured from absent to shown;
            // the in-memory caches of this tab are kept
            await evaluate(page.cdp, `__pgt.waitFor(() => __pgt.button('クリア') && !__pgt.button('クリア').disabled).then(() => __pgt.button('クリア').click())`)
            await evaluate(page.cdp, `__pgt.sleep(200).then(() => __pgt.setValue(document.getElementById('sentence-input'), ${JSON.stringify(item.text)}))`)
          }
          await evaluate(page.cdp, `__pgt.waitFor(() => !__pgt.analyzeButton().disabled)`)
          const r = await evaluate(page.cdp, `__pgt.measure()`)
          // let late LLM calls (legacy structure calls after ReadingGuide) finish before counting
          await new Promise((res) => setTimeout(res, cache === 'cold' ? 6000 : 500))
          const line = { variant, cache, id: item.id, marks: r.marks, timedOut: r.timedOut ?? false, final: { ...r.final, translationText: undefined, skeletonText: r.final.skeletonText }, ollamaRequests: llm }
          appendFileSync(out, JSON.stringify(line) + '\n')
          console.log(`${variant} ${cache} ${item.id} skeleton=${Math.round(r.marks.skeleton ?? -1)}/${Math.round(r.marks.skeletonPaint ?? -1)} tree=${Math.round(r.marks.tree ?? -1)} vocab=${Math.round(r.marks.vocabulary ?? -1)} rg=${Math.round(r.marks.readingGuide ?? -1)} tr=${Math.round(r.marks.translation ?? -1)} llm=${llm}${r.timedOut ? ' TIMEOUT' : ''}`)
        }
      } catch (e) {
        appendFileSync(out, JSON.stringify({ variant, id: item.id, error: String((e as Error).message) }) + '\n')
        console.log(`${variant} ${item.id} ERROR ${(e as Error).message}`)
      } finally {
        await closePage(port, page)
      }
    }
  }
} finally {
  proc.kill()
}
