/**
 * One-off migration: replaces machine-specific absolute paths in PATH-BEARING FIELDS of recorded
 * evaluation files with portable identifiers. Only these fields are touched:
 *   - *.jsonl records: `srcRoot` ("F:/.../pgt-wt-phase1/src" -> "phase1/src")
 *   - identity.json: `git.baselineWorktree`
 * Free text (sentences, LLM raw output, logs) is never string-replaced. After rewriting, every
 * record is re-parsed and compared field-by-field with the original (all fields except the
 * migrated one must be deep-equal), and any remaining drive-letter path is reported.
 *
 * node --no-warnings benchmark/safety-eval/migrate-record-paths.ts <dir> [<dir> ...]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'

const toId = (p: string) => {
  const norm = p.replace(/\\/g, '/')
  const m = norm.match(/\/pgt-wt-([A-Za-z0-9-]+)\/(src)\/?$/)
  if (m) return `${m[1]}/${m[2]}`
  if (/^[A-Za-z]:\//.test(norm) || norm.startsWith('/')) throw new Error(`unmapped absolute path: ${p}`)
  return norm
}
const ABS = /(?<![A-Za-z])[A-Za-z]:[\\/](?:sugimoto|Users)/

const report: Array<{ file: string; records: number; migrated: number; residualAbsolutePathLines: number }> = []
function walk(dir: string): string[] {
  if (!statSync(dir).isDirectory()) return [dir]
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}
for (const dir of process.argv.slice(2)) {
  for (const file of walk(dir)) {
    if (file.endsWith('.jsonl')) {
      const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
      let migrated = 0
      const out = lines.map((line) => {
        const before = JSON.parse(line)
        if (typeof before.srcRoot !== 'string') return line
        const after = { ...before, srcRoot: toId(before.srcRoot) }
        if (after.srcRoot !== before.srcRoot) migrated++
        const { srcRoot: _a, ...restBefore } = before
        const { srcRoot: _b, ...restAfter } = JSON.parse(JSON.stringify(after))
        if (!isDeepStrictEqual(restBefore, restAfter)) throw new Error(`${file}: non-path field changed`)
        return JSON.stringify(after)
      })
      writeFileSync(file, out.join('\n') + '\n')
      const reread = readFileSync(file, 'utf8').trim().split('\n')
      if (reread.length !== lines.length) throw new Error(`${file}: record count changed`)
      report.push({ file: file.replace(/\\/g, '/'), records: lines.length, migrated, residualAbsolutePathLines: reread.filter((l) => ABS.test(l)).length })
    } else if (path.basename(file) === 'identity.json') {
      const before = JSON.parse(readFileSync(file, 'utf8'))
      const after = structuredClone(before)
      if (typeof after.git?.baselineWorktree === 'string') {
        after.git.baselineWorktree = after.git.baselineWorktree.replace(/^[A-Za-z]:\/[^ ]*\/pgt-wt-([A-Za-z0-9-]+)/, '$1')
      }
      writeFileSync(file, JSON.stringify(after, null, 2))
      report.push({ file: file.replace(/\\/g, '/'), records: 1, migrated: before.git?.baselineWorktree !== after.git?.baselineWorktree ? 1 : 0, residualAbsolutePathLines: ABS.test(JSON.stringify(after)) ? 1 : 0 })
    }
  }
}
console.log(JSON.stringify(report, null, 1))
