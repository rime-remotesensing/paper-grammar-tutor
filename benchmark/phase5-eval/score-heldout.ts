/**
 * Phase 5 — scores display-eval.ts outputs of the held-out set against its fixed provisional gold
 * (cases-phase5-heldout.ts, AI-written, not human-verified). Mechanical checks only:
 *  - kind: CSR input kind of the primary unit;
 *  - slots: S / V / O / C shown by the Basic Skeleton (' || ' alternatives, outer punctuation ignored;
 *    '-' = must be empty);
 *  - clauses: a clause-level node (clauseType set, or the old marker wrapper / relativeClause /
 *    postmodifier node of the pre-Phase-5 Tree) whose span contains the gold head word, other than the
 *    main clause;
 *  - coord: the gold member words are each inside a different member of one sibling group of
 *    coordinated nodes (predicates / coordination members / list items / coordinated clauses);
 *  - visible: every listed word is shown on some row;
 *  - roles: the vocabulary candidate containing the word has a role / clause role containing the keyword.
 *
 * node --no-warnings benchmark/phase5-eval/score-heldout.ts --runs A0=x.json,B0=y.json,... --out <score.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { PHASE5_HELDOUT } from './cases-phase5-heldout.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const runs = Object.fromEntries(arg('runs')!.split(',').map((kv) => { const [k, v] = kv.split('='); return [k!, JSON.parse(readFileSync(v!, 'utf8'))] }))
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').replace(/^[\s,.;:]+|[\s,.;:]+$/g, '').trim()
const wordAt = (text: string, w: string) => { const m = new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'u').exec(text); return m ? m.index + m[1]!.length : -1 }

const MEMBER_ROLES = new Set(['predicate', 'coordinatedPredicate', 'coordinationMember', 'enumerationMember'])
const out: any = { gold: 'provisional (AI-written before any Phase 5 change; not human-verified)', conditions: {} }
for (const [name, run] of Object.entries<any>(runs)) {
  const rows = new Map<string, any>(run.rows.map((r: any) => [r.id, r]))
  const tally: Record<string, { ok: number; judged: number; fails: string[] }> = {}
  const add = (k: string, ok: boolean, msg: string) => { const t = (tally[k] ??= { ok: 0, judged: 0, fails: [] }); t.judged++; if (ok) t.ok++; else t.fails.push(msg) }
  for (const g of PHASE5_HELDOUT) {
    const r = rows.get(g.id)
    if (!r) continue
    const text: string = r.analysis
    add('kind', r.kind === g.kind, `${g.id}: kind ${r.kind} (gold ${g.kind})`)
    for (const k of ['S', 'V', 'O', 'C'] as const) {
      const gold = g.slots?.[k]
      if (gold === undefined) continue
      const got = k === 'S' ? (r.clause?.subject && 'text' in r.clause.subject && r.clause.subject.mode === 'overt' ? r.clause.subject.text : null) : k === 'V' ? r.clause?.verb : k === 'O' ? r.clause?.object : r.clause?.complement
      const ok = gold === '-' ? !got : gold.split(' || ').some((alt) => norm(alt) === norm(got))
      add(`slot-${k}`, ok, `${g.id}: ${k} "${got ?? '-'}" (gold "${gold}")`)
    }
    const tree: any[] = r.tree
    // shown text of each node
    const shownText = (n: any) => (n.shown ? text.slice(n.shown[0], n.shown[1]) : '')
    for (const [head, type] of g.clauses ?? []) {
      const at = wordAt(text, head)
      const clauseNodes = tree.filter((n) => (n.clauseType && n.clauseType !== 'main') || (n.role === 'clause' && n.text !== '' && !n.clauseType) || n.role === 'relativeClause' || n.role === 'postmodifier')
      // pre-Phase-5 marker wrapper: its own text is the marker; its content is the next node(s)
      const ok = at >= 0 && clauseNodes.some((n) => {
        if (n.clauseType || n.role === 'relativeClause' || n.role === 'postmodifier') return n.start <= at && at < n.end
        const idx = tree.indexOf(n)
        const sub = tree.slice(idx + 1).filter((_m, j, arr) => arr.slice(0, j + 1).every((x) => x.depth > n.depth))
        return sub.some((m) => m.start <= at && at < m.end)
      })
      add('clauses', ok, `${g.id}: no clause node for "${head}" (${type})`)
    }
    for (const members of g.coord ?? []) {
      const positions = members.map((w) => wordAt(text, w))
      // siblings (same parent path) of member-like roles, or coordinated clauses / subject branches with connectors
      const groups = new Map<string, any[]>()
      for (const n of tree) {
        const parent = n.path.split('.').slice(0, -1).join('.')
        if (!MEMBER_ROLES.has(n.role) && !(n.role === 'subject' || n.clauseType === 'coordinate')) continue
        const key = `${parent}|${n.role === 'coordinatedPredicate' ? 'predicate' : n.role === 'subject' || n.clauseType === 'coordinate' ? 'clause' : n.role}`
        ;(groups.get(key) ?? groups.set(key, []).get(key)!).push(n)
      }
      const ok = positions.every((p) => p >= 0) && [...groups.values()].some((sibs) => {
        const owner = positions.map((p) => sibs.findIndex((s: any) => s.start <= p && p < s.end))
        return owner.every((o) => o >= 0) && new Set(owner).size === owner.length
      })
      add('coord', ok, `${g.id}: coordination ${members.join(' / ')} not shown`)
    }
    for (const w of g.visible ?? []) {
      const at = wordAt(text, w)
      add('visible', at >= 0 && tree.some((n) => (n.shown && n.shown[0] <= at && at < n.shown[1]) || (n.marker && text.slice(n.start).startsWith(n.marker) && false)), `${g.id}: "${w}" not shown`)
    }
    for (const [w, keyword] of g.roles ?? []) {
      const v = r.vocab.find((x: any) => wordAt(x.w, w) >= 0 && x.w.split(/\s+/).length <= 3)
      const role = v ? `${v.role ?? ''} ${v.clauseRole ?? ''}` : ''
      add('roles', role.includes(keyword) && !/^動詞・文を修飾/.test(v?.role ?? ''), `${g.id}: role of "${w}" = "${role.trim() || '(no candidate)'}" (needs "${keyword}")`)
    }
    void shownText
  }
  out.conditions[name] = {
    states: run.rows.reduce((m: any, r: any) => ((m[r.state] = (m[r.state] ?? 0) + 1), m), {}),
    missingTokens: run.rows.reduce((s: number, r: any) => s + (r.checks?.missing.length ?? 0), 0),
    duplicatedTokens: run.rows.reduce((s: number, r: any) => s + (r.checks?.duplicated.length ?? 0), 0),
    skeletonMismatches: run.rows.reduce((s: number, r: any) => s + r.skeletonMismatches, 0),
    treeWithheld: run.rows.filter((r: any) => r.treeRejected > 0 || (r.state === 'structure' && r.tree.length === 0)).length,
    scores: Object.fromEntries(Object.entries(tally).map(([k, t]) => [k, { ok: t.ok, judged: t.judged, pct: +(100 * t.ok / t.judged).toFixed(1), fails: t.fails }])),
  }
}
writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
for (const [name, c] of Object.entries<any>(out.conditions)) console.log(name, JSON.stringify({ states: c.states, missing: c.missingTokens, dup: c.duplicatedTokens, withheld: c.treeWithheld, ...Object.fromEntries(Object.entries<any>(c.scores).map(([k, s]) => [k, `${s.ok}/${s.judged}`])) }))
