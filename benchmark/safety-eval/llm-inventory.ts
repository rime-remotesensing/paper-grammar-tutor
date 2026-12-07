/**
 * Phase 3 — per-LLM-call-kind statistics of learning-run.ts records (cold runs): number of calls,
 * cases with the call, prompt / output tokens and wall time (median and total).
 * node --no-warnings benchmark/safety-eval/llm-inventory.ts <file.jsonl> [<out.json>]
 */
import { readFileSync, writeFileSync } from 'node:fs'
const [file, out] = process.argv.slice(2)
if (!file) throw new Error('usage: llm-inventory.ts <file.jsonl> [<out.json>]')
const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.cache === 'cold')
const by = new Map<string, { calls: number; cases: Set<string>; prompt: number[]; output: number[]; ms: number[] }>()
for (const r of rows) for (const c of r.calls ?? []) {
  const kind = c.label.replace(/\.(initial|repair\.\d+)$/, (m: string) => (m.startsWith('.repair') ? '.repair' : ''))
  const e = by.get(kind) ?? { calls: 0, cases: new Set<string>(), prompt: [], output: [], ms: [] }
  e.calls++; e.cases.add(r.id); if (c.promptTokens !== null) e.prompt.push(c.promptTokens); if (c.outputTokens !== null) e.output.push(c.outputTokens); e.ms.push(c.end - c.start)
  by.set(kind, e)
}
const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]! : null)
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const table = [...by.entries()].sort((a, b) => b[1].calls - a[1].calls).map(([kind, e]) => ({
  kind, calls: e.calls, cases: e.cases.size, of: rows.length,
  promptTokensMedian: med(e.prompt), outputTokensMedian: med(e.output), msMedian: Math.round(med(e.ms) ?? 0),
  promptTokensTotal: sum(e.prompt), outputTokensTotal: sum(e.output), msTotal: Math.round(sum(e.ms)),
}))
console.table(table)
if (out) writeFileSync(out, JSON.stringify({ source: file.split(/[\/]/).pop(), cases: rows.length, table }, null, 1))
