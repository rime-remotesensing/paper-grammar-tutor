/**
 * Phase 3E — does aborting an HTTP request make Ollama STOP the inference, or only stop the
 * client from waiting? Measured from the outside, against the running Ollama, with Node's fetch
 * + AbortController (the same mechanism the browser uses). Three levels are separated:
 *   1. client wait   : the aborted fetch rejects immediately (AbortError);
 *   2. HTTP          : the connection is closed (the server sees a disconnect);
 *   3. inference     : the GPU work stops -- observable as (a) a following short request no longer
 *                      waiting behind the aborted long one, (b) GPU utilisation dropping, and
 *                      (c) the aborted request's prompt never producing a response.
 *
 * Scenarios (each repeated --repeat times, alternating):
 *   serial     : long A, then short B sent right after A starts (A not aborted) -> B waits for A
 *   abortRun   : long A, aborted after --abort-ms while generating; B sent right after the abort
 *   abortQueue : long A (not aborted), long C sent behind it and aborted while QUEUED; then B
 *   alone      : short B only (reference)
 * For each: B's latency (send -> response), and nvidia-smi GPU utilisation sampled every 100 ms.
 *
 * node --no-warnings benchmark/safety-eval/ollama-cancel-probe.ts --out <file.jsonl> [--repeat 5] [--abort-ms 800]
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const out = arg('out') ?? (() => { throw new Error('--out required') })()
const repeat = Number(arg('repeat') ?? '5')
const abortMs = Number(arg('abort-ms') ?? '800')
const MODEL = arg('model') ?? 'qwen2.5:7b-instruct'
const URL_ = 'http://127.0.0.1:11434/api/chat'

// Constructed prompts: A/C ask for a long answer (bounded by num_predict), B for a short one.
const LONG = (tag: string) => ({ model: MODEL, stream: false, options: { temperature: 0.1, num_predict: 600, seed: 1 }, messages: [{ role: 'user', content: `(${tag}) Write a detailed, numbered list of 40 distinct practical tips for writing clear academic English, one sentence each.` }] })
const SHORT = { model: MODEL, stream: false, options: { temperature: 0.1, num_predict: 20, seed: 1 }, messages: [{ role: 'user', content: 'Reply with exactly the word: ready' }] }

let t0 = 0
const now = () => Math.round(performance.now() - t0)

function post(body: unknown, signal?: AbortSignal) {
  const start = now()
  return fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
    .then(async (r) => ({ ok: r.ok, start, end: now(), evalCount: ((await r.json()) as any).eval_count ?? null, aborted: false }))
    .catch((e) => ({ ok: false, start, end: now(), evalCount: null, aborted: (e as Error).name === 'AbortError' }))
}

/** nvidia-smi utilisation every 100 ms until stopped. */
function sampleGpu() {
  const samples: Array<{ t: number; util: number }> = []
  const proc = spawn('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits', '-lms', '100'])
  proc.stdout.on('data', (d) => { for (const line of String(d).split('\n')) { const v = Number(line.trim()); if (line.trim() && Number.isFinite(v)) samples.push({ t: now(), util: v }) } })
  return { stop: () => { proc.kill(); return samples } }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function scenario(name: string) {
  t0 = performance.now()
  const gpu = sampleGpu()
  const rec: any = { scenario: name }
  if (name === 'alone') {
    rec.B = await post(SHORT)
  } else if (name === 'serial') {
    const a = post(LONG('A'))
    await sleep(abortMs)
    rec.Bsent = now()
    rec.B = await post(SHORT)
    rec.A = await a
  } else if (name === 'abortRun') {
    const ca = new AbortController()
    const a = post(LONG('A'), ca.signal)
    await sleep(abortMs)
    ca.abort()
    rec.abortedAt = now()
    rec.A = await a
    rec.B = await post(SHORT)
  } else if (name === 'abortQueue') {
    const a = post(LONG('A'))
    await sleep(150)
    const cc = new AbortController()
    const c = post(LONG('C'), cc.signal)
    await sleep(abortMs)
    cc.abort()
    rec.abortedAt = now()
    rec.C = await c
    rec.B = await post(SHORT)
    rec.A = await a
  }
  await sleep(300)
  const samples = gpu.stop()
  rec.Blatency = rec.B.end - rec.B.start
  // mean GPU utilisation in the second after the abort vs the second before it
  if (rec.abortedAt !== undefined) {
    const mean = (a: number, b: number) => { const xs = samples.filter((s) => s.t >= a && s.t < b).map((s) => s.util); return xs.length ? Math.round(xs.reduce((x, y) => x + y, 0) / xs.length) : null }
    rec.gpuBeforeAbort = mean(rec.abortedAt - 600, rec.abortedAt)
    rec.gpuAfterAbort = mean(rec.abortedAt + 300, rec.abortedAt + 900)
  }
  rec.gpuSamples = samples.length
  return rec
}

mkdirSync(path.dirname(out), { recursive: true })
await post(SHORT) // warm the model
for (let i = 0; i < repeat; i++) {
  for (const name of i % 2 === 0 ? ['alone', 'serial', 'abortRun', 'abortQueue'] : ['abortQueue', 'abortRun', 'serial', 'alone']) {
    const rec = await scenario(name)
    appendFileSync(out, JSON.stringify({ rep: i, abortMs, ...rec }) + '\n')
    console.log(`${i} ${name} B=${rec.Blatency}ms${rec.A ? ` A=${rec.A.end - rec.A.start}ms aborted=${rec.A.aborted}` : ''}${rec.C ? ` C aborted=${rec.C.aborted} at ${rec.C.end}` : ''}${rec.gpuBeforeAbort !== undefined ? ` gpu ${rec.gpuBeforeAbort}%->${rec.gpuAfterAbort}%` : ''}`)
    await sleep(1500)
  }
}
