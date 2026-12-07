/**
 * Phase 4 — scores the RAW parser output (before any CSR / product conversion).
 *
 *  - new held-out set + known issues (provisional AI gold, cases-phase4.ts): root, dependency checks
 *    (head + base relation; head only), constituency spans (labelled / unlabelled) and the same gold
 *    spans read off the DEPENDENCY tree (contiguous yield of the span's single head), leaf -> source
 *    offset mapping, sentence count (multi-sentence inputs, /ssplit of the same tokenizer model);
 *  - all inputs: does adding the constituency processor change the dependency output (A vs C, B vs D);
 *  - existing cases: what changes against A (tokenization, root, heads / relations, UPOS).
 *
 * node --no-warnings benchmark/parser-eval/score-raw.ts --dir <baseline dir> --out <score-raw.json>
 *   (reads <dir>/inputs.json and <dir>/raw/{A,B,C,D,Bt}-cpu.jsonl)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PHASE4_KNOWN, PHASE4_NEW, type Phase4Case } from './cases-phase4.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const dir = arg('dir')!
const inputs = JSON.parse(readFileSync(path.join(dir, 'inputs.json'), 'utf8'))
const analysisOf = new Map<string, string>(inputs.cases.map((c: any) => [c.id, c.analysis]))
const CONDS = ['A', 'B', 'C', 'D', 'Bt'].filter((c) => existsSync(path.join(dir, 'raw', `${c}-cpu.jsonl`)))
const recs: Record<string, Map<string, any>> = {}
for (const c of CONDS) {
  recs[c] = new Map()
  for (const l of readFileSync(path.join(dir, 'raw', `${c}-cpu.jsonl`), 'utf8').trim().split('\n')) { const r = JSON.parse(l); if (r.kind === 'case') recs[c]!.set(r.analysis, r) }
}

type Tok = { id: number; text: string; upos: string; head: number; deprel: string; start: number; end: number }
const base = (rel: string) => rel.split(':')[0]!
function findTok(toks: Tok[], word: string): Tok | undefined {
  const [w, nth] = word.split('#') as [string, string | undefined]
  return toks.filter((t) => t.text === w)[(nth ? Number(nth) : 1) - 1]
}
const alts = (s: string) => s.split('|')
const isPunct = (t: Tok) => t.upos === 'PUNCT'
function stripEdges(ids: number[], toks: Tok[]): string {
  const byId = new Map(toks.map((t) => [t.id, t]))
  let a = 0, b = ids.length - 1
  while (a <= b && isPunct(byId.get(ids[a]!)!)) a++
  while (b >= a && isPunct(byId.get(ids[b]!)!)) b--
  return a <= b ? `${ids[a]}-${ids[b]}` : ''
}
function goldRange(text: string, span: string, toks: Tok[]): number[] | null {
  const at = text.indexOf(span)
  if (at < 0) return null
  const ids = toks.filter((t) => t.start >= at && t.end <= at + span.length).map((t) => t.id)
  // the span must cover whole tokens exactly (a span cutting a token is a tokenization mismatch)
  const covered = toks.filter((t) => t.end > at && t.start < at + span.length)
  return ids.length && covered.length === ids.length ? ids : null
}
function constituents(tree: any, toks: Tok[]): { label: string; key: string }[] {
  const out: { label: string; key: string }[] = []
  const walk = (n: any): number[] => {
    if (n.w !== undefined) return [toks[n.w]!.id]
    const leaves = n.c.flatMap(walk)
    // a pre-terminal (POS node over one word) is not a phrase; ROOT is not a phrase either
    const preterminal = n.c.length === 1 && n.c[0].w !== undefined
    if (!preterminal && n.l !== 'ROOT') out.push({ label: String(n.l).split('-')[0]!, key: stripEdges(leaves, toks) })
    return leaves
  }
  walk(tree)
  return out
}
function depYield(ids: number[], toks: Tok[]): string | null {
  const inside = new Set(ids)
  const heads = toks.filter((t) => inside.has(t.id) && !inside.has(t.head) && !isPunct(t))
  if (heads.length !== 1) return null
  const kids = new Map<number, number[]>()
  for (const t of toks) kids.set(t.head, [...(kids.get(t.head) ?? []), t.id])
  const y: number[] = []
  const go = (id: number) => { y.push(id); for (const k of kids.get(id) ?? []) go(k) }
  go(heads[0]!.id)
  y.sort((a, b) => a - b)
  for (let i = 1; i < y.length; i++) if (y[i] !== y[i - 1]! + 1) return 'non-contiguous'
  return stripEdges(y, toks)
}

/** POST HOC (defined after the first raw-yield result; reported separately): the span a UD consumer
 * derives from the dependency tree by removing, at the span head only, the dependents UD attaches to
 * a content head although phrase-structure keeps them outside the phrase. One generic rule per
 * phrase type (never per sentence):
 *   NP / NML / ADJP / UCP / QP : drop case, cop, nsubj, csubj, expl, aux, mark
 *   VP                         : drop nsubj, csubj, expl, mark, cc
 *   S / VP (non-finite)        : drop nsubj, csubj, expl, cop
 *   PP / SBAR / S              : the plain yield */
