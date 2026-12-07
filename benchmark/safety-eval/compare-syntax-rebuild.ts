/**
 * Compares two outputs of rebuild-syntax-display.ts (A = before a change, B = after) per case
 * on every deterministic display surface -- CSR summary, legacy core set, Basic Skeleton view,
 * Structure Tree, Tree rejections, Skeleton/Tree mismatches -- and checks B against the displays
 * recorded in the run records (fidelity of the rebuild).
 *
 * usage: node compare-syntax-rebuild.ts <A.json> <B.json> <out.md>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const [aFile, bFile, out] = process.argv.slice(2)
if (!aFile || !bFile || !out) throw new Error('usage: compare-syntax-rebuild.ts <A.json> <B.json> <out.md>')
const A = JSON.parse(readFileSync(aFile, 'utf8')), B = JSON.parse(readFileSync(bFile, 'utf8'))
const byId = (x: any) => new Map<string, any>(x.rows.map((r: any) => [`${r.set}:${r.id}`, r]))
const a = byId(A), b = byId(B)
const SURFACES = ['status', 'csr', 'coreSet', 'view', 'tree', 'treeRejected', 'skeletonMismatches'] as const
const j = (v: unknown) => JSON.stringify(v ?? null)

const changed: string[] = []
const counts: Record<string, number> = Object.fromEntries(SURFACES.map((s) => [s, 0]))
let skipped = 0
for (const [key, rb] of b) {
  const ra = a.get(key)
  if (!ra || rb.skipped || ra.skipped) { skipped++; continue }
  const diff = SURFACES.filter((s) => j(ra[s]) !== j(rb[s]))
  diff.forEach((s) => counts[s]!++)
  if (diff.length) {
    const lines = diff.map((s) => `  - ${s}: \`${j(ra[s]).slice(0, 400)}\` → \`${j(rb[s]).slice(0, 400)}\``)
    changed.push(`- **${key}** (${diff.join(', ')})\n${lines.join('\n')}`)
  }
}

// fidelity: B's rebuilt view / tree vs the display recorded by the run
const fidelity: string[] = []
let fidelityChecked = 0
for (const [key, rb] of b) {
  if (rb.skipped || !rb.recorded?.syntaxView) continue
  fidelityChecked++
  const viewSame = j(rb.view) === j(rb.recorded.syntaxView)
  const treeSame = j(rb.tree) === j(rb.recorded.tree ?? [])
  if (!viewSame || !treeSame) fidelity.push(`- ${key}: ${viewSame ? '' : 'view differs '}${treeSame ? '' : 'tree differs'}`)
}

const md = `# Deterministic rebuild comparison (no LLM)

A = \`${A.src}\`, B = \`${B.src}\`; both rebuilt from the recorded Stanza output of the same
records (${B.cases} rows; ${skipped} without a recorded parse skipped). Recorded effective core
differs from the rebuilt primary core in A: ${A.effectiveCoreDiffers}, B: ${B.effectiveCoreDiffers} cases.

## A → B changes

cases changed: ${changed.length}; per surface: ${j(counts)}

${changed.join('\n') || '(none)'}

## B vs recorded display (rebuild fidelity)

checked ${fidelityChecked}; differing ${fidelity.length}

${fidelity.join('\n') || '(none)'}
`
writeFileSync(out, md)
console.log(`changed ${changed.length} ${j(counts)}; fidelity differing ${fidelity.length}/${fidelityChecked}`)
