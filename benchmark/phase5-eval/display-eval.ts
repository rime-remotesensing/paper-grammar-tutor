/**
 * Phase 5 — what the user would see under one condition (parser x conversion code).
 *
 * Feeds a recorded raw parse into the product code of `--src` (projection -> syntax track / CSR ->
 * Basic Skeleton view -> Structure Tree -> math restoration -> vocabulary candidates + grammar ->
 * Reading Guide targets) through a fetch stub, and records the display together with mechanical
 * checks (content tokens not visible in the Tree, tokens shown by two unrelated nodes, grounding,
 * skeleton-Tree mismatches). No LLM is called.
 *
 * The parse of an analysis text is looked up in `--raw` (one or more jsonl records of ONE parser,
 * comma-separated); a text missing from them (e.g. a projection changed by the code under test) is
 * parsed by `--live <url>` (a comparison service of the same parser) and appended to `--live-out`.
 * Every lookup is keyed by the exact analysis text and belongs to this one parser: records of
 * different parsers are never mixed.
 *
 * node --no-warnings benchmark/phase5-eval/display-eval.ts --src <product src> --parser A|Bt
 *   --raw <a.jsonl[,b.jsonl]> --cases <cases.json> --out <out.json> [--live http://127.0.0.1:8021 --live-out <x.jsonl>]
 *
 * --cases: JSON [{ id, set, text }] or { cases: [{ id, category, text, ... }] } (texts are trimmed by the product's
 *   trimSentenceForAnalysis).
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d }
const src = arg('src')!
const parser = arg('parser')!
// the parser model the app under test expects (its STANZA_SYNTAX_MODEL, read from VITE_PGT_STANZA_MODEL)
// and the model that produced the records; both default to the model of --parser
const MODEL_OF: Record<string, string> = { A: 'default', Bt: 'accurate-dep' }
const expectModel = arg('expect-model', MODEL_OF[parser])!
const recordModel = arg('record-model', MODEL_OF[parser])!
process.env.VITE_PGT_STANZA_MODEL = expectModel
const m: any = {}
for (const rel of [
  'features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/llmInputProjection.ts', 'features/grammar/domain/syntaxTrack.ts',
  'features/grammar/domain/analyzeSyntaxAuthority.ts', 'features/grammar/domain/syntax/syntaxView.ts', 'features/grammar/domain/syntaxDisplay.ts',
  'features/grammar/domain/mathRunPresentation.ts', 'features/grammar/domain/vocabularyCandidates.ts', 'features/grammar/domain/vocabularyGrammar.ts',
  'features/grammar/domain/treeReadingTargets.ts', 'features/grammar/domain/structureNodePresentation.ts', 'features/grammar/domain/syntaxGrounding.ts',
]) Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href))

const raw = new Map<string, any>()
for (const file of arg('raw')!.split(',')) {
  if (!existsSync(file)) continue
  for (const l of readFileSync(file, 'utf8').trim().split('\n')) {
    if (!l) continue
    const r = JSON.parse(l)
    if (r.kind === 'case' || r.response) raw.set(r.analysis, r.response)
  }
}
const live = arg('live')
const liveOut = arg('live-out')
let liveParsed = 0

let served: { text: string; body: unknown } | null = null
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.includes('/analyze')) return realFetch(input, init)
  const text = JSON.parse(String(init?.body ?? '{}')).text
  if (!served || text !== served.text) throw new Error(`unexpected parser request: ${JSON.stringify(text)}`)
  return new Response(JSON.stringify(served.body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}) as typeof fetch

async function parseOf(text: string): Promise<any> {
  if (raw.has(text)) return raw.get(text)
  if (!live) throw new Error(`no ${parser} parse recorded for ${JSON.stringify(text)} and no --live service`)
  const r = await realFetch(`${live}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
  if (!r.ok) throw new Error(`live parse failed ${r.status}`)
  const body = await r.json()
  raw.set(text, body)
  liveParsed++
  if (liveOut) appendFileSync(liveOut, JSON.stringify({ kind: 'case', parser, analysis: text, response: body }) + '\n')
  return body
}

const MISMATCH_NOTICE = '基本の骨格と文の構造で一致しない要素があります。解析結果の一部が不確実です。'

interface FlatNode { depth: number; path: string; role: string; text: string; start: number; end: number; shown: [number, number] | null; badges: [number, number][]; clauseType?: string; marker?: string; connector?: string; roleLabel?: string; sharedBy?: string[]; sharedScope?: string; children: number }

/** The range of the analysis text a node shows as its own row. A clause-level node that is rendered
 * as a header (clauseType + children: marker and type label only) shows its marker only. */
