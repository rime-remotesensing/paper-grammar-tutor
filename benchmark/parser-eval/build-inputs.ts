/**
 * Phase 4 — builds the input list: every existing evaluation case (learning-run-cases.ts) + the new
 * held-out set + the known issues, projected exactly as the product sends text to the parser
 * (trimSentenceForAnalysis + projectSentenceForGrammarAnalysis of the given --src). Distinct
 * analysis texts are parsed once; `ids` lists every case that shares one.
 *
 * node --no-warnings benchmark/parser-eval/build-inputs.ts --src <product src> --out <inputs.json>
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ALL_CASES } from '../safety-eval/learning-run-cases.ts'
import { PHASE4_KNOWN, PHASE4_NEW } from './cases-phase4.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); if (i < 0) throw new Error(`--${n} required`); return process.argv[i + 1]! }
const src = arg('src')
const m: any = {}
for (const rel of ['features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/llmInputProjection.ts']) Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href))

const cases = [
  ...ALL_CASES.map((c) => ({ id: c.id, set: c.set, text: c.text })),
  ...PHASE4_NEW.map((c) => ({ id: c.id, set: 'phase4-new', text: c.text })),
  ...PHASE4_KNOWN.map((c) => ({ id: c.id, set: 'phase4-known', text: c.text })),
]
const byText = new Map<string, { analysis: string; trimmed: string; ids: string[]; sets: string[] }>()
const caseRows = []
for (const c of cases) {
  const trimmed = m.trimSentenceForAnalysis(c.text)
  const analysis = m.projectSentenceForGrammarAnalysis(trimmed).text
  caseRows.push({ ...c, trimmed, analysis })
  const e = byText.get(analysis) ?? { analysis, trimmed, ids: [] as string[], sets: [] as string[] }
  e.ids.push(c.id); if (!e.sets.includes(c.set)) e.sets.push(c.set)
  byText.set(analysis, e)
}
const perSet: Record<string, { cases: number; distinctTexts: number }> = {}
for (const c of caseRows) { perSet[c.set] ??= { cases: 0, distinctTexts: 0 }; perSet[c.set]!.cases++ }
for (const set of Object.keys(perSet)) perSet[set]!.distinctTexts = new Set(caseRows.filter((c) => c.set === set).map((c) => c.analysis)).size
const inputs = [...byText.values()].map((e, i) => ({ key: `t${String(i).padStart(3, '0')}`, ...e }))
const summary = { cases: caseRows.length, distinctAnalysisTexts: inputs.length, sharedTexts: inputs.filter((e) => e.ids.length > 1).length, perSet }
writeFileSync(arg('out'), JSON.stringify({ summary, cases: caseRows, inputs }, null, 1))
console.log(JSON.stringify(summary, null, 1))
