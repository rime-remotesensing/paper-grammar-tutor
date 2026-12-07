/**
 * Phase 4 — feeds each condition's RAW parser output into the UNCHANGED Phase 3 product code
 * (projection -> syntax track / CSR -> Basic Skeleton view -> Structure Tree -> source restoration ->
 * vocabulary candidates + part of speech) and records what the user would see. The Stanza service is
 * replaced by a fetch stub returning the recorded response of the condition for the exact analysis
 * text (tokens only: the product never sees the constituency tree).
 *
 * node --no-warnings benchmark/parser-eval/csr-compare.ts --src <product src> --dir <baseline dir>
 *   --conds A,B,Bt --out <csr.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PHASE4_KNOWN, PHASE4_NEW } from './cases-phase4.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const src = arg('src')!, dir = arg('dir')!
const conds = arg('conds')!.split(',')
const m: any = {}
for (const rel of ['features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/llmInputProjection.ts', 'features/grammar/domain/syntaxTrack.ts', 'features/grammar/domain/analyzeSyntaxAuthority.ts',
  'features/grammar/domain/syntax/syntaxView.ts', 'features/grammar/domain/syntaxDisplay.ts', 'features/grammar/domain/mathRunPresentation.ts',
  'features/grammar/domain/vocabularyCandidates.ts', 'features/grammar/domain/vocabularyGrammar.ts']) Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href))

const inputs = JSON.parse(readFileSync(path.join(dir, 'inputs.json'), 'utf8'))
const raw: Record<string, Map<string, any>> = {}
for (const c of conds) {
  raw[c] = new Map()
  for (const l of readFileSync(path.join(dir, 'raw', `${c}-cpu.jsonl`), 'utf8').trim().split('\n')) { const r = JSON.parse(l); if (r.kind === 'case') raw[c]!.set(r.analysis, r.response) }
}
let served: { text: string; tokens: unknown[] } | null = null
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.includes('/analyze')) return realFetch(input, init)
  const text = JSON.parse(String(init?.body ?? '{}')).text
  if (!served || text !== served.text) throw new Error(`unexpected parser request: ${JSON.stringify(text)}`)
  return new Response(JSON.stringify({ tokens: served.tokens }), { status: 200, headers: { 'Content-Type': 'application/json' } })
}) as typeof fetch

const MISMATCH_NOTICE = '基本の骨格と文の構造で一致しない要素があります。解析結果の一部が不確実です。'
const flatTree = (nodes: any[], depth = 0, out: any[] = []) => { for (const n of nodes) { out.push([depth, n.role, n.text, n.start, n.end, n.presentationSpan ? [n.presentationSpan.start, n.presentationSpan.end] : null]); flatTree(n.children ?? [], depth + 1, out) } return out }
const goldById = new Map([...PHASE4_NEW, ...PHASE4_KNOWN].map((g) => [g.id, g]))

const out: any = { src: 'phase4/src (= main after Phase 3)', conds, rows: {} as Record<string, any[]> }
for (const cond of conds) {
  const rows: any[] = []
  for (const c of inputs.cases) {
    const trimmed: string = c.trimmed
    const projection = m.projectSentenceForGrammarAnalysis(trimmed)
    const llm = m.projectSentenceForLearningSupport(trimmed)
    served = { text: projection.text, tokens: raw[cond]!.get(projection.text).tokens }
    m.resetSyntaxTrackCache()
    m.resetSyntaxAuthorityCache() // both caches are keyed by text: without this the first condition's parse is reused
    const track = await m.analyzeSyntaxTrack({ sentence: projection.text, projection })
    const shown = m.buildDisplayedStructureTree(projection.text, track.syntaxAuthority, track.stanzaTokens, projection, track.syntax, track.coreSet)
    const view = m.buildSyntaxView({ syntaxAuthority: track.syntaxAuthority, syntax: track.syntax, core: track.core, coreSet: track.coreSet, coreUncertain: false,
      projection, sourceText: trimmed, treeNotices: shown.skeletonMismatches.length > 0 ? [MISMATCH_NOTICE] : [] })
    const tree = view.state === 'structure' && shown.nodes.length > 0 ? m.restoreMathRunsInStructureTree(shown.nodes, projection, trimmed) : []
    const tokens = track.stanzaTokens ?? []
    const sTok = tokens.length ? m.sourceTokensOf(tokens, projection) : []
    const vocab = m.vocabularyCandidates(track, projection, llm).map((w: string) => {
      const at = trimmed.indexOf(w)
      if (at < 0) return [w, null]
      const g = m.classifyVocabularyItem({ start: at, end: at + w.length }, sTok, tokens)
      return [w, g.category, g.label, g.usage, g.role, g.uncertain]
    })
    rows.push({
      id: c.id, set: c.set, status: track.syntaxAuthority.status, state: view.state, kind: view.kind, kindLabel: view.kindLabel, unitCount: view.unitCount,
      clause: view.clause, phrase: view.phrase, notices: view.notices, csrUnits: track.syntax ? track.syntax.units.map((u: any) => ({ kind: u.kind, reliability: u.reliability, uncertainties: u.uncertainties.map((x: any) => x.kind) })) : null,
      tree: flatTree(tree), treeRejected: (shown.rejected ?? []).length, skeletonMismatches: shown.skeletonMismatches.length, vocab,
      ...(goldById.has(c.id) ? { goldSlots: goldById.get(c.id)!.slots ?? null } : {}),
    })
  }
  out.rows[cond] = rows
  console.log(cond, rows.length, 'states', JSON.stringify(rows.reduce((a: any, r) => ((a[r.state] = (a[r.state] ?? 0) + 1), a), {})))
}
writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
