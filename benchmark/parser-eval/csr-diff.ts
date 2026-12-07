/**
 * Phase 4 — what the user would see differently with another parser (csr.json from csr-compare.ts):
 * per facet (input kind, Basic Skeleton, five pattern, S/V/O/C, Structure Tree roles+texts, source
 * highlight spans, vocabulary part of speech) the number of cases that change against A, the list
 * of changed cases (for judgement), and on the new held-out set the S / O / C texts against the
 * provisional gold slots.
 *
 * node --no-warnings benchmark/parser-eval/csr-diff.ts --csr <csr.json> --out <csr-diff.json> [--vs B]
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d }
const csr = JSON.parse(readFileSync(arg('csr')!, 'utf8'))
const vs = arg('vs', 'B')!
const A = new Map<string, any>(csr.rows.A.map((r: any) => [r.id, r]))
const X = new Map<string, any>(csr.rows[vs].map((r: any) => [r.id, r]))
const subj = (c: any) => (c?.subject && 'text' in c.subject ? `${c.subject.mode}:${c.subject.text}` : c?.subject?.mode ?? null)
const facets: Record<string, (r: any) => unknown> = {
  state: (r) => r.state,
  inputKind: (r) => r.kind,
  skeleton: (r) => JSON.stringify({ c: r.clause, p: r.phrase, n: r.notices }),
  fivePattern: (r) => r.clause?.patternText ?? null,
  S: (r) => subj(r.clause), V: (r) => r.clause?.verb ?? null, O: (r) => r.clause?.object ?? null, C: (r) => r.clause?.complement ?? null,
  phraseHead: (r) => r.phrase ? `${r.phrase.preposition ?? ''}|${r.phrase.headPhrase}|${r.phrase.headWord}` : null,
  tree: (r) => JSON.stringify(r.tree.map((n: any) => [n[0], n[1], n[2]])),
  treeModifiers: (r) => JSON.stringify(r.tree.filter((n: any) => !/^(subject|verb|object|complement|indirectObject|predicate|clause|sentence)/.test(n[1])).map((n: any) => [n[0], n[1], n[2]])),
  highlightSpans: (r) => JSON.stringify(r.tree.map((n: any) => [n[3], n[4], n[5]])),
  vocabularyPos: (r) => JSON.stringify(r.vocab.map((v: any) => [v[0], v[1], v[3]])),
  treeWithheld: (r) => r.treeRejected > 0 || (r.state === 'structure' && r.tree.length === 0),
}
const existing = csr.rows.A.filter((r: any) => !String(r.set).startsWith('phase4'))
const all = csr.rows.A
const count = (rows: any[]) => Object.fromEntries(Object.entries(facets).map(([k, f]) => [k, rows.filter((r) => JSON.stringify(f(r)) !== JSON.stringify(f(X.get(r.id)))).length]))
const changed = all.filter((r: any) => Object.entries(facets).some(([k, f]) => k !== 'highlightSpans' && JSON.stringify(f(r)) !== JSON.stringify(f(X.get(r.id)))))
  .map((r: any) => {
    const x = X.get(r.id)
    const facetsChanged = Object.entries(facets).filter(([, f]) => JSON.stringify(f(r)) !== JSON.stringify(f(x))).map(([k]) => k)
    const brief = (y: any) => ({ state: y.state, kind: y.kind, S: subj(y.clause), V: y.clause?.verb ?? null, O: y.clause?.object ?? null, C: y.clause?.complement ?? null, pattern: y.clause?.patternText ?? null,
      phrase: y.phrase ? `${y.phrase.preposition ?? '-'} / ${y.phrase.headPhrase} / ${y.phrase.headWord}` : null, tree: y.tree.map((n: any) => `${'  '.repeat(n[0])}${n[1]}: ${n[2]}`), vocab: y.vocab.map((v: any) => `${v[0]}=${v[2]}${v[3] ? '/' + v[3] : ''}`) })
    return { id: r.id, set: r.set, facetsChanged, A: brief(r), [vs]: brief(x) }
  })
// new set: S / O / C against the provisional gold slots
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').replace(/^[\s,.;:]+|[\s,.;:]+$/g, '').trim()
const slotScore: any = {}
for (const [name, rows] of [['A', csr.rows.A], [vs, csr.rows[vs]]] as const) {
  const sc = { judged: 0, ok: 0, fails: [] as string[] }
  for (const r of rows as any[]) {
    if (!r.goldSlots) continue
    for (const k of ['S', 'O', 'C'] as const) {
      const gold = r.goldSlots[k]
      if (!gold) continue
      sc.judged++
      const got = k === 'S' ? (r.clause?.subject?.text ?? null) : k === 'O' ? r.clause?.object : r.clause?.complement
      const okAlt = gold.split(' || ').some((g: string) => { const re = new RegExp(`^${norm(g).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/MATH_EXPR/g, '.+')}$`); return re.test(norm(got)) })
      if (okAlt) sc.ok++; else sc.fails.push(`${r.id} ${k}: got "${got ?? '-'}" gold "${gold}"`)
    }
  }
  slotScore[name] = { ...sc, pct: +(100 * sc.ok / sc.judged).toFixed(1) }
}
const res = { vs, existingCases: existing.length, changedExisting: count(existing), newAndKnownCases: all.length - existing.length, changedNew: count(all.filter((r: any) => String(r.set).startsWith('phase4'))), slotScore, changed }
writeFileSync(arg('out')!, JSON.stringify(res, null, 1))
console.log(JSON.stringify({ vs, changedExisting: res.changedExisting, changedNew: res.changedNew, casesChanged: changed.length, changedExistingCases: changed.filter((c: any) => !String(c.set).startsWith('phase4')).length, slot: Object.fromEntries(Object.entries<any>(slotScore).map(([k, v]) => [k, `${v.ok}/${v.judged} (${v.pct}%)`])) }, null, 1))
