/**
 * Phase 3 — scores learning-run.ts records of several variants on the Phase 3 quality set and
 * writes one JSON summary + a per-case comparison.
 *
 * Vocabulary part of speech is compared with the PROVISIONAL AI annotation of cases-phase3.ts
 * (`pos`; no human verification). A displayed label is:
 *   - specific  : the exact fine-grained category (e.g. presentParticiple, verbPreposition);
 *   - compatible: a coarser label that does not contradict the annotation (e.g. "nounPhrase" for a
 *                 compound noun, "verb" for a participle);
 *   - contradiction: a label incompatible with the annotation (e.g. "noun" for a verb + preposition);
 *   - abstained : the variant reported the class as undetermined / uncertain (Phase 3B only).
 * Phase 2C / 3A labels are the LLM's own (名詞 / 動詞 / 形容詞 / 副詞 / 名詞句 / 動詞句 / 形容詞句 /
 * 副詞句 / その他); Phase 3B+ labels come from the parse (record.learning.vocabulary[].grammar).
 *
 * node --no-warnings benchmark/safety-eval/score-phase3.ts --out <summary.json> <name>=<file.jsonl> ...
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { PHASE3_CASES, type Phase3PosCategory } from './cases-phase3.ts'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const out = arg('out') ?? (() => { throw new Error('--out required') })()
const inputs = process.argv.slice(2).filter((a, i, all) => a.includes('=') && all[i - 1] !== '--out')
const read = (f: string) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.cache === 'cold' && r.inject === 'none')

const gold = new Map(PHASE3_CASES.map((c) => [c.id, c]))

const LLM_LABEL: Record<string, string> = { 名詞: 'noun', 動詞: 'verb', 形容詞: 'adjective', 副詞: 'adverb', 名詞句: 'nounPhrase', 動詞句: 'verbPhrase', 形容詞句: 'adjectivePhrase', 副詞句: 'adverbialPhrase', その他: 'other' }
const COMPATIBLE: Record<Phase3PosCategory, string[]> = {
  noun: ['noun', 'properNoun'],
  properNoun: ['properNoun', 'noun', 'compoundNoun', 'nounPhrase'],
  compoundNoun: ['compoundNoun', 'nounPhrase'],
  nounPhrase: ['nounPhrase', 'compoundNoun'],
  verb: ['verb', 'verbPhrase'],
  pastParticiple: ['pastParticiple', 'adjective', 'verb'],
  presentParticiple: ['presentParticiple', 'verb', 'adjective'],
  gerund: ['gerund', 'noun', 'verb'],
  infinitive: ['infinitive', 'baseVerb', 'verb'],
  adjective: ['adjective', 'pastParticiple', 'presentParticiple', 'participlePhrase', 'adjectivePhrase'],
  adverb: ['adverb'],
  verbPreposition: ['verbPreposition', 'phrasalVerb', 'verbPhrase'],
  phrasalVerb: ['phrasalVerb', 'verbPreposition', 'verbPhrase'],
  prepositionalPhrase: ['prepositionalPhrase', 'complexPreposition', 'adverbialPhrase'],
  participlePhrase: ['participlePhrase', 'verbPhrase', 'adjectivePhrase'],
  gerundPhrase: ['gerundPhrase', 'nounPhrase', 'verbPhrase'],
  math: ['math'],
}
const ABSTAIN = new Set(['undetermined', 'ingForm'])

/** Category of one displayed vocabulary item, plus whether the variant abstained. */
function categoryOf(v: any): { cat: string | null; abstained: boolean } {
  if (v.grammar) return { cat: v.grammar.category, abstained: v.grammar.uncertain === true || ABSTAIN.has(v.grammar.category) }
  return { cat: LLM_LABEL[v.pos] ?? null, abstained: false }
}

const SINGLE_WORD_CLASSES = new Set(['noun', 'verb', 'adjective', 'adverb', 'properNoun', 'pronoun', 'pastParticiple', 'presentParticiple', 'gerund', 'infinitive', 'baseVerb'])
/** simplified-Chinese-only characters (not used in Japanese) and Chinese grammar terms (短語 = 句) */
const CJK_ONLY = /[们这说为对时过还进动产经现发问种样关从头见长门间东车边亲语读应该]/
/** Chinese words that are not Japanese (短語 = 句, 整体 = 全体, 被動態 = 受動態, 植被 = 植生, 和 between Latin words = と) */
const CHINESE_TERMS = /短語|語法上|整体|被動|植被|[A-Za-z]s*和s*[A-Za-z]/
const p = (n: number, d: number) => (d === 0 ? null : Math.round((1000 * n) / d) / 10)
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.floor((s.length - 1) / 2)]!) }
const p95 = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(0.95 * (s.length - 1) + 0.5))]!) }

