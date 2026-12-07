/**
 * Writes a tiny one-page PDF (Helvetica, one sentence per line) for the PDF-mode browser tests.
 * Constructed text only; no external content.
 *
 * node --no-warnings benchmark/safety-eval/browser/make-test-pdf.ts <out.pdf> "<line 1>" ["<line 2>" ...]
 */
import { writeFileSync } from 'node:fs'

const [out, ...lines] = process.argv.slice(2)
if (!out || lines.length === 0) throw new Error('usage: make-test-pdf.ts <out.pdf> <line>...')
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
const content = ['BT', '/F1 14 Tf', '18 TL', '60 760 Td', ...lines.flatMap((l, i) => (i === 0 ? [`(${esc(l)}) Tj`] : ['T*', `(${esc(l)}) Tj`])), 'ET'].join('\n')
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
]
let pdf = '%PDF-1.4\n'
const offsets: number[] = []
objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${i + 1} 0 obj\n${o}\nendobj\n` })
const xref = Buffer.byteLength(pdf, 'latin1')
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
writeFileSync(out, pdf, 'latin1')
console.log(`wrote ${out}`)
