/**
 * Coordinated predicates — scores display-eval.ts outputs (benchmark/phase5-eval/display-eval.ts) of
 * cases.json against its expectations: input kind, Basic Skeleton (V / O / C / pattern / number of
 * further V rows), shared elements (shown once, belonging to every listed verb), each predicate's own
 * elements (under that predicate), modifiers that must not be asserted as shared, asides, and "nothing
 * shared". Also sums the mechanical Tree checks of display-eval (missing / duplicated content, order,
 * skeleton–Tree mismatches, grounding).
 *
 * node --no-warnings benchmark/coordination-eval/score.ts --cases benchmark/coordination-eval/cases.json
 *   --runs before=<display-eval.json>,after=<display-eval.json> --out <score.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }

interface Expect {
  kind?: string
  skeleton?: { V?: string; O?: string; C?: string; pattern?: string; coordinated?: number }
  shared?: Array<{ text: string; by: string[] }>
  own?: Array<{ verb: string; text: string }>
  notAsserted?: string[]
  aside?: string[]
  noShared?: boolean
  noSharedObject?: boolean
}
interface Case { id: string; category: string; text: string; expect: Expect }
interface FlatNode { depth: number; path: string; role: string; text: string; shown: [number, number] | null; sharedBy?: string[]; sharedScope?: string }
interface Row { id: string; analysis: string; kind: string | null; clause: any; tree: FlatNode[]; checks: { missing: string[]; duplicated: string[]; outOfOrder: number }; skeletonMismatches: number; grounding: number }

const cases: Case[] = JSON.parse(readFileSync(arg('cases')!, 'utf8')).cases
const runs = arg('runs')!.split(',').map((x) => { const [name, file] = x.split('='); return { name: name!, data: JSON.parse(readFileSync(file!, 'utf8')) as { rows: Row[] } } })

const shownText = (r: Row, n: FlatNode) => (n.shown ? r.analysis.slice(n.shown[0], n.shown[1]) : '')
const isText = (r: Row, n: FlatNode, t: string) => n.text === t || shownText(r, n) === t
const isAncestor = (a: FlatNode, b: FlatNode) => b.path.startsWith(`${a.path}.`)

function check(c: Case, r: Row | undefined): Array<{ check: string; ok: boolean; detail: string }> {
  const out: Array<{ check: string; ok: boolean; detail: string }> = []
  const add = (check: string, ok: boolean, detail: string) => out.push({ check, ok, detail })
  if (!r) { add('present', false, 'no display-eval row'); return out }
  const e = c.expect
  if (e.kind) add('kind', r.kind === e.kind, `${r.kind}`)
  if (e.skeleton) {
    const cl = r.clause
    const got = { V: cl?.verb ?? null, O: cl?.object ?? null, C: cl?.complement ?? null, pattern: cl?.patternText ?? null, coordinated: cl?.coordinated?.length ?? null }
    for (const k of ['V', 'O', 'C', 'pattern', 'coordinated'] as const) {
      if (e.skeleton[k] === undefined) continue
      add(`skeleton.${k}`, got[k] === e.skeleton[k], `${JSON.stringify(got[k])} (expected ${JSON.stringify(e.skeleton[k])})`)
    }
  }
  for (const s of e.shared ?? []) {
    const n = r.tree.find((x) => isText(r, x, s.text) && x.sharedScope === 'all')
    add('shared', !!n && JSON.stringify(n.sharedBy) === JSON.stringify(s.by), n ? `"${s.text}" shared by ${JSON.stringify(n.sharedBy)}` : `"${s.text}" not shown as shared`)
  }
  for (const o of e.own ?? []) {
    const verbs = r.tree.filter((x) => (x.role === 'predicate' || x.role === 'coordinatedPredicate') && shownText(r, x) === o.verb)
    const ok = r.tree.some((x) => isText(r, x, o.text) && !x.sharedScope && verbs.some((v) => isAncestor(v, x)))
    add('own', ok, `"${o.text}" ${ok ? 'under' : 'not under'} "${o.verb}"`)
  }
  for (const t of e.notAsserted ?? []) {
    const asserted = r.tree.some((x) => isText(r, x, t) && x.sharedScope === 'all')
    add('notAsserted', !asserted, `"${t}" ${asserted ? 'asserted as shared' : 'not asserted'}`)
  }
  for (const t of e.aside ?? []) {
    const n = r.tree.find((x) => shownText(r, x) === t && x.role === 'supplement' && !x.sharedBy)
    add('aside', !!n, n ? `"${t}" is an aside` : `"${t}" not an aside`)
  }
  if (e.noShared) { const s = r.tree.filter((x) => x.sharedScope === 'all'); add('noShared', s.length === 0, s.map((x) => x.text).join(' | ') || 'none') }
  if (e.noSharedObject) { const s = r.tree.filter((x) => x.sharedScope === 'all' && x.role === 'object'); add('noSharedObject', s.length === 0, s.map((x) => x.text).join(' | ') || 'none') }
  add('treeChecks', r.checks.missing.length === 0 && r.checks.duplicated.length === 0 && r.checks.outOfOrder === 0 && r.skeletonMismatches === 0 && r.grounding === 0,
    `missing ${r.checks.missing.length}, duplicated ${r.checks.duplicated.length}, order ${r.checks.outOfOrder}, mismatches ${r.skeletonMismatches}, grounding ${r.grounding}`)
  return out
}

const result: Record<string, unknown> = {}
for (const run of runs) {
  const byId = new Map(run.data.rows.map((r) => [r.id, r]))
  const perCase = cases.map((c) => { const checks = check(c, byId.get(c.id)); return { id: c.id, category: c.category, pass: checks.every((x) => x.ok), checks } })
  const tally = (xs: typeof perCase) => ({ cases: xs.length, casesPassed: xs.filter((x) => x.pass).length, checks: xs.flatMap((x) => x.checks).length, checksPassed: xs.flatMap((x) => x.checks).filter((x) => x.ok).length })
  const byCategory = Object.fromEntries([...new Set(cases.map((c) => c.category))].map((cat) => [cat, tally(perCase.filter((x) => x.category === cat))]))
  const byCheck: Record<string, { passed: number; total: number }> = {}
  for (const ch of perCase.flatMap((x) => x.checks)) { const k = ch.check.split('.')[0]!; byCheck[k] ??= { passed: 0, total: 0 }; byCheck[k].total++; if (ch.ok) byCheck[k].passed++ }
  result[run.name] = { total: tally(perCase), byCategory, byCheck, failures: perCase.filter((x) => !x.pass).map((x) => ({ id: x.id, failed: x.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`) })) }
  const t = tally(perCase)
  console.log(`${run.name}: cases ${t.casesPassed}/${t.cases}, checks ${t.checksPassed}/${t.checks}`)
}
writeFileSync(arg('out')!, JSON.stringify(result, null, 2) + '\n')