const TRIM: Record<string, string[]> = {
  NP: ['case', 'cop', 'nsubj', 'csubj', 'expl', 'aux', 'mark'], NML: ['case', 'cop', 'nsubj', 'csubj', 'expl', 'aux', 'mark'],
  ADJP: ['case', 'cop', 'nsubj', 'csubj', 'expl', 'aux', 'mark'], UCP: ['case', 'cop', 'nsubj', 'csubj', 'expl', 'aux', 'mark'], QP: ['case', 'cop', 'nsubj', 'csubj', 'expl', 'aux', 'mark'],
  VP: ['nsubj', 'csubj', 'expl', 'mark', 'cc'], S: ['nsubj', 'csubj', 'expl', 'cop'], PP: [], SBAR: [],
}
function depDerived(ids: number[], toks: Tok[], labels: string): string[] {
  const inside = new Set(ids)
  const heads = toks.filter((t) => inside.has(t.id) && !inside.has(t.head) && !isPunct(t))
  if (heads.length !== 1) return []
  const kids = new Map<number, Tok[]>()
  for (const t of toks) kids.set(t.head, [...(kids.get(t.head) ?? []), t])
  const out: string[] = []
  for (const label of new Set(['', ...alts(labels)])) {
    const drop = new Set(label ? TRIM[label] ?? [] : [])
    const y: number[] = []
    const go = (id: number, top: boolean) => { y.push(id); for (const k of kids.get(id) ?? []) if (!(top && drop.has(base(k.deprel)))) go(k.id, false) }
    go(heads[0]!.id, true)
    y.sort((a, b) => a - b)
    let contiguous = true
    for (let i = 1; i < y.length; i++) if (y[i] !== y[i - 1]! + 1) contiguous = false
    if (contiguous) out.push(stripEdges(y, toks))
  }
  return out
}

