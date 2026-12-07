/**
 * Phase 4 — consecutive analysis: n requests back to back (the existing-case texts in order), as when
 * a user analyses one sentence after another; reports total time and per-request median / p95.
 * node --no-warnings benchmark/parser-eval/burst.ts --base <service> --inputs <inputs.json> --n 50 --out <burst.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d }
const base = arg('base')!, n = Number(arg('n', '50'))
const texts = (JSON.parse(readFileSync(arg('inputs')!, 'utf8')).inputs as any[]).filter((e) => !e.sets.every((s: string) => s.startsWith('phase4'))).slice(0, n).map((e) => e.analysis)
const lat: number[] = []
const t0 = performance.now()
for (const text of texts) {
  const t = performance.now()
  const r = await fetch(`${base}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
  await r.json()
  lat.push(performance.now() - t)
}
const total = performance.now() - t0
const s = [...lat].sort((a, b) => a - b)
const res = { n: texts.length, totalMs: Math.round(total), medianMs: Math.round(s[Math.floor((s.length - 1) / 2)]!), p95Ms: Math.round(s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]!), maxMs: Math.round(s.at(-1)!) }
writeFileSync(arg('out')!, JSON.stringify(res, null, 1))
console.log(JSON.stringify(res))
