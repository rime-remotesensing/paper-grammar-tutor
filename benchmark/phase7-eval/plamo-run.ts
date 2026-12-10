/**
 * Phase 7 — PLaMo 3 Translate vs the current Qwen learning-support translation, scored by
 * PLAMO-CRITERIA.md. PLaMo gets the official PFML3 translation input (raw /api/generate), never the
 * Qwen learning-support / grammar prompt. Qwen (condition A) is read from the existing records.
 *
 * node --no-warnings benchmark/phase7-eval/plamo-run.ts --judge-src <src> --split dev|final --out <dir>
 *   [--p7 <phase7 jsonl of A>] [--model hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { loadPhase7Cases, loadPhase7TermCases, type TermExpectation } from '../safety-eval/local-cases.ts'

const PHASE7_TERM_CASES = await loadPhase7TermCases()
const { PHASE7_DEV } = await loadPhase7Cases()

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const judgeSrc = arg('judge-src')!, split = arg('split')!, out = arg('out')!, p7 = arg('p7')
const model = arg('model') ?? 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M'
const host = arg('host') ?? 'http://127.0.0.1:11434'
mkdirSync(out, { recursive: true })
const { containsSimplifiedChineseCharacters } = await import(pathToFileURL(`${judgeSrc}/features/grammar/domain/japaneseLanguagePurity.ts`).href)

// ---------------------------------------------------------------- PFML3 (official translation input)
const T = (tag: string) => `<|plamo:tag|>${tag}`
function pfml(input: string, context?: string): string {
  return `${T('dataset')}<|plamo:msg|>translation`
    + (context ? `${T('context')}<|plamo:msg|>${context}` : '')
    + `${T('input')}<|plamo:msg|>${input}`
    + `${T('output')}<|plamo:key|>lang<|plamo:val|>ja<|plamo:msg|>`
}
async function translate(input: string, context?: string) {
  const t0 = performance.now()
  const r = await fetch(`${host}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt: pfml(input, context), raw: true, stream: false,
      options: { temperature: 0, num_predict: 1024, num_ctx: 4096, stop: ['<|plamo:tag|>', '<|plamo:bos|>'] } }),
  })
  const j = await r.json() as any
  if (!r.ok || j.error) throw new Error(`ollama: ${j.error ?? r.status}`)
  return { text: String(j.response ?? '').trim(), ms: Math.round(performance.now() - t0), promptTokens: j.prompt_eval_count, outputTokens: j.eval_count }
}

const matches = (text: string, patterns: readonly string[] = []) => patterns.some((p) => new RegExp(p).test(text))
const ok = (e: TermExpectation, text: string) => matches(text, e.accept) && !matches(text, e.reject)
const pct = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))] }

// warm-up (load time is reported separately)
const load = await translate('Hello.')
const summary: Record<string, unknown> = { model, loadMs: load.ms }

// ---------------------------------------------------------------- term set
const aRows = JSON.parse(readFileSync(new URL(`./results/terms/qwen2.5-${split}-A.json`, import.meta.url), 'utf8')) as any[]
const aTerm = new Map(aRows.flatMap((r) => r.terms.map((t: any) => [`${r.id}|${t.term}`, t])))
const rows: any[] = []
for (const c of PHASE7_TERM_CASES.filter((x) => x.split === split)) {
  const full = await translate(c.text)
  const terms = []
  for (const e of c.terms) {
    const pt = await translate(e.term, c.text)
    const a = aTerm.get(`${c.id}|${e.term}`) as any
    terms.push({ term: e.term, technical: e.technical, ptText: pt.text, ptMs: pt.ms,
      translationOk: ok(e, full.text), ptOk: ok(e, pt.text),
      aTranslationOk: a?.translationOk ?? null, aMeaningOk: a?.meaningOk ?? null, aMeaning: a?.meaning ?? null })
  }
  const aRow = aRows.find((r) => r.id === c.id)
  rows.push({ id: c.id, text: c.text, plamo: full.text, ms: full.ms, qwen: aRow?.translation ?? null, qwenMs: aRow?.ms ?? null,
    chinese: containsSimplifiedChineseCharacters(full.text), terms })
  process.stdout.write(`${c.id} ${full.ms}ms ${terms.map((t) => `${t.term}:${t.translationOk ? 'ok' : 'NG'}/${t.ptOk ? 'ok' : 'NG'}`).join(' ')}\n`)
}
const all = rows.flatMap((r) => r.terms)
const tech = all.filter((t) => t.technical), gen = all.filter((t) => !t.technical)
const n = (xs: any[], f: (t: any) => boolean) => `${xs.filter(f).length}/${xs.length}`
summary.terms = {
  technicalTranslation: { plamo: n(tech, (t) => t.translationOk), qwenA: n(tech, (t) => t.aTranslationOk) },
  generalTranslation: { plamo: n(gen, (t) => t.translationOk), qwenA: n(gen, (t) => t.aTranslationOk) },
  termMeaning: { plamoPT: n(tech, (t) => t.ptOk), qwenA: n(tech, (t) => t.aMeaningOk) },
  generalMeaning: { plamoPT: n(gen, (t) => t.ptOk), qwenA: n(gen, (t) => t.aMeaningOk) },
  consistent: { plamo: n(tech, (t) => t.ptOk && t.translationOk), qwenA: n(tech, (t) => t.aMeaningOk && t.aTranslationOk) },
  chinese: { plamo: rows.filter((r) => r.chinese).length, qwenA: rows.filter((r) => r.qwen && containsSimplifiedChineseCharacters(r.qwen)).length },
  ms: { plamoP50: pct(rows.map((r) => r.ms), 0.5), plamoP95: pct(rows.map((r) => r.ms), 0.95), ptP50: pct(all.map((t) => t.ptMs), 0.5),
    qwenAP50: pct(rows.map((r) => r.qwenMs).filter(Boolean), 0.5), qwenAP95: pct(rows.map((r) => r.qwenMs).filter(Boolean), 0.95) },
}
writeFileSync(`${out}/${split}-terms.json`, JSON.stringify(rows, null, 1))

// ---------------------------------------------------------------- Phase 7 dev: formulas, numbers/units, review sheet
if (p7) {
  const aRec = new Map(readFileSync(p7, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((o) => [o.id, o]))
  const mathOf = (s: string) => [...s.matchAll(/\$\$[\s\S]+?\$\$|\$[^$]+\$/g)].map((m) => m[0])
  const squash = (s: string) => s.replace(/\s+/g, '')
  const UNIT = /(\d+(?:\.\d+)?)\s?(%|km|cm|mm|nm|µm|μm|m|kg|g|K|°C|Hz|kHz|MHz|GHz|W|kW|MW|Pa|kPa|MPa|GPa|s|ms|h|ha)(?![A-Za-z])/g
  const numsOf = (s: string) => {
    const plain = s.replace(/\$\$[\s\S]+?\$\$|\$[^$]+\$/g, ' ')
    return { nums: [...plain.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]), units: [...plain.matchAll(UNIT)].map((m) => `${m[1]}|${m[2]}`) }
  }
  const unitKept = (u: string, tr: string) => { const [v, unit] = u.split('|'); return new RegExp(`${v.replace('.', '\\.')}\\s?(${unit}|${unit === '%' ? 'パーセント' : unit})`).test(tr) }
  const keep = (src: string, tr: string | null) => {
    const t = tr ?? ''
    const math = mathOf(src), { nums, units } = numsOf(src)
    return { math: math.length, mathKept: math.filter((m) => squash(t).includes(squash(m))).length,
      nums: nums.length, numsKept: nums.filter((x) => t.includes(x)).length, units: units.length, unitsKept: units.filter((u) => unitKept(u, t)).length }
  }
  const p7rows: any[] = []
  for (const c of PHASE7_DEV) {
    const r = await translate(c.text)
    const qwen = aRec.get(c.id)?.learning?.translation ?? null
    p7rows.push({ id: c.id, text: c.text, plamo: r.text, ms: r.ms, qwen, qwenMs: aRec.get(c.id)?.llmMs ?? null,
      plamoKeep: keep(c.text, r.text), qwenKeep: keep(c.text, qwen),
      plamoChinese: containsSimplifiedChineseCharacters(r.text), qwenChinese: qwen ? containsSimplifiedChineseCharacters(qwen) : false })
    process.stdout.write(`p7 ${c.id} ${r.ms}ms\n`)
  }
  const sum = (k: 'plamoKeep' | 'qwenKeep', a: string, b: string) => `${p7rows.reduce((s, r) => s + r[k][a], 0)}/${p7rows.reduce((s, r) => s + r[k][b], 0)}`
  summary.phase7dev = {
    mathKept: { plamo: sum('plamoKeep', 'mathKept', 'math'), qwenA: sum('qwenKeep', 'mathKept', 'math') },
    numbersKept: { plamo: sum('plamoKeep', 'numsKept', 'nums'), qwenA: sum('qwenKeep', 'numsKept', 'nums') },
    unitsKept: { plamo: sum('plamoKeep', 'unitsKept', 'units'), qwenA: sum('qwenKeep', 'unitsKept', 'units') },
    chinese: { plamo: p7rows.filter((r) => r.plamoChinese).length, qwenA: p7rows.filter((r) => r.qwenChinese).length },
    ms: { plamoP50: pct(p7rows.map((r) => r.ms), 0.5), plamoP95: pct(p7rows.map((r) => r.ms), 0.95) },
  }
  writeFileSync(`${out}/phase7-dev.json`, JSON.stringify(p7rows, null, 1))
  writeFileSync(`${out}/phase7-dev-review.md`, p7rows.map((r) => `### ${r.id}\n\n原文: ${r.text}\n\nA (Qwen): ${r.qwen}\n\nP (PLaMo): ${r.plamo}\n`).join('\n'))
}
writeFileSync(`${out}/${split}-summary.json`, JSON.stringify(summary, null, 1))
console.log(JSON.stringify(summary, null, 1))
