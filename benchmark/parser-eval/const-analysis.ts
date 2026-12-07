/**
 * Phase 4 — what the constituency tree (conditions C / D) could add, on ALL distinct inputs (no gold):
 *  1. agreement: every NP / PP / SBAR / S / VP constituent vs the dependency-derived span of its head
 *     (same generic trimming rule as score-raw.ts); disagreements are listed by type (neither side is
 *     assumed correct);
 *  2. mathematics: how the projected placeholder (MATH_EXPR / "the formula") is bracketed, and whether
 *     every leaf maps to a source offset;
 *  3. the product's displayed object / complement (csr.json, same parser family) vs constituents: is
 *     the displayed span exactly one constituent? if not, is there a constituent headed by the same
 *     word that the display could have used?
 *
 * node --no-warnings benchmark/parser-eval/const-analysis.ts --dir <baseline dir> --out <const.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const dir = arg('dir')!
type Tok = { id: number; text: string; upos: string; head: number; deprel: string; start: number; end: number }
const read = (c: string) => new Map<string, any>(readFileSync(path.join(dir, 'raw', `${c}-cpu.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.kind === 'case').map((r) => [r.analysis, r]))
const inputs = JSON.parse(readFileSync(path.join(dir, 'inputs.json'), 'utf8'))
const csr = JSON.parse(readFileSync(path.join(dir, 'csr.json'), 'utf8'))
const base = (r: string) => r.split(':')[0]!
const isP = (t: Tok) => t.upos === 'PUNCT'
const TRIM: Record<string, string[]> = { NP: ['case', 'cop', 'nsubj', 'csubj', 'expl', 'aux', 'mark'], VP: ['nsubj', 'csubj', 'expl', 'mark', 'cc'], S: ['nsubj', 'csubj', 'expl', 'cop', 'mark'], PP: [], SBAR: [] }

function phrases(tree: any, toks: Tok[]) {
  // parent = label of the directly dominating phrase (to keep only MAXIMAL projections below)
  const out: { label: string; ids: number[]; parent: string }[] = []
  const walk = (n: any, parent: string): number[] => {
    if (n.w !== undefined) return [toks[n.w]!.id]
    const label = String(n.l).split('-')[0]!
    const ids = n.c.flatMap((c: any) => walk(c, label))
    if (!(n.c.length === 1 && n.c[0].w !== undefined) && n.l !== 'ROOT') out.push({ label, ids, parent })
    return ids
  }
  walk(tree, 'ROOT')
  return out
}
const strip = (ids: number[], byId: Map<number, Tok>) => { let a = 0, b = ids.length - 1; while (a <= b && isP(byId.get(ids[a]!)!)) a++; while (b >= a && isP(byId.get(ids[b]!)!)) b--; return ids.slice(a, b + 1) }
function depSpans(ids: number[], toks: Tok[], label: string): { head: Tok | null; spans: string[] } {
  const inside = new Set(ids)
  const heads = toks.filter((t) => inside.has(t.id) && !inside.has(t.head) && !isP(t))
  if (heads.length !== 1) return { head: null, spans: [] }
  const kids = new Map<number, Tok[]>(); for (const t of toks) kids.set(t.head, [...(kids.get(t.head) ?? []), t])
  const byId = new Map(toks.map((t) => [t.id, t]))
  const spans: string[] = []
  for (const drop of [new Set<string>(), new Set(TRIM[label] ?? [])]) {
    const y: number[] = []
    const go = (id: number, top: boolean) => { y.push(id); for (const k of kids.get(id) ?? []) if (!(top && drop.has(base(k.deprel)))) go(k.id, false) }
    go(heads[0]!.id, true); y.sort((a, b) => a - b)
    spans.push(strip(y, byId).join(','))
  }
  return { head: heads[0]!, spans }
}
const res: any = {}
for (const cond of ['C', 'D']) {
  const recs = read(cond)
  const agg: Record<string, { n: number; agree: number; multiHead: number; examples: string[] }> = {}
  const math = { inputs: 0, placeholderLeaves: 0, inNP: 0, leafPos: {} as Record<string, number>, leavesMapped: 0 }
  for (const e of inputs.inputs) {
    const r = recs.get(e.analysis)!; const toks: Tok[] = r.response.tokens; const byId = new Map(toks.map((t) => [t.id, t]))
    if (r.response.constituencyLeaves === toks.length) math.leavesMapped++
    for (const p of phrases(r.response.constituency, toks)) {
      if (!['NP', 'PP', 'SBAR', 'S', 'VP'].includes(p.label)) continue
      // maximal projections only: an NP inside an NP, a VP inside a VP or the S of an SBAR is an
      // inner layer of phrase structure that a dependency subtree never has
      if ((p.label === 'NP' && p.parent === 'NP') || (p.label === 'VP' && p.parent === 'VP') || (p.label === 'S' && p.parent === 'SBAR')) continue
      const a = (agg[p.label] ??= { n: 0, agree: 0, multiHead: 0, examples: [] }); a.n++
      const ids = strip(p.ids, byId)
      const d = depSpans(ids, toks, p.label)
      if (!d.head) { a.multiHead++; if (a.examples.length < 6) a.examples.push(`[${p.label} ${ids.map((i) => byId.get(i)!.text).join(' ')}] has ${'>1'} dependency heads :: ${e.analysis.slice(0, 80)}`); continue }
      if (d.spans.includes(ids.join(','))) a.agree++
      else if (a.examples.length < 6) a.examples.push(`[${p.label} ${ids.map((i) => byId.get(i)!.text).join(' ')}] vs dep yield of "${d.head.text}" :: ${e.analysis.slice(0, 80)}`)
    }
    if (/MATH_EXPR|the formula/.test(e.analysis)) {
      math.inputs++
      const walk = (n: any, parents: string[]) => {
        if (n.w !== undefined) { const t = toks[n.w]!; if (t.text === 'MATH_EXPR') { math.placeholderLeaves++; math.leafPos[parents.at(-1)!] = (math.leafPos[parents.at(-1)!] ?? 0) + 1; if (parents.at(-2) === 'NP') math.inNP++ } return }
        for (const c of n.c) walk(c, [...parents, n.l])
      }
      walk(r.response.constituency, [])
    }
  }
  // product object / complement spans (csr rows of the same dependency parser: C -> A, D -> B)
  const prodCond = cond === 'C' ? 'A' : 'B'
  const ocs = { judged: 0, isConstituent: 0, notConstituent: [] as string[] }
  for (const row of csr.rows[prodCond] as any[]) {
    const text = inputs.cases.find((c: any) => c.id === row.id)!.analysis
    const r = recs.get(text)!; const toks: Tok[] = r.response.tokens
    // constituents as source substrings (first..last non-punctuation token), compared by characters
    const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s,.;:]+|[\s,.;:]+$/g, '')
    const span = (ids: number[]) => { const ts = ids.map((i) => toks.find((t) => t.id === i)!).filter((t) => !isP(t)); return ts.length ? norm(text.slice(ts[0]!.start, ts.at(-1)!.end)) : '' }
    const cons = new Set(phrases(r.response.constituency, toks).map((p) => span(p.ids)))
    for (const k of ['object', 'complement'] as const) {
      const shown: string | null = row.clause?.[k] ?? null
      if (!shown || /\[式|[=∈←−]/.test(shown)) continue // restored mathematics: the display text is not the analysis text
      ocs.judged++
      if (cons.has(norm(shown))) ocs.isConstituent++
      else ocs.notConstituent.push(`${row.id} ${k}: "${shown}"`)
    }
  }
  res[cond] = {
    agreement: Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, { constituents: v.n, depSpanAgrees: v.agree, pct: +(100 * v.agree / v.n).toFixed(1), noSingleDepHead: v.multiHead, examples: v.examples }])),
    math, productObjectComplement: { ...ocs, pct: +(100 * ocs.isConstituent / ocs.judged).toFixed(1) },
  }
}
writeFileSync(arg('out')!, JSON.stringify(res, null, 1))
for (const [c, v] of Object.entries<any>(res)) {
  console.log(c, JSON.stringify(Object.fromEntries(Object.entries<any>(v.agreement).map(([k, x]) => [k, `${x.depSpanAgrees}/${x.constituents} (${x.pct}%) multiHead=${x.noSingleDepHead}`]))))
  console.log(' math', JSON.stringify(v.math), '\n O/C as constituent', `${v.productObjectComplement.isConstituent}/${v.productObjectComplement.judged} (${v.productObjectComplement.pct}%)`)
}
