/**
 * Safety-eval runner. Executes one pipeline variant over a case set and appends one JSON line
 * per case (crash-tolerant). Captures, per case: displayed result, every LLM call (label,
 * latency, raw output), every Stanza /analyze round trip (latency + raw tokens), and the
 * Stanza ClauseFrame/CoreSet internals recomputed from the SAME tokens with the SAME source
 * tree (for parser-vs-converter triage).
 *
 * Variants: baseline | phase1 | phase2a. Sets: all (146) | corpus96 | candidates | known | phase2a | all+phase2a.
 * node --no-warnings benchmark/safety-eval/run.ts --variant baseline --src <baseline-worktree>/src [--src-id baseline/src] \
 *   --set all --out <file.jsonl> [--ids a,b] [--repeat 0]
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES, KNOWN_FAILURE_IDS } from './cases.ts'
import { PHASE2A_CASES } from './cases-phase2a.ts'
import { PHASE2B_CASES } from './cases-phase2b.ts'
import { runBaseline } from './adapters/baseline.ts'
import type { AdapterContext } from './types.ts'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const variant = arg('variant') ?? 'baseline'
const srcRoot = arg('src') ?? (() => { throw new Error('--src required') })()
/** Portable identifier recorded instead of the absolute source path (records must never store
 * machine-specific absolute paths). Defaults to the worktree folder name without its "pgt-wt-"
 * prefix, e.g. ".../pgt-wt-phase1/src" -> "phase1/src". Override with --src-id. */
const srcId = arg('src-id') ?? `${path.basename(path.resolve(srcRoot, '..')).replace(/^pgt-wt-/, '')}/src`
const set = arg('set') ?? 'all'
const outFile = arg('out') ?? (() => { throw new Error('--out required') })()
const ids = arg('ids')?.split(',')
const repeat = Number(arg('repeat') ?? '0')
const model = arg('model') ?? 'qwen2.5:7b-instruct'
const temperature = Number(arg('temperature') ?? '0.1')

type Item = { id: string; set: 'corpus96' | 'candidates' | 'phase2a' | 'phase2b'; split: string; text: string }
const corpus: Item[] = [...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => ({ id: c.id, set: 'corpus96', split: c.split, text: c.text }))
const candidates: Item[] = SAFETY_EVAL_CASES.map((c) => ({ id: c.id, set: 'candidates', split: c.split, text: c.text }))
const phase2a: Item[] = PHASE2A_CASES.map((c) => ({ id: c.id, set: 'phase2a', split: c.split, text: c.text }))
const phase2b: Item[] = PHASE2B_CASES.map((c) => ({ id: c.id, set: 'phase2b', split: c.split, text: c.text }))
// 'all' = the 146 cases of Phase 0/1 (unchanged for comparability); 'phase2a' = the Phase 2A additions
let items = set === 'corpus96' ? corpus : set === 'candidates' ? candidates : set === 'phase2a' ? phase2a : set === 'phase2b' ? phase2b : set === 'all+phase2a' ? [...corpus, ...candidates, ...phase2a] : set === 'all+phase2a+phase2b' ? [...corpus, ...candidates, ...phase2a, ...phase2b] : set === 'known' ? candidates.filter((c) => KNOWN_FAILURE_IDS.includes(c.id)) : [...corpus, ...candidates]
if (ids) items = items.filter((i) => ids.includes(i.id))

const moduleCache = new Map<string, Record<string, any>>()
const load = async (relPaths: string[]) => {
  const merged: Record<string, any> = {}
  for (const rel of relPaths) {
    if (!moduleCache.has(rel)) moduleCache.set(rel, await import(pathToFileURL(path.join(srcRoot, rel)).href))
    Object.assign(merged, moduleCache.get(rel))
  }
  return merged
}

