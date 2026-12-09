/**
 * Phase 7 — technical-term conditions A–D on the term set (cases-phase7-terms.ts), scored by the
 * criteria fixed in TERMS-CRITERIA.md. Runs the product's own learning-support call (vocabulary +
 * translation) with the product context, adding per condition:
 *   A: nothing (Phase 7)   B: termFirst   C: paper context (title + abstract opening)   D: B + C
 *   T: A + the translation model (PLaMo 3 Translate) through the product track (--src of
 *      phase7/plamo-translate; --translation-url, default the ollama-translate service)
 *
 * node --no-warnings benchmark/phase7-eval/term-run.ts --src <src> --split dev|final --conditions A,B,C,D
 *   --out <dir> [--model qwen2.5:7b-instruct]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { PHASE7_TERM_CASES, type TermCase, type TermExpectation } from '../safety-eval/cases-phase7-terms.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const src = arg('src')!, split = arg('split')!, out = arg('out')!
const conditions = (arg('conditions') ?? 'A,B,C,D').split(',')
const model = arg('model') ?? 'qwen2.5:7b-instruct'
process.env.VITE_PGT_STANZA_MODEL = 'accurate-dep'
mkdirSync(out, { recursive: true })

const imp = async (p: string) => import(pathToFileURL(`${src}/${p}`).href)
const { projectSentenceForGrammarAnalysis } = await imp('features/grammar/domain/grammarInputNormalization.ts')
const { projectSentenceForLearningSupport } = await imp('features/grammar/domain/llmInputProjection.ts')
const { buildCanonicalSyntax } = await imp('features/grammar/domain/syntax/buildCanonicalSyntax.ts')
const { projectCanonicalSyntaxToCoreSet } = await imp('features/grammar/domain/syntax/legacyProjection.ts')
const { projectPrimaryCore } = await imp('features/grammar/domain/sentenceCoreSet.ts')
const { vocabularyCandidates } = await imp('features/grammar/domain/vocabularyCandidates.ts')
const { learningSupportContextOf } = await imp('features/grammar/domain/learningSupportContext.ts')
const { analyzeLearningSupport } = await imp('features/grammar/domain/LearningSupportAnalyzer.ts')
const { OllamaProvider } = await imp('llm/providers/ollama/OllamaProvider.ts')
const provider = new OllamaProvider('http://127.0.0.1:11434')
// Condition T (phase7/plamo-translate src only): the product learning-support track with the translation
// model (PLaMo 3 Translate on the ollama-translate service), exactly as the app calls it.
const translationUrl = arg('translation-url') ?? 'http://127.0.0.1:11436'
const trackT = conditions.includes('T') ? await (async () => {
  const { analyzeLearningSupportTrack } = await imp('features/grammar/domain/learningSupportTrack.ts')
  const { PlamoTranslator } = await imp('llm/providers/ollama/PlamoTranslator.ts')
  const translator = new PlamoTranslator(translationUrl, 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M')
  return async (o: any) => {
    const outcome = await analyzeLearningSupportTrack({ ...o, translator })
    if (!outcome.success) throw new Error(outcome.error)
    return outcome.result
  }
})() : null

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
const matches = (text: string, patterns: readonly string[] = []) => patterns.some((p) => new RegExp(p).test(text))

/** The vocabulary item of a term: the longest item containing the term or contained in it. */
function itemOf(term: string, vocab: Array<{ word: string; contextualMeaning: string; kind: string }>) {
  const t = norm(term)
  const hits = vocab.filter((v) => norm(v.word).includes(t) || t.includes(norm(v.word)))
  return hits.sort((a, b) => b.word.length - a.word.length)[0] ?? null
}

function scoreTerm(e: TermExpectation, vocab: any[], translation: string | null) {
  const item = itemOf(e.term, vocab)
  const meaning = item?.contextualMeaning ?? ''
  const meaningOk = !!item && matches(meaning, e.accept) && !matches(meaning, e.reject)
  const tr = translation ?? ''
  const translationOk = matches(tr, e.accept) && !matches(tr, e.reject)
  return { term: e.term, technical: e.technical, offered: !!item, item: item?.word ?? null, kind: item?.kind ?? null, meaning, meaningOk, translationOk, recognized: item?.kind === 'technicalTerm' }
}

