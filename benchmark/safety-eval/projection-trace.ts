/**
 * Phase 2A — stage-by-stage trace of the grammar-input normalization (citation removal ->
 * equation placeholder -> display-equation shielding -> relational math shielding) for given
 * sentences, plus the raw Stanza parse of the final analysis text and the CoreSet built from it.
 * Records, per stage: text, sourceIndexOf, recorded synthetic ranges (with kind when present),
 * and removed source ranges when the source tree records them; and which source characters are
 * no longer represented in the analysis text at all ("lost").
 *
 * node --no-warnings benchmark/safety-eval/projection-trace.ts --src <worktree>/src [--src-id phase1/src] \
 *   --out <file.json> [--ids h16-equation,...] [--text "..."]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES } from './cases.ts'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const srcRoot = arg('src') ?? (() => { throw new Error('--src required') })()
const srcId = arg('src-id') ?? `${path.basename(path.resolve(srcRoot, '..')).replace(/^pgt-wt-/, '')}/src`
const outFile = arg('out') ?? (() => { throw new Error('--out required') })()
const STANZA = arg('stanza') ?? 'http://127.0.0.1:8010'

const all = [
  ...[...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => ({ id: c.id, text: c.text })),
  ...SAFETY_EVAL_CASES.map((c) => ({ id: c.id, text: c.text })),
]
const ids = arg('ids')?.split(',')
let items = ids ? all.filter((c) => ids.includes(c.id)) : []
const extra = arg('text')
if (extra) items.push({ id: 'adhoc', text: extra })
if (arg('cases')) {
  const mod = await import(pathToFileURL(path.resolve(arg('cases')!)).href)
  items = [...items, ...(mod.PHASE2A_CASES as Array<{ id: string; text: string }>)]
}

const load = async (rel: string) => import(pathToFileURL(path.join(srcRoot, rel)).href)
const tp = await load('features/grammar/domain/textProjection.ts')
const cit = await load('features/grammar/domain/citationNormalization.ts')
const eq = await load('features/grammar/domain/equationPlaceholder.ts')
const sh = await load('features/grammar/domain/scientificTextShielding.ts')
const mr = await load('features/grammar/domain/mathRunProjection.ts')
const gin = await load('features/grammar/domain/grammarInputNormalization.ts')
const sa = await load('features/grammar/domain/stanzaSyntaxAuthority.ts')
// Phase 2A (later step): equation-representation selection; absent in older source trees
const sel = existsSync(path.join(srcRoot, 'features/grammar/domain/equationRepresentationSelection.ts'))
  ? await load('features/grammar/domain/equationRepresentationSelection.ts') : null

const snap = (p: any) => ({
  text: p.text,
  sourceIndexOf: p.sourceIndexOf,
  syntheticRunSourceRanges: p.syntheticRunSourceRanges ?? [],
  removedSourceRanges: p.removedSourceRanges ?? null,
})
function lostSource(source: string, p: any) {
  const covered = new Array(source.length).fill(false)
  for (const i of p.sourceIndexOf) if (i !== null) covered[i] = true
  for (const r of p.syntheticRunSourceRanges ?? []) for (let i = r.sourceStart; i < r.sourceEnd; i++) covered[i] = true
  const runs: Array<{ start: number; end: number; text: string }> = []
  for (let i = 0; i < source.length; i++) {
    if (covered[i]) continue
    let j = i
    while (j < source.length && !covered[j]) j++
    runs.push({ start: i, end: j, text: source.slice(i, j) })
    i = j
  }
  return runs
}

const out: any[] = []
for (const item of items) {
  const source = item.text.trim()
  const s0 = tp.projectionFromSource(source)
  const s1 = cit.removeCitationMarkersFromProjection(s0)
  const s2 = eq.normalizeEquationPlaceholdersInProjection(s1)
  const s3 = sh.shieldDisplayEquationsInProjection(s2)
  const s4 = mr.shieldRelationalMathRuns(s3, source)
  const surrogateStage = gin.projectSentenceForGrammarAnalysis(source)
  const selection = sel ? await sel.selectGrammarAnalysisProjections(source) : null
  const final = selection ? selection.projection : surrogateStage
  const r = await fetch(`${STANZA}/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: final.text }) })
  const tokens = r.ok ? ((await r.json()) as any).tokens : null
  const core = tokens ? sa.buildSentenceCoreSetFromStanzaTokens(final.text, tokens) : null
  out.push({
    id: item.id, srcRoot: srcId, source,
    stages: { citationRemoved: snap(s1), equationPlaceholder: snap(s2), displayShielded: snap(s3), mathShielded: snap(s4) },
    finalEqualsComposedStages: surrogateStage.text === s4.text,
    equationRepresentation: selection ? { chosen: selection.representation, selected: snap(selection.projection) } : 'not-available-in-this-source-tree',
    analysisText: final.text,
    lostSourceText: lostSource(source, final),
    stanza: tokens?.map((t: any) => ({ id: t.id, text: t.text, upos: t.upos, head: t.head, deprel: t.deprel, start: t.start, end: t.end, sliceOk: final.text.slice(t.start, t.end) === t.text })) ?? null,
    coreSet: core?.coreSet ? {
      subject: core.coreSet.subject, subjectPresentationText: core.coreSet.subjectPresentationText,
      predicates: core.coreSet.predicateCores.map((p: any) => ({ verb: p.verb, object: p.object, complement: p.complement, indirectObject: p.indirectObject, pattern: p.pattern })),
    } : null,
  })
  console.log(`${item.id}\n  source:   ${source}\n  analysis: ${final.text}\n  lost:     ${JSON.stringify(lostSource(source, final).map((x) => x.text))}`)
}
mkdirSync(path.dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(out, null, 1))