function shownRange(node: any): [number, number] | null {
  if (node.clauseType && node.children.length > 0) return node.marker ? [node.marker.start, node.marker.end] : null
  const p = m.deriveStructureNodePresentation(node)
  if (!p.text || !p.text.trim()) return null
  return [p.start, p.end]
}

function flatten(nodes: any[], depth = 0, parentPath = '', out: FlatNode[] = []): FlatNode[] {
  nodes.forEach((n, i) => {
    const pth = parentPath ? `${parentPath}.${i}` : String(i)
    out.push({ depth, path: pth, role: n.role, text: n.text, start: n.start, end: n.end, shown: shownRange(n), badges: [n.connector, n.marker, n.correlativeLead].filter(Boolean).map((b: any) => [b.start, b.end] as [number, number]), clauseType: n.clauseType, marker: n.marker?.text, connector: n.connector?.text, roleLabel: n.roleLabel, sharedBy: n.sharedBy?.map((x: any) => x.text), sharedScope: n.sharedScope, children: n.children.length })
    flatten(n.children, depth + 1, pth, out)
  })
  return out
}

const isAncestor = (a: string, b: string) => b.startsWith(`${a}.`)

/** Content tokens of the analysis text (not punctuation) that no Tree node shows, and tokens shown by
 * two nodes that are not ancestor / descendant of each other. */
function treeChecks(flat: FlatNode[], tokens: any[]) {
  const content = tokens.filter((t) => t.upos !== 'PUNCT' && !/^[\p{P}]+$/u.test(t.text))
  const missing: string[] = []
  const duplicated: string[] = []
  for (const t of content) {
    const showing = flat.filter((n) => n.shown && n.shown[0] <= t.start && t.end <= n.shown[1])
    if (showing.length === 0 && !flat.some((n) => n.badges.some(([s, e]) => s <= t.start && t.end <= e))) missing.push(t.text)
    for (let i = 0; i < showing.length; i++) for (let j = i + 1; j < showing.length; j++) {
      const a = showing[i]!, b = showing[j]!
      if (!isAncestor(a.path, b.path) && !isAncestor(b.path, a.path)) { duplicated.push(t.text); i = showing.length; break }
    }
  }
  // identical sibling rows
  const siblingDup = flat.filter((n, i) => flat.some((o, j) => j < i && o.depth === n.depth && o.path.split('.').slice(0, -1).join('.') === n.path.split('.').slice(0, -1).join('.') && o.shown && n.shown && o.shown[0] === n.shown[0] && o.shown[1] === n.shown[1])).length
  // siblings in source order
  const order = flat.filter((n, i) => {
    const parent = n.path.split('.').slice(0, -1).join('.')
    const prev = flat.slice(0, i).reverse().find((o) => o.depth === n.depth && o.path.split('.').slice(0, -1).join('.') === parent)
    return prev && prev.start > n.start
  }).length
  return { contentTokens: content.length, missing, duplicated, siblingDup, outOfOrder: order }
}

