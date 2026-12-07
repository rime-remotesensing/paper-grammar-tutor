/**
 * Phase 4 — parses every distinct analysis text of inputs.json with one service, sequentially, and
 * records the raw response + client-side HTTP latency. `--repeat n` parses everything n times (the
 * record keeps the first response; latencies of every pass are kept). `--ssplit` also asks the
 * service's /ssplit endpoint (sentence count) for the phase4 sets.
 *
 * node --no-warnings benchmark/parser-eval/run-parse.ts --base http://127.0.0.1:8021 --inputs <inputs.json>
 *   --out <records.jsonl> [--label A-cpu] [--repeat 1] [--ssplit] [--only phase4-new,phase4-known]
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d }
const has = (n: string) => process.argv.includes(`--${n}`)
const base = arg('base')!, out = arg('out')!, label = arg('label', base)!
const repeat = Number(arg('repeat', '1'))
const only = arg('only')?.split(',')
const data = JSON.parse(readFileSync(arg('inputs')!, 'utf8'))
const inputs = (data.inputs as any[]).filter((e) => !only || e.sets.some((s: string) => only.includes(s)))

async function post(path: string, body: unknown) {
  const t = performance.now()
  const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const ms = performance.now() - t
  return { status: r.status, ms, body: r.ok ? await r.json() : await r.text() }
}

const health = await (await fetch(`${base}/health`)).json().catch(() => null)
const rows: any[] = []
const lat: Record<string, number[]> = {}
for (let pass = 0; pass < repeat; pass++) {
  for (const e of inputs) {
    const res = await post('/analyze', { text: e.analysis })
    ;(lat[e.key] ??= []).push(res.ms)
    if (pass === 0) {
      const row: any = { key: e.key, ids: e.ids, sets: e.sets, analysis: e.analysis, status: res.status, response: res.body }
      if (has('ssplit') && e.sets.some((s: string) => s.startsWith('phase4'))) row.ssplit = (await post('/ssplit', { text: e.analysis })).body
      rows.push(row)
    }
  }
}
for (const r of rows) r.latencyMs = lat[r.key]!.map((x) => Math.round(x * 10) / 10)
const end = await (await fetch(`${base}/health`)).json().catch(() => null)
writeFileSync(out, [JSON.stringify({ kind: 'meta', label, base: base.replace(/^https?:\/\/[^/]+/, '<service>'), health, healthAtEnd: end, repeat, inputs: rows.length }), ...rows.map((r) => JSON.stringify({ kind: 'case', ...r }))].join('\n') + '\n')
const all = Object.values(lat).flat().sort((a, b) => a - b)
console.log(JSON.stringify({ label, inputs: rows.length, errors: rows.filter((r) => r.status !== 200).length, medianMs: Math.round(all[Math.floor(all.length / 2)]!), p95Ms: Math.round(all[Math.floor(all.length * 0.95)]!) }))
