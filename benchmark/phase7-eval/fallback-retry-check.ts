/**
 * Phase 7 — the cache after a fallback to Qwen, in the real app: with the translation service stopped,
 * a sentence is analysed (the translation falls back to Qwen); the service is started again and the SAME
 * sentence is analysed again in the SAME page (same in-memory cache) -- the translation must now come
 * from PLaMo, not from the cached fallback. A third analysis checks that the PLaMo result is cached.
 *
 * node --no-warnings benchmark/phase7-eval/fallback-retry-check.ts --url <app> --compose-dir <product worktree> --out <out.json>
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { evaluate, launchChrome, newPage, PAGE_HELPERS } from '../safety-eval/browser/cdp.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const url = arg('url')!, out = arg('out')!, composeDir = arg('compose-dir')!
const chrome = arg('chrome') ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const translationUrl = arg('translation-url') ?? 'http://127.0.0.1:11436'
const port = 9336
const TEXT = 'Under mild assumptions, the cumulative regret of the proposed algorithm is bounded by $O(\\sqrt{T})$.'
const compose = (cmd: string) => execSync(`docker compose ${cmd} ollama-translate`, { cwd: composeDir, stdio: 'pipe' })

async function warmUp() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${translationUrl}/api/version`)).ok) break } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 1000))
  }
  const T = (t: string) => `<|plamo:tag|>${t}`
  await fetch(`${translationUrl}/api/generate`, { method: 'POST', body: JSON.stringify({
    model: 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M', raw: true, stream: false, keep_alive: '24h',
    prompt: `${T('dataset')}<|plamo:msg|>translation${T('input')}<|plamo:msg|>Hello.${T('output')}<|plamo:key|>lang<|plamo:val|>ja<|plamo:msg|>`,
    options: { temperature: 0, num_ctx: 4096, num_predict: 1024, num_thread: 8, stop: ['<|plamo:tag|>', '<|plamo:bos|>'] } }) })
}

const READ = String.raw`(async () => {
  const details = [...document.querySelectorAll('details')].find((d) => (d.querySelector('summary')?.innerText ?? '').includes('参考訳'))
  if (details && !details.open) { details.open = true; await __pgt.sleep(200) }
  return {
    source: document.querySelector('.translation-source')?.innerText ?? null,
    translation: (details?.querySelector('p')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 200),
    vocabulary: [...document.querySelectorAll('.vocabulary-card-heading')].map((h) => (h.closest('li') ?? h.parentElement).innerText.replace(/\s+/g, ' ').split(' 文中')[0]).slice(0, 6),
  }
})()`

const proc = await launchChrome(chrome, path.join(tmpdir(), 'pgt-phase7-chrome-fallback'), port)
const steps: unknown[] = []
try {
  const { cdp } = await newPage(port, url)
  await evaluate(cdp, PAGE_HELPERS)
  await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('テキストを解析')).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('テキストを解析').click()`)
  await evaluate(cdp, `__pgt.waitFor(() => document.getElementById('sentence-input')).then(() => 0)`)
  await evaluate(cdp, `(() => { const t = document.getElementById('sentence-input'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(TEXT)}); t.dispatchEvent(new Event('input', { bubbles: true })); return 0 })()`)
  const analyse = async (label: string) => {
    await evaluate(cdp, `__pgt.waitFor(() => { const b = __pgt.button('解析する'); return b && !b.disabled }, 120000).then(() => 0)`)
    const t0 = Date.now()
    await evaluate(cdp, `__pgt.button('解析する').click()`)
    await evaluate(cdp, `__pgt.sleep(500).then(() => __pgt.waitFor(() => document.querySelector('.translation-source') && document.querySelector('.vocabulary-card-heading'), 120000)).then(() => __pgt.sleep(500)).then(() => 0)`)
    const r = { step: label, ms: Date.now() - t0, ...(await evaluate(cdp, READ) as object) }
    steps.push(r)
    console.log(JSON.stringify(r))
  }
  compose('stop')
  await analyse('1: translation service stopped')
  compose('start')
  await warmUp()
  await analyse('2: service back, same sentence, same page')
  await analyse('3: same sentence again (PLaMo result cached)')
} finally {
  proc.kill()
  compose('start')
}
writeFileSync(out, JSON.stringify(steps, null, 1))
