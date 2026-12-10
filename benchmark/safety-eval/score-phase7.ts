/**
 * Phase 7 — scores learning-support runs (learning-run.ts records) on the Phase 7 sets and the
 * Phase 3 quality set, and writes a side-by-side review of two runs.
 *
 * Automatic checks (provisional; no human gold):
 *  - expectations of cases-phase7.ts: expressions offered, vocabulary meaning must / must-not
 *    patterns, compounds kept whole, part-of-speech label of a word;
 *  - grounding: vocabulary items whose span does not match the parse's word boundaries;
 *  - reading notes per target; expressions per case; cases with none;
 *  - translation present, mathematics kept, internal-notation leaks, simplified-Chinese characters;
 *  - LLM time and tokens.
 *
 * node --no-warnings benchmark/safety-eval/score-phase7.ts --runs base=a.jsonl,new=b.jsonl --out summary.json [--review review.md]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadPhase7Cases } from './local-cases.ts'

const { PHASE7_CASES } = await loadPhase7Cases()
// the same detector for every run (the product's list); --judge-src points at another src, default: this checkout's
const judgeSrc = process.argv.includes('--judge-src') ? process.argv[process.argv.indexOf('--judge-src') + 1]! : fileURLToPath(new URL('../../web/src', import.meta.url))
const { containsSimplifiedChineseCharacters } = await import(pathToFileURL(path.join(judgeSrc, 'features/grammar/domain/japaneseLanguagePurity.ts')).href)

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const runs = arg('runs')!.split(',').map((x) => { const [name, file] = x.split('='); return { name: name!, file: file! } })
const out = arg('out')!
const reviewFile = arg('review')

const expectOf = new Map(PHASE7_CASES.map((c) => [c.id, c.expect ?? {}]))
const load = (f: string) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
const pct = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))] }
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

function score(records: any[]) {
  const r = {
    cases: records.length, learningReady: 0, rgReady: 0, translation: 0,
    vocabItems: 0, multiword: 0, boundaryMismatch: 0,
    expectExpr: { hit: 0, total: 0, missed: [] as string[] },
    expectVocab: { hit: 0, total: 0, missed: [] as string[] },
    expectCompound: { hit: 0, total: 0, missed: [] as string[] },
    expectPos: { hit: 0, total: 0, missed: [] as string[] },
    targets: 0, notes: 0, expressions: 0, casesNoExpression: 0,
    leaks: 0, chinese: 0, mathCases: 0, mathKept: 0,
    learnMs: [] as number[], rgMs: [] as number[], allMs: [] as number[], promptTokens: [] as number[], outputTokens: [] as number[],
  }
  for (const c of records) {
    const vocab: any[] = c.learning?.vocabulary ?? []
    const steps: Record<string, string> | any[] = c.readingGuide?.steps ?? {}
    const stepList: any[] = Array.isArray(steps) ? steps : Object.values(steps)
    const notes = stepList.filter((s: any) => (typeof s === 'string' ? s : s?.guidance ?? '').trim()).length
    void (Array.isArray(steps) ? 0 : 0)
    const exprs: any[] = c.readingGuide?.expressions ?? []
    const exprTexts = exprs.flatMap((e) => [...(e.examples ?? []), e.text ?? '', e.pattern ?? '']).map(norm)
    if (c.learning?.status === 'ready') r.learningReady++
    if (c.readingGuide?.status === 'ready') r.rgReady++
    if (c.learning?.translation) r.translation++
    r.vocabItems += vocab.length
    r.multiword += vocab.filter((v) => /\s/.test(v.word.trim())).length
    r.boundaryMismatch += vocab.filter((v) => (v.grammar?.reasons ?? []).some((x: string) => x.includes('区切り'))).length
    r.targets += (c.readingGuide?.targets ?? []).length
    r.notes += notes
    r.expressions += exprs.length
    if (exprs.length === 0) r.casesNoExpression++
    if ((c.leaks ?? []).length) r.leaks++
    const freeText = [c.learning?.translation ?? '', ...vocab.map((v) => v.meaning ?? ''), ...stepList.map((s: any) => (typeof s === 'string' ? s : s?.guidance ?? '')), ...exprs.map((e) => `${e.meaning} ${e.function}`)].join(' ')
    if (containsSimplifiedChineseCharacters(freeText)) r.chinese++
    if (Array.isArray(c.mathKept) && c.mathKept.length > 0) { r.mathCases++; if (c.mathKept.every((m: any) => m.kept)) r.mathKept++ }
    if (c.marks?.learningData != null) r.learnMs.push(c.marks.learningData)
    if (c.marks?.readingGuide != null) r.rgMs.push(c.marks.readingGuide)
    if (c.marks?.allDone != null) r.allMs.push(c.marks.allDone)
    if (c.promptTokens != null) r.promptTokens.push(c.promptTokens)
    if (c.outputTokens != null) r.outputTokens.push(c.outputTokens)

    const ex = expectOf.get(c.id)
    if (!ex) continue
    for (const e of ex.expressions ?? []) {
      r.expectExpr.total++
      if (exprTexts.some((t) => t.includes(norm(e)))) r.expectExpr.hit++
      else r.expectExpr.missed.push(`${c.id}: ${e}`)
    }
    for (const v of ex.vocab ?? []) {
      r.expectVocab.total++
      const item = vocab.find((x) => norm(x.word) === norm(v.word)) ?? vocab.find((x) => norm(x.word).split(/[\s-]/).includes(norm(v.word)))
      const ok = item && (!v.must || new RegExp(v.must).test(item.meaning ?? '')) && (!v.mustNot || !new RegExp(v.mustNot).test(item.meaning ?? ''))
      // an item that is not offered at all is not counted as a wrong meaning, but as missing
      if (ok) r.expectVocab.hit++
      else r.expectVocab.missed.push(`${c.id}: ${v.word} -> ${item ? item.meaning : '(not offered)'}`)
    }
    for (const w of ex.compounds ?? []) {
      r.expectCompound.total++
      const whole = vocab.some((x) => norm(x.word).includes(norm(w)))
      const parts = norm(w).split(/[\s-]+/)
      const split = vocab.some((x) => parts.includes(norm(x.word)) && norm(x.word) !== norm(w))
      if (whole && !split) r.expectCompound.hit++
      else r.expectCompound.missed.push(`${c.id}: ${w}${split ? ' (split)' : ' (absent)'}`)
    }
    for (const p of ex.pos ?? []) {
      r.expectPos.total++
      const item = vocab.find((x) => norm(x.word) === norm(p.word))
      if (item && (item.pos ?? '').startsWith(p.label)) r.expectPos.hit++
      else r.expectPos.missed.push(`${c.id}: ${p.word} -> ${item ? item.pos : '(not offered)'}`)
    }
  }
  const t = (xs: number[]) => ({ p50: pct(xs, 0.5), p95: pct(xs, 0.95) })
  return { ...r, learnMs: t(r.learnMs), rgMs: t(r.rgMs), allMs: t(r.allMs), promptTokens: t(r.promptTokens), outputTokens: t(r.outputTokens) }
}

const loaded = runs.map((x) => ({ ...x, records: load(x.file) }))
const summary = Object.fromEntries(loaded.map((x) => [x.name, score(x.records)]))
writeFileSync(out, JSON.stringify(summary, null, 1))
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary).map(([k, v]: any) => [k, {
  cases: v.cases, expr: `${v.expectExpr.hit}/${v.expectExpr.total}`, vocab: `${v.expectVocab.hit}/${v.expectVocab.total}`, compound: `${v.expectCompound.hit}/${v.expectCompound.total}`, pos: `${v.expectPos.hit}/${v.expectPos.total}`,
  notes: `${v.notes}/${v.targets}`, expressions: v.expressions, noExpr: v.casesNoExpression, mismatch: v.boundaryMismatch, leaks: v.leaks, chinese: v.chinese, math: `${v.mathKept}/${v.mathCases}`,
  allMs: v.allMs, promptTok: v.promptTokens,
}])), null, 1))

if (reviewFile) {
  const [a, b] = loaded
  const lines: string[] = [`# Review: ${a!.name} vs ${b!.name}`, '']
  for (const ca of a!.records) {
    const cb = b!.records.find((x: any) => x.id === ca.id)
    if (!cb) continue
    lines.push(`## ${ca.id}`, '', `> ${ca.text}`, '')
    for (const [name, c] of [[a!.name, ca], [b!.name, cb]] as const) {
      const steps = c.readingGuide?.steps ?? {}
      lines.push(`**${name}** 訳: ${c.learning?.translation ?? '(なし)'}`, '')
      lines.push(`語彙: ${(c.learning?.vocabulary ?? []).map((v: any) => `${v.word}〔${v.pos}〕${v.meaning}`).join(' / ')}`, '')
      lines.push(`表現: ${(c.readingGuide?.expressions ?? []).map((e: any) => `${(e.examples ?? [])[0] ?? e.text}（${e.pattern}: ${e.meaning}）`).join(' / ') || '(なし)'}`, '')
      const targets = c.readingGuide?.targets ?? []
      for (const t of targets) {
        const note = (Object.values(steps) as any[]).find((s: any) => s?.targetId === t.targetId)?.guidance ?? (typeof steps[t.targetId] === 'string' ? steps[t.targetId] : undefined)
        if (note) lines.push(`- 読み方 [${t.displayText}] ${note}`)
      }
      lines.push('')
    }
  }
  writeFileSync(reviewFile, lines.join('\n'))
}
