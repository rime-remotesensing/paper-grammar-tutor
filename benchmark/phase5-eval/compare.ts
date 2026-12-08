/**
 * Phase 5 — differences between two conditions of display-eval.ts (same cases): per facet the number
 * of changed cases, and every case whose state / input kind / Basic Skeleton (S, V, IO, O, C, five
 * pattern) changed, with both displays, for judgement. Tree checks (missing / duplicated content,
 * skeleton mismatches, withheld Trees) are summed per condition.
 *
 * node --no-warnings benchmark/phase5-eval/compare.ts --a <x.json> --b <y.json> --out <diff.json> [--slots-from cases.json]
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const A = JSON.parse(readFileSync(arg('a')!, 'utf8'))
const B = JSON.parse(readFileSync(arg('b')!, 'utf8'))
const bById = new Map<string, any>(B.rows.map((r: any) => [r.id, r]))
const subj = (c: any) => (c?.subject && 'text' in c.subject ? `${c.subject.mode}:${c.subject.text}` : c?.subject?.mode ?? null)
const facets: Record<string, (r: any) => unknown> = {
  state: (r) => r.state,
  kind: (r) => r.kind,
  pattern: (r) => r.clause?.patternText ?? null,
  S: (r) => subj(r.clause), V: (r) => r.clause?.verb ?? null, IO: (r) => r.clause?.indirectObject ?? null, O: (r) => r.clause?.object ?? null, C: (r) => r.clause?.complement ?? null,
  phrase: (r) => (r.phrase ? JSON.stringify(r.phrase) : null),
  notices: (r) => r.notices.join('|'),
  tree: (r) => JSON.stringify(r.tree.map((n: any) => [n.depth, n.role, n.text, n.clauseType ?? null])),
  vocabRole: (r) => JSON.stringify(r.vocab.map((v: any) => [v.w, v.label, v.usage, v.role, v.clauseRole ?? null])),
  targets: (r) => JSON.stringify(r.targets.map((t: any) => [t.role, t.text])),
}
const skeletonFacets = ['state', 'kind', 'pattern', 'S', 'V', 'IO', 'O', 'C', 'phrase']
const same = (k: string, a: any, b: any) => JSON.stringify(facets[k]!(a)) === JSON.stringify(facets[k]!(b))
const changedCount: Record<string, number> = {}
const changed: any[] = []
for (const a of A.rows) {
  const b = bById.get(a.id)
  if (!b) continue
  const ks = Object.keys(facets).filter((k) => !same(k, a, b))
  for (const k of ks) changedCount[k] = (changedCount[k] ?? 0) + 1
  if (ks.some((k) => skeletonFacets.includes(k))) {
    const brief = (r: any) => ({ state: r.state, kind: r.kind, S: subj(r.clause), V: r.clause?.verb ?? null, IO: r.clause?.indirectObject ?? null, O: r.clause?.object ?? null, C: r.clause?.complement ?? null, pattern: r.clause?.patternText ?? null, phrase: r.phrase ? `${r.phrase.preposition ?? '-'} / ${r.phrase.headPhrase} / ${r.phrase.headWord}` : null, reason: r.reason })
    changed.push({ id: a.id, set: a.set, analysis: a.analysis, facets: ks, a: brief(a), b: brief(b) })
  }
}
const totals = (d: any) => ({
  cases: d.rows.length,
  states: d.rows.reduce((m: any, r: any) => ((m[r.state] = (m[r.state] ?? 0) + 1), m), {}),
  treeWithheld: d.rows.filter((r: any) => r.treeRejected > 0 || (r.state === 'structure' && r.tree.length === 0)).length,
  missingTokens: d.rows.reduce((s: number, r: any) => s + (r.checks?.missing.length ?? 0), 0),
  casesWithMissing: d.rows.filter((r: any) => (r.checks?.missing.length ?? 0) > 0).length,
  duplicatedTokens: d.rows.reduce((s: number, r: any) => s + (r.checks?.duplicated.length ?? 0), 0),
  skeletonMismatches: d.rows.reduce((s: number, r: any) => s + r.skeletonMismatches, 0),
  groundingRejections: d.rows.reduce((s: number, r: any) => s + r.grounding, 0),
  treeNodes: d.rows.reduce((s: number, r: any) => s + r.tree.length, 0),
  clauseNodes: d.rows.reduce((s: number, r: any) => s + r.tree.filter((n: any) => n.clauseType).length, 0),
  readingTargets: d.rows.reduce((s: number, r: any) => s + r.targets.length, 0),
  productMsMedian: (() => { const v = d.rows.map((r: any) => r.productMs).sort((x: number, y: number) => x - y); return v[Math.floor(v.length / 2)] })(),
  productMsMax: Math.max(...d.rows.map((r: any) => r.productMs)),
})
const out = { a: arg('a'), b: arg('b'), totals: { a: totals(A), b: totals(B) }, changedCases: changedCount, skeletonChanged: changed.length, changed }
writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
console.log(JSON.stringify({ totals: out.totals, changedCases: changedCount, skeletonChanged: changed.length }, null, 1))
