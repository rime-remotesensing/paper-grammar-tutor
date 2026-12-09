import { readFileSync, writeFileSync } from 'node:fs'
const b = JSON.parse(readFileSync('bench-PP-FormulaNet_plus-S_PP-FormulaNet_plus-M_PP-FormulaNet_plus-L.json', 'utf8'))
const set = JSON.parse(readFileSync('set.json', 'utf8'))
const n = (s) => s.replace(/\\(?:mathrm|operatorname|mathit)\s*\{([^}]*)\}/g, '$1').replace(/\\left|\\right/g, '').replace(/\\[,;:! ]|~|\s+/g, '')
let agreeAll = 0, sm = 0, sl = 0, ml = 0
const rows = []
set.forEach((it, i) => {
  const [S, M, L] = ['S', 'M', 'L'].map((k) => b[`PP-FormulaNet_plus-${k}`].results[i].latex)
  const [a, c, d] = [S, M, L].map(n)
  if (a === c && c === d) agreeAll++
  if (a === c) sm++
  if (a === d) sl++
  if (c === d) ml++
  rows.push({ i, file: it.file, kind: it.kind, pdf: it.pdfText, S, M, L, agree: a === c && c === d })
})
console.log({ n: set.length, agreeAll, sm, sl, ml })
writeFileSync('cmp.json', JSON.stringify(rows, null, 1))
for (const r of rows.filter((r) => !r.agree)) console.log(`#${r.i} ${r.file}\n  S: ${r.S.slice(0, 150)}\n  M: ${r.M.slice(0, 150)}\n  L: ${r.L.slice(0, 150)}`)
