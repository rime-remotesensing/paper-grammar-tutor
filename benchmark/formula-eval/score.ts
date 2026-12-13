/**
 * PDF formulas, end to end -- scores replay.py records (what the PyMuPDF service returns for each recorded
 * selection, with the formula model's LaTeX) against a gold file: for every formula a scenario selects,
 *  - detected   : a display region overlaps the formula;
 *  - extracted  : one display region covers the whole formula (1.5 pt tolerance) and reaches no further
 *                 than LIMIT_PT beyond it (no neighbouring line, number or column);
 *  - grouped    : exactly one region (of any kind) has its centre inside the formula;
 *  - latex      : the LaTeX equals the gold after normalising notation only (spacing, \mathit / \text,
 *                 \mid = |, \left / \right, braces, an aligned wrapper) -- a missing or changed term,
 *                 script, row, numerator or denominator is a failure;
 *  - renders    : KaTeX renders it;
 *  - proseClean : between the formula's placeholder and the prose on each side the text holds nothing but
 *                 punctuation or the equation number (no leaked formula pieces);
 * and for the inline formulas of the gold that the scenario selects: with scripts, the region's LaTeX
 * (normalised) equals the gold; without scripts, the text keeps them verbatim (or the LaTeX equals).
 * Which inline formulas a scenario selects is decided once, from the browser's selection text recorded
 * with the scenario (the same for every run): the gold's plain spelling as a whole token, not part of a
 * longer formula ("xA" inside "xAi+1" is another formula) -- never from a run's own output.
 * The gold is never adapted to results.
 *
 * node --no-warnings benchmark/formula-eval/score.ts --gold <gold.json> --scenarios <scenarios.json>
 *   --runs before=<replay.json>,after=<replay.json> [--out <score.json>]
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { arg, need, outputPath } from '../safety-eval/browser/session.ts'

const katex = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/package.json'))('katex') as { renderToString: (s: string, o: object) => string }
const LIMIT_PT = 20
const PLACEHOLDER = /(\d+)/g

interface Gold { file: string; page: number; display: Array<{ id: string; tag: string | null; bbox: number[]; latex: string }>; inline: Array<{ id: string; text: string; latex: string; scripts: boolean }> }
interface Region { placeholder: string; display: boolean; page: number; bbox: number[]; tag: string | null; latex: string | null; error: string | null }
interface Record { id: string; text: string | null; browserSelection?: string | null; regions: Region[]; selectionMs: number; formulaTiming?: { total?: number } }

function normalizeLatex(latex: string): string {
  let s = latex.replace(/\\\\/g, '⏎') // a row break, before \<space> is removed
  s = s.replace(/\\begin\{aligned\}|\\end\{aligned\}|&(?=\s*[A-Za-z\\{(]?)(?![^]*\\end\{matrix\})/g, '')
  s = s.replace(/\\(?:text|mathrm|mathit|textit|operatorname)\s*\{([^{}]*)\}/g, '$1')
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)\s*/g, '')
  s = s.replace(/\\(?:quad|qquad|displaystyle|scriptstyle|textstyle)|\\[,;:! ]/g, '')
  s = s.replace(/\\mid\b|\\vert\b/g, '|').replace(/\\{/g, '⦃').replace(/\\}/g, '⦄')
  s = s.replace(/[{}\s]/g, '').replace(/−/g, '-')
  return s
}

const inside = (inner: number[], outer: number[], tol: number) => inner[0] >= outer[0] - tol && inner[1] >= outer[1] - tol && inner[2] <= outer[2] + tol && inner[3] <= outer[3] + tol
const overlaps = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const centreIn = (a: number[], b: number[]) => { const x = (a[0] + a[2]) / 2, y = (a[1] + a[3]) / 2; return b[0] <= x && x <= b[2] && b[1] <= y && y <= b[3] }
/** `token` in `text` (whitespace-insensitive), not continued by a letter, digit or script character on either side. */
function hasToken(text: string, token: string): boolean {
  const flat = text.replace(/\s+/g, ' ')
  const t = token.replace(/\s+/g, ' ')
  for (let at = flat.indexOf(t); at >= 0; at = flat.indexOf(t, at + 1)) {
    const before = flat[at - 1] ?? ' ', after = flat[at + t.length] ?? ' '
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}+\-−]/u.test(after)) return true
  }
  return false
}

function renders(latex: string): boolean { try { katex.renderToString(latex, { throwOnError: true, displayMode: true }); return true } catch { return false } }

