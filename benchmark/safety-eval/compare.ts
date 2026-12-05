/**
 * Compares two scored runs (score.ts output) case by case and writes a Markdown report.
 * node --no-warnings benchmark/safety-eval/compare.ts <baseline-score.json> <phase1-score.json> <out.md>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const [baseFile, nextFile, outFile] = process.argv.slice(2) as [string, string, string]
const base = JSON.parse(readFileSync(baseFile, 'utf8'))
const next = JSON.parse(readFileSync(nextFile, 'utf8'))
const nextById = new Map<string, any>(next.rows.map((r: any) => [r.id, r]))

const fmtRate = (x: any) => (x?.rate === null || x?.rate === undefined ? 'n/a' : `${x.hits}/${x.n} (${(x.rate * 100).toFixed(1)}%)`)
const line = (label: string, a: string | number, b: string | number) => `| ${label} | ${a} | ${b} |`
const disp = (d: any) => d.state === 'skeleton' ? `S=${d.S ?? '∅'} / V=${d.V ?? '∅'}${d.O ? ` / O=${d.O}` : ''}${d.C ? ` / C=${d.C}` : ''}${d.IO ? ` / IO=${d.IO}` : ''} [${d.pattern}]` : `«${d.state}»`

const sections: string[] = []
for (const scope of ['overall', 'corpus96', 'candidates'] as const) {
  const a = base[scope]; const b = next[scope]
  sections.push(`### ${scope}\n\n| metric | baseline | phase1 |\n|---|---|---|`,
    line('cases', a.cases, b.cases),
    line('display states', JSON.stringify(a.states), JSON.stringify(b.states)),
    line('fabricated/ungrounded displayed elements', a.fabricatedElements, b.fabricatedElements),
    line('cases with fabricated elements', a.casesWithFabricatedElements, b.casesWithFabricatedElements),
    line('grounded but wrong-role elements (gold)', a.wrongRoleElements, b.wrongRoleElements),
    line('elements rejected by invariants', a.rejectedByInvariants, b.rejectedByInvariants),
    line('correct display (gold)', fmtRate(a.correctDisplay), fmtRate(b.correctDisplay)),
    line('undetermined (no skeleton shown)', fmtRate(a.undetermined), fmtRate(b.undetermined)),
    line('false rejection (gold-correct core withheld)', fmtRate(a.falseRejection), fmtRate(b.falseRejection)),
    line('non-clausal shown as complete clause', fmtRate(a.nonclausalAsComplete), fmtRate(b.nonclausalAsComplete)),
    line('complete-sentence skeleton: all slots correct', fmtRate(a.completeSentenceSkeleton.itemAllSlotsCorrect), fmtRate(b.completeSentenceSkeleton.itemAllSlotsCorrect)),
    ...['subject', 'verb', 'object', 'complement', 'indirectObject', 'pattern'].map((s) => line(`  slot ${s}`, fmtRate(a.completeSentenceSkeleton[s]), fmtRate(b.completeSentenceSkeleton[s]))),
    line('LLM calls total (per case mean)', `${a.llm.callsTotal} (${a.llm.callsPerCaseMean})`, `${b.llm.callsTotal} (${b.llm.callsPerCaseMean})`),
    line('LLM calls by label', JSON.stringify(a.llm.byLabel), JSON.stringify(b.llm.byLabel)),
    line('total ms p50 / p95', `${a.timingMs.total.p50} / ${a.timingMs.total.p95}`, `${b.timingMs.total.p50} / ${b.timingMs.total.p95}`),
    line('analysis ms p50 / p95', `${a.timingMs.analysis.p50} / ${a.timingMs.analysis.p95}`, `${b.timingMs.analysis.p50} / ${b.timingMs.analysis.p95}`),
    line('reading support ms p50 / p95', `${a.timingMs.readingSupport.p50} / ${a.timingMs.readingSupport.p95}`, `${b.timingMs.readingSupport.p50} / ${b.timingMs.readingSupport.p95}`),
    line('Stanza HTTP ms p50 / p95', `${a.timingMs.stanzaHttp.p50} / ${a.timingMs.stanzaHttp.p95}`, `${b.timingMs.stanzaHttp.p50} / ${b.timingMs.stanzaHttp.p95}`),
    '')
}

const changed: string[] = ['| id | set | baseline display | phase1 display | baseline correct | phase1 correct |', '|---|---|---|---|---|---|']
const regressions: string[] = []
for (const a of base.rows) {
  const b = nextById.get(a.id)
  if (!b) continue
  const same = JSON.stringify([a.displayed.state, a.displayed.S, a.displayed.V, a.displayed.O, a.displayed.C, a.displayed.IO, a.displayed.pattern]) ===
    JSON.stringify([b.displayed.state, b.displayed.S, b.displayed.V, b.displayed.O, b.displayed.C, b.displayed.IO, b.displayed.pattern])
  if (!same) changed.push(`| ${a.id} | ${a.set} | ${disp(a.displayed)} | ${disp(b.displayed)} | ${a.correctDisplay} | ${b.correctDisplay} |`)
  if (a.correctDisplay === true && b.correctDisplay === false) regressions.push(a.id)
}

const md = [
  '# Phase 0 baseline vs Phase 1 -- safety evaluation comparison',
  '',
  `- baseline: ${base.runDir}`,
  `- phase1:   ${next.runDir}`,
  '- Gold provenance: candidates = provisional AI-only annotation (humanVerified=false); corpus96 = existing repo gold (not re-audited). All gold-based numbers are PROVISIONAL.',
  '- Each case was run once (repeat 0) for the full set; known-failure cases have 4 additional repeats (see score JSON `knownFailureRepeats`). Qwen output is non-deterministic at temperature 0.1.',
  '',
  ...sections,
  '## Cases whose displayed Basic Skeleton changed',
  '',
  ...changed,
  '',
  `## Regressions (baseline correct -> phase1 not correct): ${regressions.length ? regressions.join(', ') : 'none'}`,
  '',
  '## Known-failure repeats',
  '',
  '| id | baseline runs: distinct displays | phase1 runs: distinct displays |',
  '|---|---|---|',
  ...base.knownFailureRepeats.map((r: any) => {
    const p = next.knownFailureRepeats.find((x: any) => x.id === r.id)
    return `| ${r.id} | ${r.runs} runs: ${r.displayedVerbs.join(' ; ')} | ${p ? `${p.runs} runs: ${p.displayedVerbs.join(' ; ')}` : 'n/a'} |`
  }),
  '',
  '## Existing Tree metrics (metrics.ts evaluateTree; corpus96 cases whose analysis text equals raw text)',
  '',
  `- baseline: ${JSON.stringify(base.existingTreeMetricsCorpus96)}`,
  `- phase1:   ${JSON.stringify(next.existingTreeMetricsCorpus96)}`,
  '',
  '## Resources',
  '',
  '```json',
  JSON.stringify({ baseline: base.resources, phase1: next.resources }, null, 2),
  '```',
].join('\n')
writeFileSync(outFile, md)
console.log(`wrote ${outFile}; changed=${changed.length - 2}; regressions=${regressions.length}`)
