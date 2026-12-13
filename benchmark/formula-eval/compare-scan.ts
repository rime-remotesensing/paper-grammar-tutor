/**
 * PDF formulas -- compares two page-scan.py outputs: regions per PDF (display / inline) and every region
 * that only one of them has (by page, kind and box), for inspection. With --list the regions are listed;
 * --summary writes the counts only (no text of the papers) as JSON.
 *
 * node --no-warnings benchmark/formula-eval/compare-scan.ts --before <a.jsonl> --after <b.jsonl> [--list] [--summary <json>]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { arg, need } from '../safety-eval/browser/session.ts'

interface Region { file: string; page: number; display: boolean; bbox: number[]; tag: string | null; latex: string | null; src: string }
const read = (f: string): Region[] => readFileSync(f, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
const before = read(need('before')), after = read(need('after'))
const key = (r: Region) => [r.file, r.page, r.display, r.bbox.join(',')].join('|')
const kb = new Set(before.map(key)), ka = new Set(after.map(key))
const removed = before.filter((r) => !ka.has(key(r))), added = after.filter((r) => !kb.has(key(r)))
const files = [...new Set([...before, ...after].map((r) => r.file))].sort()
const count = (rows: Region[], file: string, display: boolean) => rows.filter((r) => r.file === file && r.display === display).length
const perFile = Object.fromEntries(files.map((f) => [f, {
  before: { display: count(before, f, true), inline: count(before, f, false) },
  after: { display: count(after, f, true), inline: count(after, f, false) },
  removed: removed.filter((r) => r.file === f).length,
  added: added.filter((r) => r.file === f).length,
}]))
console.log(JSON.stringify(perFile, null, 1))
if (process.argv.includes('--list')) {
  for (const r of removed) console.log('  -', r.file, r.page, r.display ? 'D' : 'i', r.bbox.join(','), JSON.stringify(r.src))
  for (const r of added) console.log('  +', r.file, r.page, r.display ? 'D' : 'i', r.bbox.join(','), 'tag', r.tag, JSON.stringify(r.latex), JSON.stringify(r.src))
}
if (arg('summary')) writeFileSync(need('summary'), JSON.stringify(perFile, null, 1) + '\n')