const parses = new Map<string, any>()
async function prepare(c: TermCase) {
  const analysis = projectSentenceForGrammarAnalysis(c.text)
  const llm = projectSentenceForLearningSupport(c.text)
  if (!parses.has(c.id)) {
    const res = await fetch('http://127.0.0.1:8010/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: analysis.text }) })
    parses.set(c.id, ((await res.json()) as { tokens: any[] }).tokens)
  }
  const tokens = parses.get(c.id)
  const csr = buildCanonicalSyntax(analysis.text, tokens, { projection: analysis })
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  const syntax = { analysisText: analysis.text, syntaxAuthority: { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }, coreSet, core: projectPrimaryCore(coreSet), stanzaTokens: tokens, syntax: csr }
  return { analysis, llm, syntax }
}

const cases = PHASE7_TERM_CASES.filter((c) => c.split === split)
const summary: Record<string, unknown> = {}
for (const cond of conditions) {
  const rows: any[] = []
  for (const c of cases) {
    const { analysis, llm, syntax } = await prepare(c)
    const candidates = vocabularyCandidates(syntax, analysis, llm)
    const base = learningSupportContextOf(syntax, analysis, llm, c.text)
    const withPaper = (cond === 'C' || cond === 'D') && c.context ? { ...base, paper: { title: c.context.title, abstract: c.context.abstract } } : base
    const t0 = performance.now()
    // a failed call (timeout, network) is a failed case: every term counts as not offered
    const r = await (cond === 'T' ? trackT!({ provider, model, sentence: llm.text, temperature: 0.1, candidates, context: base })
      : analyzeLearningSupport({ provider, model, sentence: llm.text, temperature: 0.1, candidates, context: withPaper, termFirst: cond === 'B' || cond === 'D' }))
      .catch((err: Error) => ({ analysis: { vocabulary: [], referenceTranslation: null, terms: null }, meta: { regenerated: false, schemaValid: false, error: String(err.message).slice(0, 120) } }))
    const ms = performance.now() - t0
    const vocab = r.analysis.vocabulary ?? []
    const translation = r.analysis.referenceTranslation
    const terms = c.terms.map((e) => scoreTerm(e, vocab, translation))
    const formulas = c.text.match(/(?<!\$)\$(?!\$)[^$]+\$(?!\$)/g) ?? []
    rows.push({ id: c.id, ms: Math.round(ms), regenerated: r.meta.regenerated, schemaValid: r.meta.schemaValid, translationSource: (r.meta as { translationSource?: string }).translationSource ?? null, translatedTermCount: (r.meta as { translatedTermCount?: number }).translatedTermCount ?? null, error: (r.meta as { error?: string }).error ?? null, translation, vocab, modelTerms: r.analysis.terms ?? null, terms, mathKept: formulas.length ? formulas.every((f: string) => (translation ?? '').includes(f)) : null })
    process.stdout.write(`${cond} ${c.id} ${Math.round(ms)}ms ${terms.map((t: any) => `${t.term}:${t.meaningOk ? 'ok' : 'NG'}`).join(' ')}\n`)
  }
  writeFileSync(`${out}/${split}-${cond}.json`, JSON.stringify(rows, null, 1))
  const all = rows.flatMap((r) => r.terms)
  const tech = all.filter((t: any) => t.technical), gen = all.filter((t: any) => !t.technical)
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
  const math = rows.filter((r) => r.mathKept !== null)
  summary[cond] = {
    technicalMeaning: `${tech.filter((t: any) => t.meaningOk).length}/${tech.length}`,
    technicalTranslation: `${tech.filter((t: any) => t.translationOk).length}/${tech.length}`,
    technicalConsistent: `${tech.filter((t: any) => t.meaningOk && t.translationOk).length}/${tech.length}`,
    recognition: `${tech.filter((t: any) => t.recognized).length}/${tech.length}`,
    falseTechnical: `${gen.filter((t: any) => t.recognized).length}/${gen.length}`,
    generalMeaning: `${gen.filter((t: any) => t.meaningOk).length}/${gen.length}`,
    notOffered: all.filter((t: any) => !t.offered).length,
    mathKept: `${math.filter((r) => r.mathKept).length}/${math.length}`,
    msP50: ms[Math.floor(ms.length / 2)], msP95: ms[Math.min(ms.length - 1, Math.round(0.95 * (ms.length - 1)))],
    repairs: rows.filter((r) => r.regenerated).length,
    failedCalls: rows.filter((r) => r.error).length,
  }
}
writeFileSync(`${out}/${split}-summary-${conditions.join('')}.json`, JSON.stringify(summary, null, 1))
console.log(JSON.stringify(summary, null, 1))
