/**
 * Phase 4 — UAS / LAS / UPOS against a human UD treebank (CoNLL-U), with GOLD words given to the
 * parser (/pretok: tokenize_pretokenized), so the score measures tagging + parsing only. LAS
 * compares the universal (base) relation, as in the CoNLL 2018 shared task; every word counts,
 * punctuation included. Optionally (--tokenize) the service's own tokenizer is scored on the raw
 * sentence text (# text) by word boundary F1 against the gold words.
 *
 * node --no-warnings benchmark/parser-eval/ud-score.ts --base <service> --conllu <file> --label <name>
 *   --out <out.json> [--genre-prefix GUM_] [--tokenize]
 * The treebank itself is NOT stored with the evaluation assets (license); only scores are.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d }
const base = arg('base')!
type W = { form: string; upos: string; head: number; rel: string }
type S = { doc: string; genre: string; text: string; words: W[] }
const sents: S[] = []
let doc = '', cur: S | null = null
for (const line of readFileSync(arg('conllu')!, 'utf8').split(/\r?\n/)) {
  if (line.startsWith('# newdoc id')) doc = line.split('=')[1]!.trim()
  else if (line.startsWith('# text =')) cur = { doc, genre: doc.replace(/^GUM_/, '').replace(/_.*/, '').replace(/^(answers|email|newsgroup|reviews|weblog)-.*/, '$1'), text: line.slice(8).trim(), words: [] }
  else if (line === '') { if (cur && cur.words.length) sents.push(cur); cur = null }
  else if (cur && !line.startsWith('#')) {
    const f = line.split('\t')
    if (/^\d+$/.test(f[0]!)) cur.words.push({ form: f[1]!, upos: f[3]!, head: Number(f[6]), rel: f[7]!.split(':')[0]! })
  }
}
async function post(path: string, body: unknown) {
  const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`${path} ${r.status}`)
  return r.json() as Promise<any>
}
const acc: Record<string, { words: number; uas: number; las: number; upos: number; sents: number }> = {}
const add = (k: string, w: number, u: number, l: number, p: number) => { const a = (acc[k] ??= { words: 0, uas: 0, las: 0, upos: 0, sents: 0 }); a.words += w; a.uas += u; a.las += l; a.upos += p; a.sents++ }
const t0 = performance.now()
for (let i = 0; i < sents.length; i += 32) {
  const batch = sents.slice(i, i + 32)
  const res = await post('/pretok', { sentences: batch.map((s) => s.words.map((w) => w.form)) })
  batch.forEach((s, j) => {
    const pred = res.sentences[j] as { head: number; deprel: string; upos: string }[]
    if (pred.length !== s.words.length) throw new Error(`word count mismatch in ${s.doc}`)
    let u = 0, l = 0, p = 0
    s.words.forEach((g, k) => { const x = pred[k]!; if (x.head === g.head) { u++; if (x.deprel.split(':')[0] === g.rel) l++ } if (x.upos === g.upos) p++ })
    for (const key of ['all', s.genre]) add(key, s.words.length, u, l, p)
  })
}
const parseMs = performance.now() - t0
const scores = Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, { sents: a.sents, words: a.words, UAS: +(100 * a.uas / a.words).toFixed(2), LAS: +(100 * a.las / a.words).toFixed(2), UPOS: +(100 * a.upos / a.words).toFixed(2) }]))

// tokenizer: word boundary F1 on the raw sentence text
let tok: any = null
if (process.argv.includes('--tokenize')) {
  const tacc: Record<string, { gold: number; pred: number; match: number }> = {}
  for (const s of sents) {
    const goldSpans = new Set<string>(); let c = 0
    for (const w of s.words) { const at = s.text.indexOf(w.form, c); if (at < 0) { goldSpans.clear(); break } goldSpans.add(`${at}:${at + w.form.length}`); c = at + w.form.length }
    if (goldSpans.size === 0) continue // gold word forms not recoverable from the raw text (rare normalisations): skipped
    const r = await post('/analyze', { text: s.text })
    const predSpans = new Set<string>(r.tokens.map((t: any) => `${t.start}:${t.end}`))
    const match = [...predSpans].filter((x) => goldSpans.has(x)).length
    for (const key of ['all', s.genre]) { const a = (tacc[key] ??= { gold: 0, pred: 0, match: 0 }); a.gold += goldSpans.size; a.pred += predSpans.size; a.match += match }
  }
  tok = Object.fromEntries(Object.entries(tacc).map(([k, a]) => { const P = a.match / a.pred, R = a.match / a.gold; return [k, { gold: a.gold, pred: a.pred, P: +(100 * P).toFixed(2), R: +(100 * R).toFixed(2), F1: +(200 * P * R / (P + R)).toFixed(2) }] }))
}
const out = { label: arg('label'), treebank: arg('conllu')!.replace(/^.*[\\/]/, ''), gold: 'human (UD)', words: 'gold (pretokenized)', relation: 'base label', parseMs: Math.round(parseMs), scores, tokenizer: tok }
writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
console.log(JSON.stringify({ label: out.label, treebank: out.treebank, all: scores.all, academic: scores.academic, tokenizerAll: tok?.all, tokenizerAcademic: tok?.academic }))
