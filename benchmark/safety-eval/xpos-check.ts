/**
 * Phase 3 — XPOS verification (no LLM).
 *
 * Compares the running syntax service (WITHOUT the Penn tag) and a service started from the
 * modified service code (WITH it; e.g. a temporary container on another port) on every evaluation
 * case: the parses must be identical apart from `xpos`. Then the vocabulary part of speech of a
 * learning-run record file is classified with both parses (the product's own vocabularyGrammar.ts)
 * and compared with each other and with the provisional AI annotation of cases-phase3.ts.
 *
 * node --no-warnings benchmark/safety-eval/xpos-check.ts --src <phase3 src> --without http://127.0.0.1:8010
 *   --with http://127.0.0.1:8011 --records <learning-run.jsonl> --out <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ALL_CASES } from './learning-run-cases.ts'
import { PHASE3_CASES } from './cases-phase3.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const src = need('src'), without = need('without'), withX = need('with'), out = need('out')
const m: Record<string, any> = {}
for (const rel of ['features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/llmInputProjection.ts', 'features/grammar/domain/vocabularyGrammar.ts', 'features/grammar/domain/stanzaSyntaxClient.ts']) Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href))

async function parse(base: string, text: string) {
  const r = await fetch(`${base}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
  if (!r.ok) throw new Error(`${base} ${r.status}`)
  return ((await r.json()) as any).tokens as any[]
}

const parity = { cases: 0, identicalExceptXpos: 0, differing: [] as string[], xposPresentWith: 0, xposPresentWithout: 0 }
const tokensById = new Map<string, { without: any[]; with: any[]; analysis: any }>()
for (const c of ALL_CASES) {
  const source = m.trimSentenceForAnalysis(c.text)
  const analysis = m.projectSentenceForGrammarAnalysis(source)
  const [a, b] = await Promise.all([parse(without, analysis.text), parse(withX, analysis.text)])
  parity.cases++
  const strip = (ts: any[]) => JSON.stringify(ts.map(({ xpos: _x, ...rest }) => rest))
  if (strip(a) === strip(b)) parity.identicalExceptXpos++
  else parity.differing.push(c.id)
  if (b.some((t) => typeof t.xpos === 'string')) parity.xposPresentWith++
  if (a.some((t) => typeof t.xpos === 'string')) parity.xposPresentWithout++
  // the app converts code-point offsets to UTF-16 in its client; do the same here
  const conv = (ts: any[]) => m.convertCodePointOffsetsToUtf16 ? m.convertCodePointOffsetsToUtf16(analysis.text, ts) : ts
  tokensById.set(c.id, { without: conv(a), with: conv(b), analysis })
}

// vocabulary classification with / without XPOS
const gold = new Map(PHASE3_CASES.map((c) => [c.id, c.pos ?? {}]))
const rows = readFileSync(need('records'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const cls = { items: 0, sameCategory: 0, changed: [] as string[], goldJudged: 0, goldMatchWithout: 0, goldMatchWith: 0, uncertainWithout: 0, uncertainWith: 0 }
for (const r of rows) {
  const t = tokensById.get(r.id)
  if (!t) continue
  for (const v of r.learning?.vocabulary ?? []) {
    const start = r.text.indexOf(v.word)
    if (start < 0) continue
    const range = { start, end: start + v.word.length }
    const gw = m.classifyVocabularyItem(range, m.sourceTokensOf(t.without, t.analysis), t.without)
    const gx = m.classifyVocabularyItem(range, m.sourceTokensOf(t.with, t.analysis), t.with)
    cls.items++
    if (gw.category === gx.category && gw.usage === gx.usage) cls.sameCategory++
    else cls.changed.push(`${r.id} "${v.word}": ${gw.category}/${gw.usage} -> ${gx.category}/${gx.usage}`)
    if (gw.uncertain) cls.uncertainWithout++
    if (gx.uncertain) cls.uncertainWith++
    const g = gold.get(r.id)?.[v.word]
    if (g) { cls.goldJudged++; if (gw.category === g) cls.goldMatchWithout++; if (gx.category === g) cls.goldMatchWith++ }
  }
}
writeFileSync(out, JSON.stringify({ note: 'gold = provisional AI annotation (cases-phase3.ts), exact category match', parity, classification: cls }, null, 1))
console.log(JSON.stringify({ parity: { ...parity, differing: parity.differing.length }, classification: { ...cls, changed: cls.changed } }, null, 1))