const summary: Record<string, any> = {}
const perCase: Record<string, Record<string, any>> = {}
for (const spec of inputs) {
  const [name, file] = spec.split('=') as [string, string]
  const rows = read(file)
  const s: any = {
    cases: rows.length,
    learningReady: 0, schemaInvalid: 0, translationPresent: 0, readingGuideReady: 0,
    leaks: 0, leakCases: [] as string[], mathUnits: 0, mathKept: 0, chineseLike: 0, nonJapanese: 0,
    pos: { judged: 0, specific: 0, compatible: 0, contradiction: 0, abstained: 0, contradictions: [] as string[] },
    multiwordSingleClass: 0, multiwordItems: 0, vocabularyItems: 0,
    pp: { cases: 0, wholeTarget: 0, wholeExplained: 0 },
    expressions: 0, functionOnlyExpressions: 0, readingSteps: 0, invalidTargetIds: 0,
    llmCalls: [] as number[], promptTokens: [] as number[], outputTokens: [] as number[], llmMs: [] as number[],
    learningMs: [] as number[], readingGuideMs: [] as number[], allDoneMs: [] as number[], syntaxMs: [] as number[],
    repairs: 0, callLabels: {} as Record<string, number>,
  }
  for (const r of rows) {
    const c = gold.get(r.id)
    const pc = (perCase[r.id] ??= {})
    const learning = r.learning ?? { status: 'absent', vocabulary: [] }
    if (learning.status === 'ready') s.learningReady++
    if (learning.schemaValid === false) s.schemaInvalid++
    if (learning.translation) s.translationPresent++
    if (r.readingGuide?.status === 'ready') s.readingGuideReady++
    if (r.leaks?.length) { s.leaks++; s.leakCases.push(`${r.id}:${r.leaks.join('+')}`) }
    for (const m of r.mathKept ?? []) { s.mathUnits++; if (m.kept) s.mathKept++ }
    const texts = [learning.translation ?? '', ...(learning.vocabulary ?? []).map((v: any) => v.meaning), ...(r.readingGuide?.steps ?? []).map((x: any) => x.guidance), ...(r.readingGuide?.expressions ?? []).flatMap((e: any) => [e.meaning, e.function])]
    if (texts.some((t: string) => CJK_ONLY.test(t ?? '') || CHINESE_TERMS.test(t ?? ''))) s.chineseLike++
    // a guidance / meaning that is an English sentence instead of Japanese
    if (texts.some((t: string) => (t ?? '').length > 20 && !/[぀-ヿ一-鿿]/.test(t ?? ''))) s.nonJapanese++
    // vocabulary part of speech
    const posRows: string[] = []
    for (const v of learning.vocabulary ?? []) {
      s.vocabularyItems++
      const { cat, abstained } = categoryOf(v)
      const multi = /\s/.test(v.word.trim())
      if (multi) { s.multiwordItems++; if (cat && SINGLE_WORD_CLASSES.has(cat) && !abstained) s.multiwordSingleClass++ }
      const g = c?.pos?.[v.word]
      if (!g) { posRows.push(`${v.word}:${v.pos ?? cat}`); continue }
      s.pos.judged++
      let verdict: string
      if (abstained) { s.pos.abstained++; verdict = 'abstained' }
      else if (cat === g) { s.pos.specific++; verdict = 'specific' }
      else if (cat && COMPATIBLE[g].includes(cat)) { s.pos.compatible++; verdict = 'compatible' }
      else { s.pos.contradiction++; verdict = 'CONTRADICTION'; s.pos.contradictions.push(`${r.id} "${v.word}" gold=${g} shown=${cat}`) }
      posRows.push(`${v.word}:${v.pos ?? cat}[${verdict}]`)
    }
    // prepositional-phrase whole-unit target
    if (c?.ppTarget) {
      s.pp.cases++
      const t = (r.readingGuide?.targets ?? []).find((x: any) => x.displayText === c.ppTarget)
      if (t) { s.pp.wholeTarget++; if ((r.readingGuide?.steps ?? []).some((x: any) => x.targetId === t.targetId)) s.pp.wholeExplained++ }
    }
    s.expressions += (r.readingGuide?.expressions ?? []).length
    s.functionOnlyExpressions += (r.readingGuide?.expressions ?? []).filter((e: any) => (e.examples ?? []).every((x: string) => /^(?:of|in|on|at|by|for|to|with|from|as|the|a|an|and|or|is|are|was|were|be|it|this|that)(?:\s+(?:of|in|on|at|by|for|to|with|from|as|the|a|an|and|or|is|are|was|were|be|it|this|that))*$/i.test(x.trim()))).length
    s.readingSteps += (r.readingGuide?.steps ?? []).length
    s.invalidTargetIds += (r.readingGuide?.invalidTargetIds ?? []).length
    s.llmCalls.push(r.llmCount); s.promptTokens.push(r.promptTokens); s.outputTokens.push(r.outputTokens); s.llmMs.push(r.llmMs)
    if (r.marks?.learningData !== undefined) s.learningMs.push(r.marks.learningData)
    if (r.marks?.readingGuide !== undefined) s.readingGuideMs.push(r.marks.readingGuide)
    if (r.marks?.allDone !== undefined) s.allDoneMs.push(r.marks.allDone)
    if (r.marks?.syntaxDisplay !== undefined) s.syntaxMs.push(r.marks.syntaxDisplay)
    for (const call of r.calls ?? []) { s.callLabels[call.label] = (s.callLabels[call.label] ?? 0) + 1; if (/repair/.test(call.label)) s.repairs++ }
    pc[name] = {
      translation: learning.translation, mathKept: r.mathKept, leaks: r.leaks, vocabulary: posRows,
      readingGuide: { targets: (r.readingGuide?.targets ?? []).map((t: any) => `${t.targetId}:${t.displayText}${t.syntax ? ` <${t.syntax.unit}${t.syntax.uncertain ? ', uncertain' : ''}>` : ''}`), steps: (r.readingGuide?.steps ?? []).map((x: any) => `${x.targetId}: ${x.guidance}`), expressions: (r.readingGuide?.expressions ?? []).map((e: any) => `${e.pattern} (${(e.examples ?? []).join(' / ')}): ${e.meaning}`) },
      syntax: r.syntax ? { state: r.syntax.state, kind: r.syntax.kind, patternText: r.syntax.patternText, tree: r.syntax.tree } : null,
      llm: { calls: r.llmCount, promptTokens: r.promptTokens, outputTokens: r.outputTokens, allDone: Math.round(r.marks?.allDone ?? -1) },
    }
  }
  summary[name] = {
    cases: s.cases,
    success: { learningReadyPct: p(s.learningReady, s.cases), schemaInvalid: s.schemaInvalid, translationPresentPct: p(s.translationPresent, s.cases), readingGuideReadyPct: p(s.readingGuideReady, s.cases), repairCalls: s.repairs },
    leaks: { cases: s.leaks, list: s.leakCases }, math: { units: s.mathUnits, kept: s.mathKept, keptPct: p(s.mathKept, s.mathUnits) }, chineseLikeCases: s.chineseLike, nonJapaneseCases: s.nonJapanese,
    vocabulary: { items: s.vocabularyItems, multiwordItems: s.multiwordItems, multiwordWithSingleWordClass: s.multiwordSingleClass, pos: { ...s.pos, contradictionPct: p(s.pos.contradiction, s.pos.judged), specificPct: p(s.pos.specific, s.pos.judged) } },
    readingGuide: { pp: s.pp, readingSteps: s.readingSteps, invalidTargetIds: s.invalidTargetIds, expressions: s.expressions, functionWordOnlyExpressions: s.functionOnlyExpressions },
    llm: {
      callsTotal: s.llmCalls.reduce((a: number, b: number) => a + b, 0), callsMedian: median(s.llmCalls),
      promptTokensTotal: s.promptTokens.reduce((a: number, b: number) => a + b, 0), outputTokensTotal: s.outputTokens.reduce((a: number, b: number) => a + b, 0),
      promptTokensMedian: median(s.promptTokens), outputTokensMedian: median(s.outputTokens),
      llmMsTotal: Math.round(s.llmMs.reduce((a: number, b: number) => a + b, 0)), llmMsMedian: median(s.llmMs), callLabels: s.callLabels,
    },
    timing: { syntax: { p50: median(s.syntaxMs), p95: p95(s.syntaxMs) }, learning: { p50: median(s.learningMs), p95: p95(s.learningMs) }, readingGuide: { p50: median(s.readingGuideMs), p95: p95(s.readingGuideMs) }, allDone: { p50: median(s.allDoneMs), p95: p95(s.allDoneMs) } },
  }
}
writeFileSync(out, JSON.stringify({ note: 'POS annotations are provisional AI (cases-phase3.ts), not human gold. Cold runs, one repetition per case.', summary, perCase }, null, 1))
for (const [name, x] of Object.entries(summary)) {
  console.log(`${name}: calls=${x.llm.callsTotal} tok=${x.llm.promptTokensTotal}/${x.llm.outputTokensTotal} llmMs=${x.llm.llmMsTotal} allDone p50=${x.timing.allDone.p50} learn p50=${x.timing.learning.p50} rg p50=${x.timing.readingGuide.p50} | ready=${x.success.learningReadyPct}% rg=${x.success.readingGuideReadyPct}% tr=${x.success.translationPresentPct}% | leaks=${x.leaks.cases} math=${x.math.kept}/${x.math.units} zh=${x.chineseLikeCases} en=${x.nonJapaneseCases} | pos judged=${x.vocabulary.pos.judged} spec=${x.vocabulary.pos.specific} compat=${x.vocabulary.pos.compatible} contra=${x.vocabulary.pos.contradiction} abst=${x.vocabulary.pos.abstained} multi1=${x.vocabulary.multiwordWithSingleWordClass}/${x.vocabulary.multiwordItems} | pp=${x.readingGuide.pp.wholeTarget}/${x.readingGuide.pp.cases} expl=${x.readingGuide.pp.wholeExplained} expr=${x.readingGuide.expressions} fnOnly=${x.readingGuide.functionWordOnlyExpressions}`)
}