const goldCases: Phase4Case[] = [...PHASE4_NEW, ...PHASE4_KNOWN]
const result: any = { conditions: CONDS, note: 'provisional AI gold (cases-phase4.ts); spans compared ignoring edge punctuation', perCondition: {}, perCase: [] as any[] }
for (const cond of CONDS) {
  const s = { cases: 0, root: 0, rootJudged: 0, deps: 0, depsHead: 0, depsJudged: 0, depMissingToken: 0, spans: 0, spanLabelled: 0, spanAny: 0, spanDep: 0, spanDepTrim: 0, spanUnmappable: 0,
    leavesMapped: 0, leavesTotal: 0, multi: 0, multiSentOk: 0, perCat: {} as Record<string, { deps: number; ok: number; spans: number; con: number; dep: number; depTrim: number }>,
    agreement: { both: 0, conOnly: 0, depOnly: 0, neither: 0 }, agreementTrim: { both: 0, conOnly: 0, depOnly: 0, neither: 0 } }
  for (const g of goldCases) {
    const text = analysisOf.get(g.id)!
    const r = recs[cond]!.get(text)
    const toks: Tok[] = r.response.tokens
    const row: any = { id: g.id, cond, cat: g.cat }
    s.cases++
    const pc = (s.perCat[g.cat] ??= { deps: 0, ok: 0, spans: 0, con: 0, dep: 0, depTrim: 0 })
    if (g.root) { s.rootJudged++; const root = toks.find((t) => t.head === 0); row.root = root?.text; if (root && alts(g.root).includes(root.text)) s.root++; else row.rootWrong = true }
    row.depFails = []
    for (const [d, h, rel] of g.deps ?? []) {
      s.depsJudged++; pc.deps++
      const dt = findTok(toks, d)
      if (!dt) { s.depMissingToken++; row.depFails.push(`${d}: token missing`); continue }
      const ht = toks.find((t) => t.id === dt.head)
      const headOk = !!ht && alts(h).some((x) => findTok(toks, x)?.id === ht.id)
      if (headOk) s.depsHead++
      if (headOk && alts(rel).includes(base(dt.deprel))) { s.deps++; pc.ok++ } else row.depFails.push(`${d} -> ${ht?.text ?? 'ROOT'} ${dt.deprel} (gold ${h} ${rel})`)
    }
    if (r.response.constituency) {
      s.leavesTotal++
      if (r.response.constituencyLeaves === toks.length && r.response.words === toks.length) s.leavesMapped++
    }
    const cons = r.response.constituency ? constituents(r.response.constituency, toks) : null
    row.spanFails = []
    for (const [labels, spanText] of g.spans ?? []) {
      s.spans++; pc.spans++
      const ranges = spanText.split(' || ').map((t) => goldRange(text, t, toks))
      if (ranges.every((x) => x === null)) { s.spanUnmappable++; row.spanFails.push(`unmappable: ${spanText}`); continue }
      const keys = ranges.filter((x): x is number[] => !!x).map((ids) => stripEdges(ids, toks))
      const conAny = !!cons && cons.some((c) => keys.includes(c.key))
      const conLab = !!cons && cons.some((c) => keys.includes(c.key) && alts(labels).includes(c.label))
      const depOk = ranges.some((ids) => ids && keys.includes(depYield(ids, toks) ?? '#'))
      const depTrimOk = ranges.some((ids) => ids && depDerived(ids, toks, labels).some((k) => keys.includes(k)))
      if (depTrimOk) { s.spanDepTrim++; pc.depTrim++ }
      if (cons) s.agreementTrim[conAny && depTrimOk ? 'both' : conAny ? 'conOnly' : depTrimOk ? 'depOnly' : 'neither']++
      if (conLab) { s.spanLabelled++; pc.con++ }
      if (conAny) s.spanAny++
      if (depOk) { s.spanDep++; pc.dep++ }
      if (cons) s.agreement[conAny && depOk ? 'both' : conAny ? 'conOnly' : depOk ? 'depOnly' : 'neither']++
      if (!conLab || !depOk || !depTrimOk) row.spanFails.push(`${labels} "${spanText}": con=${cons ? (conLab ? 'ok' : conAny ? 'label' : 'no') : '-'} dep=${depOk ? 'ok' : 'no'} depTrim=${depTrimOk ? 'ok' : 'no'}`)
    }
    if (g.sentences) { s.multi++; const n = r.ssplit?.sentences?.length; row.ssplit = n; if (n === g.sentences) s.multiSentOk++ }
    result.perCase.push(row)
  }
  const pct = (a: number, b: number) => (b ? +(100 * a / b).toFixed(1) : null)
  result.perCondition[cond] = {
    root: `${s.root}/${s.rootJudged}`, rootPct: pct(s.root, s.rootJudged),
    depsPct: pct(s.deps, s.depsJudged), depsHeadPct: pct(s.depsHead, s.depsJudged), deps: `${s.deps}/${s.depsJudged}`, depMissingToken: s.depMissingToken,
    spans: s.spans, spanUnmappable: s.spanUnmappable,
    constituencyLabelledPct: s.leavesTotal ? pct(s.spanLabelled, s.spans) : null, constituencyAnyLabelPct: s.leavesTotal ? pct(s.spanAny, s.spans) : null,
    depSubtreeSpanPct: pct(s.spanDep, s.spans), depTrimmedSpanPct_postHoc: pct(s.spanDepTrim, s.spans), agreement: s.leavesTotal ? s.agreement : null, agreementTrimmed: s.leavesTotal ? s.agreementTrim : null,
    leavesMapped: s.leavesTotal ? `${s.leavesMapped}/${s.leavesTotal}` : null,
    sentenceSplit: `${s.multiSentOk}/${s.multi}`,
    perCategory: Object.fromEntries(Object.entries(s.perCat).map(([k, v]) => [k, { deps: `${v.ok}/${v.deps}`, spansCon: `${v.con}/${v.spans}`, spansDep: `${v.dep}/${v.spans}`, spansDepTrimmed: `${v.depTrim}/${v.spans}` }])),
  }
}

