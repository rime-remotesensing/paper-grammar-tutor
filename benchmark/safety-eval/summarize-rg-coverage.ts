/**
 * Phase 3 final check — summarises rg-coverage.ts files: targets, shown notes, reasons for missing
 * notes, heuristic usefulness of shown notes, per group (the 48-case quality set / the 5 long
 * sentences), coverage on the targets COMMON to every file of the same case (same display text),
 * tokens and Reading Guide inference time, and the resources recorded at the start of each run.
 *
 * node --no-warnings benchmark/safety-eval/summarize-rg-coverage.ts --out <out.json> <name>=<file.jsonl> ...
 */
import { readFileSync, writeFileSync } from 'node:fs'

const outIdx = process.argv.indexOf('--out')
const out = process.argv[outIdx + 1]!
const specs = process.argv.slice(2).filter((a, i, all) => a.includes('=') && all[i - 1] !== '--out')
const LONG = new Set(['d33-long-50', 'bh23-long-50-80', 'h20-long-80', 'd34-long-80', 'bh24-long-80-plus'])
const data = specs.map((s) => { const [name, file] = s.split('=') as [string, string]; const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); return { name, meta: rows.find((r) => r.kind === 'meta'), end: rows.find((r) => r.kind === 'end'), cases: rows.filter((r) => r.kind === 'case') } })
const norm = (t: string) => t.replace(/\s+/g, ' ').trim()
// targets present (same display text) in every file for a case
const common = new Map<string, Set<string>>()
for (const d of data) for (const c of d.cases) {
  const texts = new Set<string>(c.targets.map((t: any) => norm(t.text)))
  const prev = common.get(c.id)
  common.set(c.id, prev ? new Set([...prev].filter((x) => texts.has(x))) : texts)
}
const med = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.floor((s.length - 1) / 2)]!) }
const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null)
const summary: any = {}
for (const d of data) {
  const groups: any = {}
  for (const [g, f] of [['all', () => true], ['quality48', (id: string) => !LONG.has(id)], ['long5', (id: string) => LONG.has(id)]] as const) {
    const cs = d.cases.filter((c) => f(c.id))
    const ts = cs.flatMap((c) => c.targets)
    const statuses: Record<string, number> = {}
    for (const t of ts) { const k = t.status === 'dropped' && t.dropReason ? `dropped:${t.dropReason}` : t.status; statuses[k] = (statuses[k] ?? 0) + 1 }
    const shown = ts.filter((t: any) => t.status === 'shown')
    const flags: Record<string, number> = {}
    for (const t of shown) for (const fl of t.flags) flags[fl] = (flags[fl] ?? 0) + 1
    const useful = shown.filter((t: any) => t.flags.length === 0).length
    const comm = cs.flatMap((c) => c.targets.filter((t: any) => common.get(c.id)?.has(norm(t.text))))
    const commShown = comm.filter((t: any) => t.status === 'shown')
    groups[g] = {
      cases: cs.length, targets: ts.length, shown: shown.length, coveragePct: pct(shown.length, ts.length),
      usefulShown: useful, usefulCoveragePct: pct(useful, ts.length), usefulOfShownPct: pct(useful, shown.length),
      missingReasons: statuses, shownFlags: flags,
      casesWithTargetsButNoNote: cs.filter((c) => c.targets.length > 0 && !c.targets.some((t: any) => t.status === 'shown')).length,
      common: { targets: comm.length, shown: commShown.length, coveragePct: pct(commShown.length, comm.length), useful: commShown.filter((t: any) => t.flags.length === 0).length, usefulPct: pct(commShown.filter((t: any) => t.flags.length === 0).length, comm.length) },
      tokensMedian: { prompt: med(cs.map((c) => c.calls.at(-1)?.promptTokens ?? 0)), output: med(cs.map((c) => c.calls.at(-1)?.outputTokens ?? 0)) },
      inferenceMsMedian: med(cs.map((c) => c.calls.reduce((s: number, k: any) => s + k.wallMs, 0))),
      repairs: cs.reduce((s, c) => s + Math.max(0, c.calls.length - 1), 0), doneLength: cs.reduce((s, c) => s + c.calls.filter((k: any) => k.doneReason === 'length').length, 0),
      expressions: cs.reduce((s, c) => s + c.expressions, 0),
    }
  }
  summary[d.name] = { numCtx: d.meta?.numCtx, resources: d.meta?.resources, warmupMs: d.meta?.warmupMs, truncationLogLines: d.end?.truncationLogLinesDuringRun, groups }
}
writeFileSync(out, JSON.stringify({ note: 'usefulness flags are heuristics (labelOnly / chineseWord / repeatedText / tooShort); common = targets with the same display text in every listed file', summary }, null, 1))
for (const [n, s] of Object.entries<any>(summary)) for (const g of ['quality48', 'long5', 'all']) {
  const x = s.groups[g]
  console.log(`${n.padEnd(14)} ${g.padEnd(9)} targets=${x.targets} shown=${x.shown} cov=${x.coveragePct}% useful=${x.usefulCoveragePct}% (of shown ${x.usefulOfShownPct}%) common cov=${x.common.coveragePct}% useful=${x.common.usefulPct}% noNote=${x.casesWithTargetsButNoNote} reasons=${JSON.stringify(x.missingReasons)} flags=${JSON.stringify(x.shownFlags)} tok=${x.tokensMedian.prompt}/${x.tokensMedian.output} ms=${x.inferenceMsMedian}`)
}