/** Text beside the formula's placeholder up to the nearest prose word (2+ letters) on each side. */
function proseClean(text: string, placeholder: string, tag: string | null): boolean {
  const at = text.indexOf(placeholder)
  if (at < 0) return false
  const strip = (s: string) => s.replace(PLACEHOLDER, ' ').replace(tag ? `(${tag})` : '\u0000', ' ').replace(/[\s,.;:]+/g, '')
  const after = text.slice(at + placeholder.length)
  const nextWord = after.search(/[A-Za-z]{2,}/)
  const before = text.slice(0, at)
  const words = [...before.matchAll(/[A-Za-z]{2,}/g)]
  const prevEnd = words.length ? words[words.length - 1]!.index! + words[words.length - 1]![0].length : 0
  return strip(after.slice(0, nextWord < 0 ? undefined : nextWord)) === '' && strip(before.slice(prevEnd).replace(/^[^\s]*\)/, '')) === ''
}

const gold: Gold = JSON.parse(readFileSync(need('gold'), 'utf8'))
const scenarios: Array<{ id: string; formulas: string[] }> = JSON.parse(readFileSync(need('scenarios'), 'utf8'))
const runs = need('runs').split(',').map((x) => { const [name, file] = x.split('='); return { name: name!, records: JSON.parse(readFileSync(file!, 'utf8')) as Record[] } })
const result: { [run: string]: unknown } = {}
const CHECKS = ['detected', 'extracted', 'grouped', 'latex', 'renders', 'proseClean'] as const
for (const run of runs) {
  const rows: Array<{ scenario: string; formula: string } & { [k in typeof CHECKS[number]]: boolean } & { latexOut: string | null }> = []
  const inline: Array<{ scenario: string; id: string; ok: boolean; how: string }> = []
  for (const sc of scenarios) {
    const rec = run.records.find((r) => r.id === sc.id)
    if (!rec) continue
    const text = rec.text ?? rec.browserSelection ?? ''
    const regions = rec.regions.filter((r) => r.page === gold.page)
    for (const fid of sc.formulas) {
      const g = gold.display.find((d) => d.id === fid)!
      const display = regions.filter((r) => r.display && overlaps(r.bbox, g.bbox))
      const main = display.find((r) => inside(g.bbox, r.bbox, 1.5)) ?? display[0] ?? null
      const latex = main?.latex ?? null
      rows.push({
        scenario: sc.id, formula: fid,
        detected: display.length > 0,
        extracted: main !== null && inside(g.bbox, main.bbox, 1.5) && inside(main.bbox, g.bbox, LIMIT_PT),
        grouped: regions.filter((r) => centreIn(r.bbox, g.bbox)).length === 1,
        latex: latex !== null && normalizeLatex(latex) === normalizeLatex(g.latex),
        renders: latex !== null && renders(latex),
        proseClean: main !== null && proseClean(text, main.placeholder, g.tag),
        latexOut: latex,
      })
    }
    for (const g of gold.inline) {
      if (!hasToken(rec.browserSelection ?? '', g.text)) continue // not selected by this scenario
      const r = regions.find((x) => !x.display && x.latex && normalizeLatex(x.latex) === normalizeLatex(g.latex))
      const visibleText = text.replace(PLACEHOLDER, ' ')
      if (r) inline.push({ scenario: sc.id, id: g.id, ok: true, how: 'latex' })
      else if (!g.scripts && hasToken(visibleText, g.text)) inline.push({ scenario: sc.id, id: g.id, ok: true, how: 'plain text kept' })
      else inline.push({ scenario: sc.id, id: g.id, ok: false, how: g.scripts ? 'not written as LaTeX' : 'lost' })
    }
  }
  const tally = Object.fromEntries(CHECKS.map((k) => [k, `${rows.filter((r) => r[k]).length}/${rows.length}`]))
  const allPass = rows.filter((r) => CHECKS.every((k) => r[k])).length
  const perFormula = Object.fromEntries(gold.display.map((g) => [g.id, `${rows.filter((r) => r.formula === g.id && CHECKS.every((k) => r[k])).length}/${rows.filter((r) => r.formula === g.id).length}`]))
  const inl = Object.fromEntries(gold.inline.map((g) => [g.id, `${inline.filter((x) => x.id === g.id && x.ok).length}/${inline.filter((x) => x.id === g.id).length}`]))
  const ms = run.records.map((r) => r.selectionMs + (r.formulaTiming?.total ?? 0)).sort((a, b) => a - b)
  result[run.name] = { formulas: rows.length, allChecks: `${allPass}/${rows.length}`, byCheck: tally, byFormula: perFormula, inline: inl, medianMs: ms[Math.floor(ms.length / 2)], maxMs: ms.at(-1), rows, inlineRows: inline }
  console.log(`${run.name}: all checks ${allPass}/${rows.length}  ${JSON.stringify(tally)}  by formula ${JSON.stringify(perFormula)}  inline ${JSON.stringify(inl)}  median ${ms[Math.floor(ms.length / 2)]} ms`)
}
if (arg('out')) writeFileSync(outputPath('out', ['formula-eval', 'score.json']), JSON.stringify(result, null, 1) + '\n')