// a case file is an array of cases, or an object with `cases` (whose `category` stands for `set`)
const loadedCases = JSON.parse(readFileSync(arg('cases')!, 'utf8'))
const cases = (Array.isArray(loadedCases) ? loadedCases : loadedCases.cases).map((c: any) => ({ ...c, set: c.set ?? c.category })) as Array<{ id: string; set: string; text: string }>
const rows: any[] = []
const started = performance.now()
for (const c of cases) {
  const trimmed: string = m.trimSentenceForAnalysis(c.text)
  const projection = m.projectSentenceForGrammarAnalysis(trimmed)
  const llm = m.projectSentenceForLearningSupport(trimmed)
  // the stub stands in for the service of THIS parser: it serves the recorded response with its model
  // identity (a Phase 4 record has none: it gets the model that produced it, --record-model), so the
  // client's model check runs exactly as against the service
  const recorded = await parseOf(projection.text)
  served = { text: projection.text, body: recorded.parser ? recorded : { ...recorded, parser: { stanzaVersion: '1.14.0', model: recordModel } } }
  m.resetSyntaxTrackCache()
  m.resetSyntaxAuthorityCache()
  const t0 = performance.now()
  const track = await m.analyzeSyntaxTrack({ sentence: projection.text, projection })
  const shown = m.buildDisplayedStructureTree(projection.text, track.syntaxAuthority, track.stanzaTokens, projection, track.syntax, track.coreSet)
  const view = m.buildSyntaxView({ syntaxAuthority: track.syntaxAuthority, syntax: track.syntax, core: track.core, coreSet: track.coreSet, coreUncertain: false,
    projection, sourceText: trimmed, treeNotices: shown.skeletonMismatches.length > 0 ? [MISMATCH_NOTICE] : [] })
  const treeNodes = view.state === 'structure' && shown.nodes.length > 0 ? shown.nodes : []
  const tree = treeNodes.length > 0 ? m.restoreMathRunsInStructureTree(treeNodes, projection, trimmed) : []
  const productMs = performance.now() - t0
  const tokens = track.stanzaTokens ?? []
  const flat = flatten(treeNodes)
  const checks = treeNodes.length > 0 ? treeChecks(flat, tokens) : null
  const grounding = treeNodes.length > 0 ? m.validateTreeGrounding({ text: projection.text, tokens, projection }, treeNodes).length : 0
  const sTok = tokens.length ? m.sourceTokensOf(tokens, projection) : []
  const vocab = m.vocabularyCandidates(track, projection, llm).map((w: string) => {
    const at = trimmed.indexOf(w)
    if (at < 0) return { w, category: null }
    const g = m.classifyVocabularyItem({ start: at, end: at + w.length }, sTok, tokens, track.syntax ?? undefined)
    return { w, category: g.category, label: g.label, usage: g.usage, role: g.role, clauseRole: g.clauseRole ?? null, uncertain: g.uncertain }
  })
  const targets = tree.length > 0 ? m.deriveTreeReadingTargets(tree, projection.text, projection, trimmed).map((t: any) => ({ id: t.targetId, role: t.role, text: t.displayText, parent: t.parentDisplayText })) : []
  rows.push({
    id: c.id, set: c.set, analysis: projection.text, status: track.syntaxAuthority.status, reason: track.syntaxAuthority.unavailableReason,
    state: view.state, kind: view.kind, kindLabel: view.kindLabel, unitCount: view.unitCount, notices: view.notices, clause: view.clause, phrase: view.phrase,
    tree: flatten(tree).map((n) => ({ ...n })), checks, treeRejected: (shown.rejected ?? []).length, grounding, skeletonMismatches: shown.skeletonMismatches.length,
    vocab, targets, productMs: +productMs.toFixed(2),
  })
}
writeFileSync(arg('out')!, JSON.stringify({ src: path.basename(path.resolve(src, '..')), parser, expectModel, recordModel, cases: rows.length, liveParsed, ms: Math.round(performance.now() - started), rows }, null, 1))
const sum = (f: (r: any) => number) => rows.reduce((a, r) => a + f(r), 0)
console.log(JSON.stringify({
  parser, expectModel, recordModel, cases: rows.length, liveParsed,
  states: rows.reduce((a: any, r) => ((a[r.state] = (a[r.state] ?? 0) + 1), a), {}),
  treeWithheld: rows.filter((r) => r.treeRejected > 0 || (r.state === 'structure' && r.tree.length === 0)).length,
  missingTokens: sum((r) => r.checks?.missing.length ?? 0), casesWithMissing: rows.filter((r) => (r.checks?.missing.length ?? 0) > 0).length,
  duplicatedTokens: sum((r) => r.checks?.duplicated.length ?? 0), siblingDup: sum((r) => r.checks?.siblingDup ?? 0), outOfOrder: sum((r) => r.checks?.outOfOrder ?? 0),
  skeletonMismatches: sum((r) => r.skeletonMismatches), grounding: sum((r) => r.grounding),
}))
