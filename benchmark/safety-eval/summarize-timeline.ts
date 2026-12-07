/**
 * Phase 2C — summarises timeline-run.ts (data timeline) and browser-timeline.ts (rendered
 * timeline) records: median / p95 per variant × cache (cold / warm) × group (all / complete /
 * non-complete), plus the median paired difference (Phase 2C − Phase 2B, same case and cache).
 *
 * node --no-warnings benchmark/safety-eval/summarize-timeline.ts data <dir-with-phase2b.jsonl+phase2c.jsonl> <out.json>
 * node --no-warnings benchmark/safety-eval/summarize-timeline.ts browser <browser.jsonl> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PHASE2B_EXTRA_GOLD, PHASE2B_CASES } from './cases-phase2b.ts'

const [mode, input, out] = process.argv.slice(2)
if (!mode || !input || !out) throw new Error('usage: summarize-timeline.ts data|browser <in> <out.json>')

// non-complete = gold kind other than a plain complete clause (provisional AI gold, Phase 2B)
const goldKind = new Map<string, string>()
for (const c of PHASE2B_CASES) goldKind.set(c.id, c.gold.kind + (c.gold.imperative ? '+imperative' : ''))
for (const [id, g] of Object.entries(PHASE2B_EXTRA_GOLD)) goldKind.set(id, (g as any).kind + ((g as any).imperative ? '+imperative' : ''))
const isComplete = (id: string) => (goldKind.get(id) ?? 'clause') === 'clause'

const q = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]!) }
const stat = (xs: number[]) => ({ n: xs.length, p50: q(xs, 0.5), p95: q(xs, 0.95) })
const read = (f: string) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))

let rows: any[]
let metrics: Record<string, (r: any) => number | null | undefined>
if (mode === 'data') {
  rows = [...read(path.join(input, 'phase2b.jsonl')), ...read(path.join(input, 'phase2c.jsonl'))].filter((r) => r.inject === 'none' || r.inject === undefined)
  metrics = {
    stanzaDone: (r) => (r.stanza.length ? Math.max(...r.stanza.map((s: any) => s.end)) : null),
    csrBuildAndValidate: (r) => r.csrBuildMs,
    projections: (r) => r.marks.projections,
    skeletonDataReady: (r) => r.marks.syntaxDisplay,
    vocabularyTranslationDataReady: (r) => r.marks.grammarData,
    readingGuideDataReady: (r) => r.marks.readingGuide,
    allDone: (r) => r.marks.allDone,
    llmCalls: (r) => r.llmCount,
  }
} else {
  rows = read(input).filter((r) => !r.error)
  metrics = {
    skeletonDom: (r) => r.marks.skeleton, skeletonPainted: (r) => r.marks.skeletonPaint,
    treeInteractiveDom: (r) => r.marks.tree, treeInteractivePainted: (r) => r.marks.treePaint,
    vocabularyDom: (r) => r.marks.vocabulary, vocabularyPainted: (r) => r.marks.vocabularyPaint,
    readingGuideDom: (r) => r.marks.readingGuide, readingGuidePainted: (r) => r.marks.readingGuidePaint,
    translationDom: (r) => r.marks.translation, translationPainted: (r) => r.marks.translationPaint,
    ollamaRequests: (r) => r.ollamaRequests,
  }
}

const groups: Record<string, (r: any) => boolean> = { all: () => true, complete: (r) => isComplete(r.id), nonComplete: (r) => !isComplete(r.id) }
const summary: any = { mode, source: path.basename(input), note: 'ms from the analysis start; p95 over few cases is indicative only', cases: new Set(rows.map((r) => r.id)).size, groups: {} }
for (const [gname, gf] of Object.entries(groups)) {
  const g: any = {}
  for (const cache of ['cold', 'warm']) {
    const c: any = {}
    for (const [mname, mf] of Object.entries(metrics)) {
      const per = (v: string) => rows.filter((r) => r.variant === v && r.cache === cache && gf(r)).map(mf).filter((x): x is number => typeof x === 'number')
      const a = rows.filter((r) => r.variant === 'phase2b' && r.cache === cache && gf(r))
      const b = new Map(rows.filter((r) => r.variant === 'phase2c' && r.cache === cache && gf(r)).map((r) => [r.id, r]))
      const diffs = a.map((r) => { const rb = b.get(r.id); const x = mf(r), y = rb ? mf(rb) : null; return typeof x === 'number' && typeof y === 'number' ? y - x : null }).filter((x): x is number => x !== null)
      c[mname] = { phase2b: stat(per('phase2b')), phase2c: stat(per('phase2c')), pairedDiffMedian: q(diffs, 0.5) }
    }
    g[cache] = c
  }
  summary.groups[gname] = g
}
writeFileSync(out, JSON.stringify(summary, null, 1))
console.log(JSON.stringify(summary.groups.all.cold, null, 0))
