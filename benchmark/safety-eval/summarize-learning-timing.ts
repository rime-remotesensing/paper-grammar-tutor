/**
 * Phase 3 — summarises learning-interleave.sh output: per variant (phase2c / phase3) and cache
 * (cold / warm), median and p95 of the data-ready times (ms from the analysis start), LLM calls,
 * tokens and LLM wall time, plus the median paired difference (phase3 - phase2c, same case and
 * cache), and the container / GPU resources sampled while each variant was running (the run order
 * log gives each process's start time).
 *
 * node --no-warnings benchmark/safety-eval/summarize-learning-timing.ts <timing dir> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [dir, out] = process.argv.slice(2)
if (!dir || !out) throw new Error('usage: summarize-learning-timing.ts <dir> <out.json>')
const read = (f: string) => readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
const rows = [...read('phase2c.jsonl'), ...read('phase3.jsonl')]
const q = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]!) }
const stat = (xs: number[]) => ({ n: xs.length, p50: q(xs, 0.5), p95: q(xs, 0.95) })
const metrics: Record<string, (r: any) => number | null | undefined> = {
  syntaxDisplay: (r) => r.marks?.syntaxDisplay,
  learningData: (r) => r.marks?.learningData,
  readingGuide: (r) => r.marks?.readingGuide,
  allDone: (r) => r.marks?.allDone,
  llmCalls: (r) => r.llmCount,
  promptTokens: (r) => r.promptTokens,
  outputTokens: (r) => r.outputTokens,
  llmWallMs: (r) => r.llmMs,
}
const summary: any = { note: 'ms from the analysis start; alternating runs, fresh process per (case, variant); p95 over 30 cases is indicative only', cases: new Set(rows.map((r) => r.id)).size, cache: {} }
for (const cache of ['cold', 'warm']) {
  const c: any = {}
  for (const [name, f] of Object.entries(metrics)) {
    const per = (v: string) => rows.filter((r) => r.variant === v && r.cache === cache).map(f).filter((x): x is number => typeof x === 'number')
    const b = new Map(rows.filter((r) => r.variant === 'phase3' && r.cache === cache).map((r) => [r.id, r]))
    const diffs = rows.filter((r) => r.variant === 'phase2c' && r.cache === cache).map((r) => { const y = b.get(r.id); const x0 = f(r), y0 = y ? f(y) : null; return typeof x0 === 'number' && typeof y0 === 'number' ? y0 - x0 : null }).filter((x): x is number => x !== null)
    c[name] = { phase2c: stat(per('phase2c')), phase3: stat(per('phase3')), pairedDiffMedian: q(diffs, 0.5) }
  }
  summary.cache[cache] = c
}

// resources: samples inside each variant's process windows
try {
  const order = readFileSync(path.join(dir, 'order.log'), 'utf8').trim().split('\n').map((l) => { const [t, v, id] = l.split(' '); return { t: Date.parse(t!), v: v!, id: id! } })
  const finished = Date.parse(readFileSync(path.join(dir, 'finished.txt'), 'utf8').trim())
  const csv = readFileSync(path.join(dir, 'resources.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','))
  const variantAt = (t: number) => { let v: string | null = null; for (const o of order) if (o.t <= t) v = o.v; return t <= finished ? v : null }
  const mib = (s: string) => { const m = /([\d.]+)\s*([KMG]i?B)/i.exec(s); if (!m) return null; const n = Number(m[1]); const u = m[2]!.toUpperCase(); return u.startsWith('G') ? n * 1024 : u.startsWith('K') ? n / 1024 : n }
  const acc: Record<string, Record<string, number[]>> = {}
  for (const row of csv) {
    const [ts, source, name, cpu, mem, gpuMem, gpuUtil] = row
    const v = variantAt(Date.parse(ts!))
    if (!v) continue
    const bucket = (acc[v] ??= {})
    if (source === 'docker' && /ollama|stanza/.test(name ?? '')) {
      const key = /ollama/.test(name!) ? 'ollama' : 'stanza'
      ;(bucket[`${key}Cpu%`] ??= []).push(Number(String(cpu).replace('%', '')))
      const m = mib(mem ?? ''); if (m !== null) (bucket[`${key}MemMiB`] ??= []).push(m)
    }
    if (source === 'gpu') {
      if (gpuMem) (bucket['gpuMemMiB'] ??= []).push(Number(gpuMem))
      if (gpuUtil) (bucket['gpuUtil%'] ??= []).push(Number(gpuUtil))
    }
  }
  summary.resources = Object.fromEntries(Object.entries(acc).map(([v, b]) => [v, Object.fromEntries(Object.entries(b).map(([k, xs]) => [k, { n: xs.length, p50: q(xs, 0.5), p95: q(xs, 0.95), max: Math.round(Math.max(...xs)) }]))]))
} catch (e) {
  summary.resources = { error: String((e as Error).message) }
}
writeFileSync(out, JSON.stringify(summary, null, 1))
console.log(JSON.stringify(summary.cache.cold, null, 0))
console.log(JSON.stringify(summary.resources))