// ---- instrumentation --------------------------------------------------------------------
let stanzaCalls: Array<{ ms: number; ok: boolean; tokens: unknown[] | null; text?: string }> = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.includes(':8010/analyze')) return realFetch(input, init)
  const t = performance.now()
  // Phase 2A: the request text is kept so the parse of the FINAL analysis text is recorded even
  // when the pipeline parses more than one candidate text (equation-representation selection).
  let text: string | undefined
  try { text = JSON.parse(String(init?.body ?? '')).text } catch { /* not JSON */ }
  try {
    const res = await realFetch(input, init)
    const clone = res.clone()
    let tokens: unknown[] | null = null
    try { tokens = ((await clone.json()) as { tokens: unknown[] }).tokens } catch { /* non-JSON */ }
    stanzaCalls.push({ ms: performance.now() - t, ok: res.ok, tokens, text })
    return res
  } catch (e) {
    stanzaCalls.push({ ms: performance.now() - t, ok: false, tokens: null })
    throw e
  }
}) as typeof fetch

const { OllamaProvider } = await load(['llm/providers/ollama/OllamaProvider.ts'])
const base = new OllamaProvider('http://127.0.0.1:11434')
let llmCalls: Array<{ label: string; ms: number; rawText: string }> = []
const provider = {
  healthCheck: () => base.healthCheck(),
  listModels: () => base.listModels(),
  async generateStructured(req: any) {
    const t = performance.now()
    const r = await base.generateStructured(req)
    llmCalls.push({ label: req.callLabel, ms: performance.now() - t, rawText: r.rawText })
    return r
  },
}

const adapters: Record<string, (ctx: AdapterContext) => Promise<any>> = { baseline: runBaseline }
if (variant === 'phase1') adapters.phase1 = (await import('./adapters/phase1.ts')).runPhase1
if (variant === 'phase2a') adapters.phase2a = (await import('./adapters/phase2a.ts')).runPhase2a
if (variant === 'phase2b') adapters.phase2b = (await import('./adapters/phase2b.ts')).runPhase2b
const adapter = adapters[variant]
if (!adapter) throw new Error(`unknown variant ${variant}`)
const SA = await load(['features/grammar/domain/stanzaSyntaxAuthority.ts'])

mkdirSync(path.dirname(outFile), { recursive: true })
for (const [index, item] of items.entries()) {
  stanzaCalls = []; llmCalls = []
  const t = performance.now()
  let rec: any
  try {
    rec = await adapter({ text: item.text, provider, model, temperature, load })
  } catch (e) {
    rec = { error: `THROWN: ${(e as Error).message}`, display: null, pipeline: null, input: null }
  }
  const totalMs = performance.now() - t
  const analysisText = rec?.input?.analysisText
  const tokens = (stanzaCalls.find((c) => c.tokens && c.text === analysisText) ?? stanzaCalls.find((c) => c.tokens))?.tokens as any[] | undefined
  const stanzaInternals = tokens && analysisText ? SA.buildSentenceCoreSetFromStanzaTokens(analysisText, tokens) : null
  const line = {
    variant, srcRoot: srcId, repeat, model, temperature, ...item,
    totalMs, analysisMs: rec?.analysisMs ?? null, readingSupportMs: rec?.readingSupportMs ?? null,
    stanza: { calls: stanzaCalls.map(({ ms, ok }) => ({ ms, ok })), tokens: tokens ?? null, internals: stanzaInternals },
    llm: { count: llmCalls.length, calls: llmCalls },
    ...rec,
    input: rec?.input ? { ...rec.input, projection: { text: rec.input.projection.text, sourceIndexOf: rec.input.projection.sourceIndexOf, syntheticRunSourceRanges: rec.input.projection.syntheticRunSourceRanges ?? [], removedSourceRanges: rec.input.projection.removedSourceRanges ?? null } } : null,
  }
  appendFileSync(outFile, JSON.stringify(line) + '\n')
  console.log(`[${index + 1}/${items.length}] ${item.id} ${Math.round(totalMs)}ms llm=${llmCalls.length} skeleton=${rec?.display?.skeleton?.state}`)
}
