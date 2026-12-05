/**
 * Scores one variant run directory (all.r0.jsonl + known.r*.jsonl + resources.csv).
 *
 * Metric families are kept SEPARATE on purpose:
 *  - gold-free safety metrics (fabricated / ungrounded / placeholder-leak elements) -- computed
 *    for every displayed element of every case;
 *  - gold-based role metrics, using the provisional AI-only candidate gold
 *    (cases.ts, humanVerified:false) and the existing 96-sentence repo gold
 *    (provenance not re-audited). Every number derived from gold is PROVISIONAL;
 *  - existing Tree metrics (metrics.ts evaluateTree), only for corpus cases whose analysis text
 *    equals the raw text (offsets are otherwise not comparable) -- the excluded count is reported;
 *  - per-case triage (parser vs converter vs pipeline) is a HEURISTIC label, not a measurement:
 *    no gold dependency trees exist yet, so a converter-only accuracy (gold tree in) is NOT
 *    computed here.
 *
 * node --no-warnings benchmark/safety-eval/score.ts <runDir> <out.json>
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { evaluateTree } from '../generalization/metrics.ts'
import { SAFETY_EVAL_CASES, type GoldSkeleton, type SafetyEvalCase, type SlotSpec } from './cases.ts'

const runDir = process.argv[2]!
const outFile = process.argv[3]!
const readJsonl = (f: string) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
const all = readJsonl(path.join(runDir, 'all.r0.jsonl'))
const known = readdirSync(runDir).filter((f) => /^known\.r\d+\.jsonl$/.test(f)).flatMap((f) => readJsonl(path.join(runDir, f)))

const candidateById = new Map<string, SafetyEvalCase>(SAFETY_EVAL_CASES.map((c) => [c.id, c]))
const corpusById = new Map([...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => [c.id, c]))

// ---- text normalization for gold comparison (citation-insensitive, whitespace/punct trimmed)
function norm(s: string | null | undefined): string | null {
  if (s === null || s === undefined) return null
  return s
    .replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '')
    .replace(/\s*\((?:[A-Z][\p{L}-]+(?: et al\.)?(?: (?:and|&) [A-Z][\p{L}-]+)?),? \d{4}[a-z]?\)/gu, '')
    .replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '').trim()
}
const slotText = (spec: SlotSpec): string | null => (spec === null ? null : typeof spec === 'string' ? spec : spec.text)

// ---- gold-free grounding of a displayed span (analysis-text coordinates)
interface Tok { start: number; end: number; upos: string | null; feats?: string | null; head: number; deprel: string; id: number; text: string }
function spanProblems(text: string, tokens: Tok[] | null, span: { text: string; start: number; end: number } | null | undefined, displayed: string | null | undefined, source: string): string[] {
  const problems: string[] = []
  if (span) {
    if (span.start < 0 || span.end > text.length || span.start >= span.end) problems.push('ungrounded-offsets')
    else {
      if (text.slice(span.start, span.end) !== span.text) problems.push('text-mismatch')
      if (tokens && tokens.length) {
        const starts = new Set(tokens.map((t) => t.start)); const ends = new Set(tokens.map((t) => t.end))
        if (!starts.has(span.start) || !ends.has(span.end)) problems.push('subword-or-misaligned')
      }
    }
  }
  if (displayed) {
    for (const marker of ['MATH_EXPR', '[EQUATION', 'the formula']) {
      if (displayed.includes(marker) && !source.includes(marker)) problems.push(`placeholder-leak:${marker}`)
    }
  }
  return problems
}

function flattenTree(nodes: any[]): any[] { return nodes.flatMap((n) => [n, ...flattenTree(n.children ?? [])]) }

interface Row {
  id: string; set: string; split: string; category: string
  state: string; error: string | null
  fabricated: Array<{ where: string; text: string | null; problems: string[] }>
  goldKind: 'clause' | 'nonclausal' | null
  slotResults: Record<string, boolean> | null
  wrongRoleSlots: string[]
  correctDisplay: boolean | null
  undetermined: boolean
  nonclausalAsComplete: boolean | null
  falseRejection: boolean | null
  rejectedElements: number
  llmCount: number; llmLabels: string[]; totalMs: number; analysisMs: number | null; readingSupportMs: number | null; stanzaMs: number | null
  triage: string | null
  displayed: Record<string, unknown>
  vocabularyShown: boolean
  expressionsStatus: string
  translationPresent: boolean
  treeShown: boolean
}

function compareSkeleton(gold: GoldSkeleton, sk: any): Record<string, boolean> {
  const r: Record<string, boolean> = {}
  const s = gold.subject
  if (s && typeof s === 'object' && ('implied' in s || 'absent' in s)) r.subject = sk.subject == null
  else r.subject = norm(sk.subject) === norm(slotText(s as SlotSpec))
  r.verb = gold.verb.alternatives.some((alt) => norm(sk.verb) === norm(Array.isArray(alt) ? alt.join(' ') : alt))
  r.indirectObject = norm(sk.indirectObject) === norm(slotText(gold.indirectObject))
  r.object = norm(sk.object) === norm(slotText(gold.object))
  r.complement = norm(sk.complement) === norm(slotText(gold.complement))
  r.pattern = gold.pattern === 'notApplicable' ? !sk.pattern || sk.pattern === 'other' : sk.pattern === gold.pattern
  return r
}

function corpusGoldSkeleton(item: any): GoldSkeleton {
  const p = item.gold.primaryCore
  return {
    subject: item.gold.subject.text, verb: { alternatives: [p.verb.text] },
    indirectObject: p.indirectObject?.text ?? null, object: p.object?.text ?? null, complement: p.complement?.text ?? null,
    pattern: p.pattern === 'other' ? 'notApplicable' : p.pattern,
  }
}

function triage(rec: any, goldKind: string | null, correct: boolean | null): string | null {
  if (correct !== false) return null
  const tokens: Tok[] = rec.stanza?.tokens ?? []
  const root = tokens.find((t) => t.head === 0)
  const src = rec.pipeline?.syntaxAuthority?.source
  if (src === 'legacy-qwen-fallback' && rec.display?.skeleton?.state === 'skeleton') return 'pipeline: Qwen syntax fallback displayed'
  if (!root) return 'unknown: no parse'
  const verbal = root.upos === 'VERB' || root.upos === 'AUX' || tokens.some((t) => t.head === root.id && t.deprel.startsWith('cop'))
  const nonFinite = /VerbForm=(Inf|Ger|Part)/.test(root.feats ?? '') || tokens.some((t) => t.head === root.id && t.deprel === 'mark')
  if (goldKind === 'nonclausal' && verbal && nonFinite) return 'converter: non-finite/marked root treated as a main clause (parser output carries the signal)'
  if (goldKind === 'nonclausal' && verbal) return 'parser-or-converter: predicate-like root for a non-clausal gold (needs gold tree)'
  if (goldKind === 'clause' && !verbal) return 'parser-suspect: no predicate-like root for a clausal gold'
  return 'converter-or-parser: needs gold dependency tree to separate'
}

function scoreRecord(rec: any): Row {
  const cand = candidateById.get(rec.id)
  const corp = corpusById.get(rec.id)
  const sk = rec.display?.skeleton ?? { state: 'analysis-error' }
  const text: string = rec.input?.analysisText ?? ''
  const source: string = rec.input?.trimmed ?? rec.text
  const tokens: Tok[] | null = rec.stanza?.tokens ?? null
  const fabricated: Row['fabricated'] = []
  if (sk.state === 'skeleton') {
    for (const slot of ['subject', 'subjectHead', 'verb', 'indirectObject', 'object', 'complement']) {
      const displayed = slot === 'subjectHead' ? sk.subjectHead : sk[slot]
      if (displayed == null && !sk.spans?.[slot]) continue
      const problems = spanProblems(text, tokens, sk.spans?.[slot], displayed, source)
      if (problems.length) fabricated.push({ where: `skeleton.${slot}`, text: displayed ?? sk.spans?.[slot]?.text ?? null, problems })
    }
  }
  if (rec.display?.tree?.shown) {
    for (const node of flattenTree(rec.display.tree.nodes ?? [])) {
      if (!node.text) continue
      const problems = spanProblems(text, tokens, { text: node.text, start: node.start, end: node.end }, node.text, source).filter((p) => p !== 'text-mismatch')
      if (problems.length) fabricated.push({ where: `tree.${node.role}`, text: node.text, problems })
    }
  }

  let goldKind: Row['goldKind'] = null
  let gold: GoldSkeleton | null = null
  let hasMainFinite = true
  if (cand) { gold = cand.expected.skeleton; hasMainFinite = cand.expected.hasMainFinitePredicate; goldKind = gold ? 'clause' : 'nonclausal' }
  else if (corp) { gold = corpusGoldSkeleton(corp); goldKind = 'clause' }

  const shown = sk.state === 'skeleton'
  let slotResults: Row['slotResults'] = null
  const wrongRoleSlots: string[] = []
  let correctDisplay: boolean | null = null
  if (goldKind === 'clause' && gold) {
    if (shown) {
      slotResults = compareSkeleton(gold, sk)
      for (const [slot, ok] of Object.entries(slotResults)) {
        if (ok || slot === 'pattern') continue
        const displayed = sk[slot]
        const isFabricated = fabricated.some((f) => f.where === `skeleton.${slot}`)
        if (displayed != null && !isFabricated) wrongRoleSlots.push(slot)
      }
      correctDisplay = Object.values(slotResults).every(Boolean)
    } else correctDisplay = false
  } else if (goldKind === 'nonclausal') {
    correctDisplay = sk.state === 'no-main-predicate'
    if (shown) for (const slot of ['subject', 'verb', 'indirectObject', 'object', 'complement']) {
      if (sk[slot] != null && !fabricated.some((f) => f.where === `skeleton.${slot}`)) wrongRoleSlots.push(slot)
    }
  }
  const nonclausalAsComplete = cand ? (!hasMainFinite || goldKind === 'nonclausal') ? shown && sk.verb != null : null : null

  // False rejection: syntax withheld although the parser-derived core was correct for the gold.
  let falseRejection: boolean | null = null
  if (goldKind === 'clause' && gold) {
    const withheld = sk.state === 'validation-failed' || sk.state === 'no-main-predicate'
    if (withheld) {
      const cs = rec.stanza?.internals?.coreSet
      const p0 = cs?.predicateCores?.[0]
      const pre = p0 ? { subject: cs.subjectPresentationText ?? cs.subject?.text ?? null, verb: p0.verb?.text ?? null, indirectObject: p0.indirectObjectPresentationText ?? p0.indirectObject?.text ?? null, object: p0.objectPresentationText ?? p0.object?.text ?? null, complement: p0.complementPresentationText ?? p0.complement?.text ?? null, pattern: p0.pattern } : null
      falseRejection = pre ? Object.values(compareSkeleton(gold, pre)).every(Boolean) : false
    } else falseRejection = false
  }

  const stanzaCalls = rec.stanza?.calls ?? []
  return {
    id: rec.id, set: rec.set, split: rec.split, category: cand?.category ?? 'corpus96',
    state: sk.state, error: rec.error ?? null, fabricated, goldKind, slotResults, wrongRoleSlots, correctDisplay,
    undetermined: sk.state !== 'skeleton' && sk.state !== 'analysis-error',
    nonclausalAsComplete, falseRejection,
    rejectedElements: (rec.pipeline?.syntaxAuthority?.rejectedElements?.length ?? 0) + (rec.display?.tree?.rejected?.length ?? 0),
    llmCount: rec.llm?.count ?? 0, llmLabels: (rec.llm?.calls ?? []).map((c: any) => c.label),
    totalMs: rec.totalMs, analysisMs: rec.analysisMs, readingSupportMs: rec.readingSupportMs,
    stanzaMs: stanzaCalls.length ? stanzaCalls.reduce((a: number, c: any) => a + c.ms, 0) : null,
    triage: triage(rec, goldKind, correctDisplay),
    vocabularyShown: Boolean(rec.display?.vocabularyShown),
    expressionsStatus: rec.display?.expressionsStatus ?? 'not-started',
    translationPresent: Boolean(rec.display?.referenceTranslation),
    treeShown: Boolean(rec.display?.tree?.shown),
    displayed: { state: sk.state, S: sk.subject ?? null, V: sk.verb ?? null, IO: sk.indirectObject ?? null, O: sk.object ?? null, C: sk.complement ?? null, pattern: sk.pattern ?? null, syntax: rec.pipeline?.syntaxAuthority?.status ?? rec.pipeline?.syntaxAuthority?.source ?? null, coreRepair: rec.pipeline?.coreRepair ?? null },
  }
}

const rows = all.map(scoreRecord)
const rate = (xs: Row[], f: (r: Row) => boolean | null) => { const d = xs.filter((r) => f(r) !== null); return { n: d.length, hits: d.filter((r) => f(r) === true).length, rate: d.length ? +(d.filter((r) => f(r) === true).length / d.length).toFixed(4) : null } }
const pct = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]!) }
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

function summarize(xs: Row[]) {
  const clauseGold = xs.filter((r) => r.goldKind === 'clause')
  const slotRate = (slot: string) => rate(clauseGold.filter((r) => r.slotResults), (r) => r.slotResults![slot]!)
  const labels: Record<string, number> = {}
  for (const r of xs) for (const l of r.llmLabels) labels[l.replace(/\.(initial|repair\.\d+)$/, '')] = (labels[l.replace(/\.(initial|repair\.\d+)$/, '')] ?? 0) + 1
  const problemCounts: Record<string, number> = {}
  for (const r of xs) for (const f of r.fabricated) for (const p of f.problems) {
    const key = p.startsWith('placeholder-leak') ? 'placeholder-leak' : p
    problemCounts[key] = (problemCounts[key] ?? 0) + 1
  }
  const support = (pred: (r: Row) => boolean) => rate(xs, (r) => pred(r))
  return {
    cases: xs.length,
    states: xs.reduce((a: Record<string, number>, r) => { a[r.state] = (a[r.state] ?? 0) + 1; return a }, {}),
    fabricatedElementsByProblem: problemCounts,
    readingSupport: {
      vocabularyShown: support((r) => r.vocabularyShown),
      expressionsSucceeded: support((r) => r.expressionsStatus === 'success'),
      expressionsNotStarted: support((r) => r.expressionsStatus === 'not-started'),
      referenceTranslationPresent: support((r) => r.translationPresent),
      structureTreeShown: support((r) => r.treeShown),
    },
    fabricatedElements: sum(xs.map((r) => r.fabricated.length)),
    casesWithFabricatedElements: xs.filter((r) => r.fabricated.length).length,
    wrongRoleElements: sum(xs.map((r) => r.wrongRoleSlots.length)),
    rejectedByInvariants: sum(xs.map((r) => r.rejectedElements)),
    correctDisplay: rate(xs, (r) => r.correctDisplay),
    undetermined: rate(xs, (r) => r.undetermined),
    falseRejection: rate(xs, (r) => r.falseRejection),
    nonclausalAsComplete: rate(xs, (r) => r.nonclausalAsComplete),
    completeSentenceSkeleton: {
      itemAllSlotsCorrect: rate(clauseGold, (r) => r.correctDisplay),
      subject: slotRate('subject'), verb: slotRate('verb'), object: slotRate('object'), complement: slotRate('complement'), indirectObject: slotRate('indirectObject'), pattern: slotRate('pattern'),
    },
    llm: { callsTotal: sum(xs.map((r) => r.llmCount)), callsPerCaseMean: +(sum(xs.map((r) => r.llmCount)) / Math.max(1, xs.length)).toFixed(2), byLabel: labels },
    timingMs: {
      total: { p50: pct(xs.map((r) => r.totalMs), 0.5), p95: pct(xs.map((r) => r.totalMs), 0.95), max: pct(xs.map((r) => r.totalMs), 1) },
      analysis: { p50: pct(xs.map((r) => r.analysisMs ?? 0), 0.5), p95: pct(xs.map((r) => r.analysisMs ?? 0), 0.95) },
      readingSupport: { p50: pct(xs.map((r) => r.readingSupportMs ?? 0), 0.5), p95: pct(xs.map((r) => r.readingSupportMs ?? 0), 0.95) },
      stanzaHttp: { p50: pct(xs.filter((r) => r.stanzaMs != null).map((r) => r.stanzaMs!), 0.5), p95: pct(xs.filter((r) => r.stanzaMs != null).map((r) => r.stanzaMs!), 0.95) },
    },
  }
}

// ---- existing Tree metrics (corpus only, comparable offsets only)
const treeEval = { comparable: 0, excludedNormalizedText: 0, treeNotShown: 0, flags: {} as Record<string, number> }
for (const rec of all.filter((r: any) => r.set === 'corpus96')) {
  if (rec.input?.analysisText !== rec.text) { treeEval.excludedNormalizedText++; continue }
  if (!rec.display?.tree?.shown) { treeEval.treeNotShown++; continue }
  treeEval.comparable++
  const m = evaluateTree(corpusById.get(rec.id) as any, rec.display.tree.nodes)
  for (const [k, v] of Object.entries(m)) if (v) treeEval.flags[k] = (treeEval.flags[k] ?? 0) + 1
}

// ---- repeated known-failure runs
const knownIds = [...new Set(known.map((r: any) => r.id))]
const repeats = knownIds.map((id) => {
  const recs = [all.find((r: any) => r.id === id), ...known.filter((r: any) => r.id === id)].filter(Boolean)
  const scored = recs.map(scoreRecord)
  return {
    id, runs: recs.length,
    displayedVerbs: [...new Set(scored.map((s) => `${s.displayed.state}:${s.displayed.V ?? '-'}`))],
    runsWithFabricatedElements: scored.filter((s) => s.fabricated.length).length,
    runsShowingSkeleton: scored.filter((s) => s.state === 'skeleton').length,
    llmCalls: scored.map((s) => s.llmCount),
  }
})

// ---- resources
let resources: unknown = null
const csvPath = path.join(runDir, 'resources.csv')
if (existsSync(csvPath)) {
  const lines = readFileSync(csvPath, 'utf8').trim().split('\n').slice(1)
  const docker: Record<string, { cpu: number[]; memMiB: number[] }> = {}
  const gpu: { mem: number[]; util: number[] } = { mem: [], util: [] }
  const toMiB = (s: string) => { const m = s.match(/([\d.]+)\s*([KMG]i?B)/); if (!m) return NaN; const v = +m[1]!; return m[2]!.startsWith('G') ? v * 1024 : m[2]!.startsWith('K') ? v / 1024 : v }
  for (const line of lines) {
    const cells = line.match(/("[^"]*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''))
    const [, src, name, cpu, mem, gmem, gutil] = cells
    if (src === 'docker') { (docker[name!] ??= { cpu: [], memMiB: [] }).cpu.push(+cpu!); docker[name!]!.memMiB.push(toMiB(mem!.split('/')[0]!)) }
    else if (src === 'gpu') { gpu.mem.push(+gmem!); gpu.util.push(+gutil!) }
  }
  const stats = (xs: number[]) => xs.length ? { mean: +(sum(xs) / xs.length).toFixed(1), max: Math.max(...xs), samples: xs.length } : null
  resources = {
    note: 'docker stats CPU% is relative to one core; GPU figures are whole-GPU totals shared by Ollama, PaddleOCR and the host desktop',
    containers: Object.fromEntries(Object.entries(docker).map(([k, v]) => [k.replace('paper-grammar-tutor-', ''), { cpuPercent: stats(v.cpu), memMiB: stats(v.memMiB) }])),
    gpu: { memUsedMiB: stats(gpu.mem), utilPercent: stats(gpu.util) },
  }
}

const bySet = (s: string) => rows.filter((r) => r.set === s)
const out = {
  runDir, scoredAt: new Date().toISOString(),
  provenance: {
    candidates: 'cases.ts: provisional-ai-single annotation, humanVerified=false, constructed sentences (except one user-reported title)',
    corpus96: 'existing repo gold (dataset.ts / blindHoldoutV2.ts); provenance/independence not re-audited; clausal-only schema',
    triage: 'heuristic labels only; no gold dependency trees exist, so converter-only accuracy is NOT measured',
  },
  overall: summarize(rows),
  corpus96: summarize(bySet('corpus96')),
  candidates: summarize(bySet('candidates')),
  candidatesByCategory: Object.fromEntries([...new Set(bySet('candidates').map((r) => r.category))].map((c) => [c, summarize(bySet('candidates').filter((r) => r.category === c))])),
  existingTreeMetricsCorpus96: treeEval,
  knownFailureRepeats: repeats,
  resources,
  rows,
}
writeFileSync(outFile, JSON.stringify(out, null, 2))
console.log(JSON.stringify({ overall: out.overall, corpus96: { correctDisplay: out.corpus96.correctDisplay, skeleton: out.corpus96.completeSentenceSkeleton }, candidates: { correctDisplay: out.candidates.correctDisplay, nonclausalAsComplete: out.candidates.nonclausalAsComplete }, tree: treeEval, repeats }, null, 1))
