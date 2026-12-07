/**
 * Phase 4 — co-existence probe with the running product services (read-only use of their APIs; no
 * setting is changed). With an optional comparison parser service and an optional concurrent parse
 * load, measures:
 *  - Qwen (Ollama) inference: n fixed generations (temperature 0, fixed seed, num_predict, the
 *    product's num_ctx 4096): wall time, eval tokens/s, load time; /api/ps size vs size_vram (CPU
 *    offload = size_vram < size);
 *  - PaddleOCR: one /ocr/page request on a fixed page image (status, time);
 *  - the parser under load: latencies / errors of the concurrent /analyze loop.
 *
 * node --no-warnings benchmark/parser-eval/coexist.ts --ollama http://127.0.0.1:11434 --paddle http://127.0.0.1:8008
 *   --png <page.png> --label <name> --out <out.json> [--parser <service> --inputs <inputs.json> --load] [--n 3]
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d }
const ollama = arg('ollama')!, paddle = arg('paddle')!, parser = arg('parser'), n = Number(arg('n', '3'))
const MODEL = 'qwen2.5:7b-instruct'
const PROMPT = 'Explain in Japanese, in about 120 words, the grammatical structure of this sentence: "The method, offering improved spatial accuracy, is limited by the availability of training data."'
async function generate() {
  const t = performance.now()
  const r = await fetch(`${ollama}/api/generate`, { method: 'POST', body: JSON.stringify({ model: MODEL, prompt: PROMPT, stream: false, options: { temperature: 0, seed: 7, num_predict: 160, num_ctx: 4096 } }) })
  const j: any = await r.json()
  return { status: r.status, wallMs: Math.round(performance.now() - t), loadMs: Math.round((j.load_duration ?? 0) / 1e6), evalCount: j.eval_count, evalTokPerS: j.eval_duration ? +(j.eval_count / (j.eval_duration / 1e9)).toFixed(1) : null, promptEvalMs: Math.round((j.prompt_eval_duration ?? 0) / 1e6), error: j.error ?? null }
}
async function ps() {
  const j: any = await (await fetch(`${ollama}/api/ps`)).json()
  return (j.models ?? []).map((m: any) => ({ name: m.name, size: m.size, sizeVram: m.size_vram, cpuOffloadBytes: m.size - m.size_vram, contextLength: m.context_length ?? null }))
}
async function ocr() {
  const png = readFileSync(arg('png')!)
  const fd = new FormData()
  fd.append('file', new Blob([png], { type: 'image/png' }), 'page.png')
  const t = performance.now()
  const r = await fetch(`${paddle}/ocr/page`, { method: 'POST', body: fd })
  const j: any = await r.json().catch(() => null)
  return { status: r.status, ms: Math.round(performance.now() - t), lines: j?.lines?.length ?? j?.items?.length ?? null }
}
// optional concurrent parse load: long inputs first, cycling until stopped
let stop = false
const loadLat: number[] = []; let loadErrors = 0
async function loadLoop() {
  const texts = (JSON.parse(readFileSync(arg('inputs')!, 'utf8')).inputs as any[]).map((e) => e.analysis).sort((a: string, b: string) => b.length - a.length)
  let i = 0
  while (!stop) {
    const t = performance.now()
    try { const r = await fetch(`${parser}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: texts[i++ % texts.length] }) }); await r.json(); if (!r.ok) loadErrors++ } catch { loadErrors++ }
    loadLat.push(performance.now() - t)
  }
}
const parserHealthBefore = parser ? await (await fetch(`${parser}/health`)).json().catch(() => null) : null
const warm = await generate() // loads the model if it is not loaded
const load = parser && process.argv.includes('--load') ? loadLoop() : null
const gens = []
for (let i = 0; i < n; i++) gens.push(await generate())
const psAfter = await ps()
const ocrRes = await ocr()
stop = true
await load
const s = [...loadLat].sort((a, b) => a - b)
const out = {
  label: arg('label'), parser: parser ? { config: parserHealthBefore?.config, device: parserHealthBefore?.device, concurrentLoad: !!load } : null,
  warmup: warm, generations: gens, medianWallMs: gens.map((g) => g.wallMs).sort((a, b) => a - b)[Math.floor((gens.length - 1) / 2)],
  medianTokPerS: gens.map((g) => g.evalTokPerS ?? 0).sort((a, b) => a - b)[Math.floor((gens.length - 1) / 2)],
  ollamaPs: psAfter, ocr: ocrRes,
  parserUnderLoad: load ? { requests: loadLat.length, errors: loadErrors, medianMs: Math.round(s[Math.floor((s.length - 1) / 2)] ?? 0), p95Ms: Math.round(s[Math.max(0, Math.ceil(s.length * 0.95) - 1)] ?? 0) } : null,
  parserHealthAfter: parser ? await (await fetch(`${parser}/health`)).json().catch(() => ({ error: 'unreachable' })) : null,
}
writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
console.log(JSON.stringify({ label: out.label, medianWallMs: out.medianWallMs, tokPerS: out.medianTokPerS, offload: psAfter.map((m: any) => m.cpuOffloadBytes), ocr: ocrRes, load: out.parserUnderLoad }))
