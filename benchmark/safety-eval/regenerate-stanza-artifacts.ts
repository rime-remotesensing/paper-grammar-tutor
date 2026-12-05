/**
 * Regenerates the 96-sentence raw Stanza parse artifacts the corpus gates / parity test read
 * (`benchmark/results/generalization/stanza-{development,holdout,blind-v2}.json`), from the
 * RUNNING local Stanza service (same pipeline config as production: package `default`,
 * tokenize_no_ssplit, source-regrounded offsets). Input = each case's raw `text`, exactly as
 * the frozen generator (stanzaRawEval.ts) fed it.
 *
 * These are REGENERATED artifacts, not the original frozen ones (which were never committed).
 * Every file carries a `generatedBy` identity header; a parity result computed against them is
 * "current parser output vs current converter / frozen adapter", i.e. CHANGE DETECTION, never
 * a linguistic-accuracy score.
 *
 * Usage: node benchmark/safety-eval/regenerate-stanza-artifacts.ts <outDir> [<extraOutDir> ...]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DEVELOPMENT_CASES, LOCKED_HOLDOUT_CASES } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'

const STANZA = 'http://127.0.0.1:8010'
const outDirs = process.argv.slice(2)
if (outDirs.length === 0) throw new Error('usage: regenerate-stanza-artifacts.ts <outDir> [...]')

const health = await (await fetch(`${STANZA}/health`)).json()
if (health.status !== 'ok' || health.modelReady !== true) throw new Error(`Stanza not ready: ${JSON.stringify(health)}`)

const splits = [
  { file: 'stanza-development.json', cases: DEVELOPMENT_CASES },
  { file: 'stanza-holdout.json', cases: LOCKED_HOLDOUT_CASES },
  { file: 'stanza-blind-v2.json', cases: BLIND_HOLDOUT_V2 },
]
for (const split of splits) {
  const results = []
  for (const item of split.cases) {
    const res = await fetch(`${STANZA}/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: item.text }) })
    if (!res.ok) throw new Error(`${item.id}: HTTP ${res.status}`)
    const body = await res.json() as { tokens: unknown[] }
    results.push({ id: item.id, text: item.text, tokens: body.tokens })
  }
  const payload = {
    generatedBy: {
      tool: 'benchmark/safety-eval/regenerate-stanza-artifacts.ts',
      generatedAt: new Date().toISOString(),
      kind: 'REGENERATED (not the original frozen artifact)',
      service: health,
    },
    summary: { cases: results.length },
    results,
  }
  for (const dir of outDirs) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, split.file), JSON.stringify(payload, null, 2))
  }
  console.log(`${split.file}: ${results.length} cases`)
}
