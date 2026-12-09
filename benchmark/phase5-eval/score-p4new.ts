/** Phase 5 — S / O / C of the Phase 4 new + known cases (development data now) against their
 * provisional gold, per condition of display-eval.ts. node --no-warnings score-p4new.ts <dev-X.json>... */
import { readFileSync } from 'node:fs'
import { PHASE4_KNOWN, PHASE4_NEW } from '../parser-eval/cases-phase4.ts'
const gold = new Map([...PHASE4_NEW, ...PHASE4_KNOWN].map((g) => [g.id, g.slots]))
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').replace(/^[\s,.;:]+|[\s,.;:]+$/g, '').trim()
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
for (const file of process.argv.slice(2)) {
  const rows = JSON.parse(readFileSync(file, 'utf8')).rows
  let ok = 0, judged = 0
  const fails: string[] = []
  for (const r of rows) {
    const g = gold.get(r.id)
    if (!g) continue
    for (const k of ['S', 'O', 'C'] as const) {
      const want = g[k]
      if (!want) continue
      judged++
      const got = k === 'S' ? r.clause?.subject?.text : k === 'O' ? r.clause?.object : r.clause?.complement
      const hit = want.split(' || ').some((a) => new RegExp(`^${esc(norm(a)).replace(/MATH_EXPR/g, '.+')}$`).test(norm(got)))
      if (hit) ok++
      else fails.push(`${r.id}.${k}`)
    }
  }
  console.log(file.split(/[\\/]/).pop(), `${ok}/${judged}`, fails.join(' '))
}