// does adding constituency change the dependency output?
const sameDeps = (x: any, y: any) => JSON.stringify(x.response.tokens) === JSON.stringify(y.response.tokens)
result.constituencyChangesDependency = {}
for (const [a, b] of [['A', 'C'], ['B', 'D']]) {
  if (!recs[a] || !recs[b]) continue
  let same = 0, n = 0
  for (const [t, r] of recs[a]!) { n++; if (sameDeps(r, recs[b]!.get(t))) same++ }
  result.constituencyChangesDependency[`${a}vs${b}`] = `${same}/${n} identical`
}
// existing cases: raw changes against A
const existing = inputs.inputs.filter((e: any) => !e.sets.every((s: string) => s.startsWith('phase4')))
result.existingRawChangesVsA = {}
for (const cond of CONDS.filter((c) => c !== 'A')) {
  const ch = { inputs: existing.length, tokenizationChanged: 0, rootChanged: 0, anyHeadOrRelChanged: 0, wordsCompared: 0, headChanged: 0, relChanged: 0, uposChanged: 0, xposChanged: 0, featsChanged: 0 }
  for (const e of existing) {
    const a: Tok[] = recs.A!.get(e.analysis).response.tokens, b: Tok[] = recs[cond]!.get(e.analysis).response.tokens
    const sig = (ts: any[]) => ts.map((t) => `${t.start}:${t.end}`).join(',')
    if (sig(a) !== sig(b)) { ch.tokenizationChanged++; continue }
    if (a.find((t) => t.head === 0)?.id !== b.find((t) => t.head === 0)?.id) ch.rootChanged++
    let any = false
    a.forEach((t, i) => {
      const u = b[i] as any; ch.wordsCompared++
      if (t.head !== u.head) { ch.headChanged++; any = true }
      if (t.deprel !== u.deprel) { ch.relChanged++; any = true }
      if (t.upos !== u.upos) ch.uposChanged++
      if ((t as any).xpos !== u.xpos) ch.xposChanged++
      if ((t as any).feats !== u.feats) ch.featsChanged++
    })
    if (any) ch.anyHeadOrRelChanged++
  }
  result.existingRawChangesVsA[cond] = ch
}
writeFileSync(arg('out')!, JSON.stringify(result, null, 1))
console.log(JSON.stringify({ perCondition: Object.fromEntries(Object.entries<any>(result.perCondition).map(([k, v]) => [k, { root: v.root, deps: v.deps, depsPct: v.depsPct, depsHeadPct: v.depsHeadPct, missing: v.depMissingToken, con: v.constituencyLabelledPct, conAny: v.constituencyAnyLabelPct, dep: v.depSubtreeSpanPct, depTrim: v.depTrimmedSpanPct_postHoc, agree: v.agreement, agreeTrim: v.agreementTrimmed, leaves: v.leavesMapped, ssplit: v.sentenceSplit, unmappable: v.spanUnmappable }])), constituencyChangesDependency: result.constituencyChangesDependency, existingRawChangesVsA: result.existingRawChangesVsA }, null, 1))
