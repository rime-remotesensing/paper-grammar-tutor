/**
 * Phase 3 — learning-support runner. For one variant and a case list it runs the variant's own
 * analysis flow headlessly (the same functions its panel calls) and appends one JSON line per
 * case with:
 *  - every LLM call: label, start/end (ms from the analysis start), ok, prompt / output tokens,
 *    Ollama prompt-eval / eval / load durations;
 *  - what the learning-support areas would show: vocabulary (word, part-of-speech label, meaning,
 *    token ids when the variant grounds them), reference translation, Reading Guide targets
 *    (+ syntax facts when the variant supplies them), reading notes, displayed expressions;
 *  - internal-notation leaks (MATH_EXPR / [EQUATION_n] / the display-equation surrogate wording
 *    when the source does not contain it) in every LLM free-text field;
 *  - the Basic Skeleton kind / pattern and the rendered Tree outline (syntax-regression guard).
 *
 * Variants (flow mirrored from each variant's App.tsx + AnalysisResultPanel.tsx):
 *   phase2c : grammar track (Qwen GrammarAnalysis chain) ‖ syntax track; ReadingGuide after the
 *             syntax track settles; legacy structure calls after ReadingGuide.
 *   phase3  : the Phase 3 product flow (any stage snapshot), detected from its modules:
 *             learning-support track ‖ syntax track; ReadingGuide after the syntax track settles
 *             (no legacy structure calls); vocabulary part of speech from the variant's own
 *             presentation function.
 *   phase3-combined : Phase 3D option B -- ONE LLM call for vocabulary + translation + reading
 *             notes + expressions (adapters/phase3-combined.ts), after the syntax track settles.
 *
 * Each case is run COLD (in-memory caches reset). Optional --warm 1 adds a WARM rerun.
 *
 * node --no-warnings benchmark/safety-eval/learning-run.ts --variant phase2c|phase3|phase3-combined
 *   --src <src> --ids a,b|--set quality --out <file.jsonl> [--warm 0|1] [--inject <fault>]
 * faults: learning-fail | rg-fail | learning-malformed
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PHASE3_QUALITY_IDS } from './cases-phase3.ts'
import { ALL_CASES } from './learning-run-cases.ts'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const variant = arg('variant') ?? (() => { throw new Error('--variant required') })()
const srcRoot = arg('src') ?? (() => { throw new Error('--src required') })()
const outFile = arg('out') ?? (() => { throw new Error('--out required') })()
const set = arg('set')
const ids = set === 'quality' ? PHASE3_QUALITY_IDS : set ? ALL_CASES.filter((c) => c.set === set).map((c) => c.id) : (arg('ids') ?? '').split(',').filter(Boolean)
const warm = (arg('warm') ?? '0') === '1'
const inject = arg('inject') ?? 'none'
const model = arg('model') ?? 'qwen2.5:7b-instruct'
const temperature = 0.1

const items = ids.map((id) => ALL_CASES.find((c) => c.id === id) ?? (() => { throw new Error(`unknown id ${id}`) })())

const m: Record<string, any> = {}
const ALWAYS = [
  'llm/providers/ollama/OllamaProvider.ts', 'llm/types.ts',
  'features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/equationRepresentationSelection.ts',
  'features/grammar/domain/analyzeSyntaxAuthority.ts', 'features/grammar/domain/syntaxDisplay.ts',
  'features/grammar/domain/syntax/syntaxView.ts', 'features/grammar/domain/sentenceCoreSet.ts',
  'features/grammar/domain/mathRunPresentation.ts',
  'features/grammar/domain/treeReadingTargets.ts', 'features/grammar/domain/readingGuideService.ts',
  'features/grammar/domain/vocabularyPresentation.ts', 'features/grammar/domain/expressionPresentation.ts',
  'features/grammar/domain/syntaxTrack.ts', 'features/grammar/domain/analysisSession.ts',
  'features/grammar/domain/analysisSessionController.ts',
]
const OPTIONAL = [
  'features/grammar/domain/grammarTrack.ts', 'features/grammar/domain/readingSupportOrchestrator.ts', 'features/grammar/domain/sentenceCoreRecovery.ts',
  'features/grammar/domain/whereClauseRelocation.ts', 'features/grammar/domain/predicateStructureService.ts',
  'features/grammar/domain/focusedRelativeLinkService.ts', 'features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts',
  // Phase 3 modules (present from the stage that introduced them)
  'features/grammar/domain/learningSupportTrack.ts', 'features/grammar/domain/learningSupportPresentation.ts',
  'features/grammar/domain/vocabularyGrammar.ts', 'features/grammar/domain/readingTargetSyntax.ts',
  'features/grammar/domain/llmInputProjection.ts', 'llm/abortableCache.ts',
  // used by the Phase 3D combined-call adapter
  'llm/prompts/learningSupportPrompt.ts', 'llm/prompts/readingGuidePrompt.ts', 'features/grammar/schemas/learningSupport.jsonSchema.ts',
  'features/grammar/schemas/readingGuide.jsonSchema.ts', 'features/grammar/schemas/learningSupport.schema.ts', 'features/grammar/schemas/readingGuide.schema.ts',
  'features/grammar/domain/readingGuideGrounding.ts', 'utils/jsonExtract.ts', 'utils/textNormalize.ts', 'features/grammar/domain/equationPlaceholder.ts',
]
for (const rel of ALWAYS) Object.assign(m, await import(pathToFileURL(path.resolve(srcRoot, rel)).href))
for (const rel of OPTIONAL) { try { Object.assign(m, await import(pathToFileURL(path.resolve(srcRoot, rel)).href)) } catch { /* not in this variant */ } }

// ---- clock and LLM instrumentation ---------------------------------------------------------
let t0 = 0
const now = () => performance.now() - t0
const base = new m.OllamaProvider('http://127.0.0.1:11434')
// Phase 7: PGT_TRANSLATION_URL set = the translation model (PLaMo 3 Translate) beside Qwen, as App.tsx
// wires it (phase7/plamo-translate src only)
const translator = process.env.PGT_TRANSLATION_URL
  ? new (await import(pathToFileURL(path.resolve(srcRoot, 'llm/providers/ollama/PlamoTranslator.ts')).href)).PlamoTranslator(process.env.PGT_TRANSLATION_URL, 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M')
  : null
type Call = { raw?: string; label: string; start: number; end: number; ok: boolean; promptTokens: number | null; outputTokens: number | null; promptEvalMs: number | null; evalMs: number | null; loadMs: number | null; error?: string }
let calls: Call[] = []
const isLearningCall = (label: string) => /^(grammar-analysis|learning-support|combined-learning)/.test(label)
const isReadingGuideCall = (label: string) => /^reading-guide/.test(label)
export const provider = {
  healthCheck: () => base.healthCheck(),
  listModels: () => base.listModels(),
  async generateStructured(req: any) {
    const start = now()
    const label = req.callLabel ?? 'unlabelled'
    try {
      if (inject === 'learning-fail' && isLearningCall(label)) throw new m.LLMProviderError('injected: learning-support failure')
      if (inject === 'rg-fail' && isReadingGuideCall(label)) throw new m.LLMProviderError('injected: ReadingGuide failure')
      const r = await base.generateStructured(req)
      const rawText = inject === 'learning-malformed' && isLearningCall(label) ? '{"vocabulary": [' : r.rawText
      calls.push({ label, start, end: now(), ok: true, promptTokens: r.promptTokens ?? null, outputTokens: r.outputTokens ?? null, promptEvalMs: r.promptEvalDurationMs ?? null, evalMs: r.evalDurationMs ?? null, loadMs: r.loadDurationMs ?? null, ...(process.env.PGT_RECORD_RAW ? { raw: String(r.rawText).slice(0, 6000) } : {}) })
      return { ...r, rawText }
    } catch (e) {
      calls.push({ label, start, end: now(), ok: false, promptTokens: null, outputTokens: null, promptEvalMs: null, evalMs: null, loadMs: null, error: String((e as Error).message).slice(0, 200) })
      throw e
    }
  },
}

function resetCaches() {
  for (const fn of ['resetSentenceAnalysisCache', 'resetSyntaxAuthorityCache', 'resetSyntaxTrackCache', 'resetGrammarTrackCache', 'resetLearningSupportCache', 'resetReadingGuideCache', 'resetPredicateStructureCache', 'resetFocusedRelativeLinkCache']) m[fn]?.()
}

const EMPTY_CORE_SET = { subject: null, subjectHead: null, predicateCores: [] }
const FAILED_SYNTAX = { source: 'unavailable', status: 'service-unavailable', unavailableReason: 'syntax track error', rejectedElements: [] }

function treeOutline(nodes: any[], depth = 0): string[] {
  return nodes.flatMap((n) => [`${'  '.repeat(depth)}${n.role}:${n.text}`, ...treeOutline(n.children ?? [], depth + 1)])
}

/** Skeleton + Tree exactly as the panel builds them. */
function buildSyntaxDisplay(state: any, sourceText: string) {
  const v = state.syntax.value
  const analysisText = v?.analysisText ?? state.projection.text
  const syntaxAuthority = v?.syntaxAuthority ?? FAILED_SYNTAX
  const coreSet = v?.coreSet ?? EMPTY_CORE_SET
  const core = v?.core ?? m.projectPrimaryCore(EMPTY_CORE_SET)
  const shown = m.buildDisplayedStructureTree(analysisText, syntaxAuthority, v?.stanzaTokens ?? null, state.projection, v?.syntax ?? null, coreSet)
  const view = m.buildSyntaxView({ syntaxAuthority, syntax: v?.syntax ?? null, core, coreSet, coreUncertain: false, projection: state.projection, sourceText, treeNotices: [] })
  const tree = view.state === 'structure' ? m.restoreMathRunsInStructureTree(shown.nodes, state.projection, sourceText) : []
  return { view, tree, analysisText, core, syntaxAuthority }
}

const LEAK_PATTERNS: Array<[string, RegExp]> = [['MATH_EXPR', /MATH_EXPR/], ['EQUATION', /\[?EQUATION(?:_\d+)?\]?/], ['surrogate', /\bthe formula\b/i]]
function leaksIn(text: string | null | undefined, sourceText: string): string[] {
  if (!text) return []
  return LEAK_PATTERNS.filter(([name, re]) => re.test(text) && !(name === 'surrogate' && /\bformula\b/i.test(sourceText)) && !(name === 'MATH_EXPR' && sourceText.includes('MATH_EXPR'))).map(([name]) => name)
}

/** Source math units: relational/assignment math runs (product detection) and display-equation placeholders. */
function mathUnitsOf(sourceText: string): string[] {
  const units: string[] = []
  const p = m.projectSentenceForGrammarAnalysis(sourceText)
  for (const r of p.syntheticRunSourceRanges ?? []) if ((r.kind ?? 'math-run') === 'math-run') units.push(sourceText.slice(r.sourceStart, r.sourceEnd))
  for (const x of sourceText.matchAll(/\[式\s*(?:\(\d{1,3}\))?\]/g)) units.push(x[0])
  return units
}
/** A math unit is kept when every symbol/number token of it appears in the translation (a display
 * placeholder: its equation number in a 式 reference). */
function mathKeptIn(unit: string, translation: string): boolean {
  const eq = /^\[式\s*(?:\((\d{1,3})\))?\]$/.exec(unit)
  if (eq) return eq[1] ? new RegExp(`式\\s*[(（]\\s*${eq[1]}\\s*[)）]`).test(translation) : /式/.test(translation)
  const parts = unit.split(/[\s=<>≤≥+\-*/^,()]+/).filter((x) => x.length > 0)
  return parts.every((x) => translation.includes(x))
}

async function run(sourceText: string) {
  const out: any = { marks: {}, shown: {} }
  let state: any = null
  let readingSupport: Promise<void> | null = null
  const isPhase3 = typeof m.analyzeLearningSupportTrack === 'function'
  const dispatch = (action: any) => {
    state = m.reduceAnalysisSession(state, action)
    if (action.type === 'projected') out.marks.projections = now()
    if (action.type === 'grammarSettled') {
      out.marks.learningData = now()
      out.learningStatus = state.grammar.status
      if (state.grammar.status === 'error') out.learningError = state.grammar.error
    }
    if (action.type === 'syntaxSettled') {
      const d = buildSyntaxDisplay(state, sourceText)
      out.marks.syntaxDisplay = now()
      out.syntax = { state: state.syntax.status === 'error' ? 'syntax-error' : d.view.state, kind: d.view.kind ?? null, patternText: d.view.clause?.patternText ?? null, tree: treeOutline(d.tree) }
      out.display = d
      readingSupport = (async () => {
        if (variant === 'phase3-combined') { await combinedFlow(out, state, d, sourceText); return }
        await readingGuideFlow(out, state, d, sourceText, isPhase3)
        if (!isPhase3 && m.usesLegacyStructureCalls && d.syntaxAuthority.source === 'stanza' && m.usesLegacyStructureCalls(d.syntaxAuthority, !m.isSentenceCoreFailure(d.core))) {
          const { structure, relativeLink } = m.startReadingSupport({ provider, model, originalText: d.analysisText, sentenceCore: d.core, temperature })
          try { const o = await structure; if (o.success) await m.applyFocusedWhereClauseRepair({ provider, model, temperature, sentence: d.analysisText, sentenceCore: d.core, structure: o.structure }) } catch { /* not displayed */ }
          if (relativeLink) { try { await relativeLink } catch { /* not displayed */ } }
          out.marks.legacyDone = now()
        }
      })()
    }
  }
  const deps = variant === 'phase3-combined'
    ? { selectProjections: m.selectGrammarAnalysisProjections, analyzeSyntax: m.analyzeSyntaxTrack, analyzeGrammar: async () => ({ success: false, error: 'not used (combined call)' }), now }
    : isPhase3
      ? { selectProjections: m.selectGrammarAnalysisProjections, analyzeSyntax: m.analyzeSyntaxTrack, analyzeGrammar: translator ? (o: any) => m.analyzeLearningSupportTrack({ ...o, translator }) : m.analyzeLearningSupportTrack, now }
      : { selectProjections: m.selectGrammarAnalysisProjections, analyzeSyntax: m.analyzeSyntaxTrack, analyzeGrammar: m.analyzeGrammarTrack, now }
  await m.runAnalysisSession({ requestId: 1, sourceText, provider, model, temperature, dispatch, isCurrent: () => true, deps })
  if (readingSupport) await readingSupport
  out.marks.allDone = now()
  if (variant !== 'phase3-combined') out.learning = presentLearning(state, out.display, sourceText, isPhase3)
  delete out.display
  return out
}

/** Vocabulary + translation as the variant's panel shows them. */
function presentLearning(state: any, d: any, sourceText: string, isPhase3: boolean) {
  if (state.grammar.status !== 'ready') return { status: state.grammar.status, vocabulary: [], translation: null }
  const g = state.grammar.value
  if (isPhase3 && typeof m.presentVocabulary === 'function') {
    const vocabulary = m.presentVocabulary({ learning: g, session: state, syntaxValue: state.syntax.status === 'ready' ? state.syntax.value : null, sourceText })
    return {
      status: 'ready', schemaValid: g.meta?.schemaValid ?? null,
      vocabulary: vocabulary.map((v: any) => ({ word: v.word, pos: v.partOfSpeechLabel ?? v.pos ?? null, meaning: v.contextualMeaning, tokenIds: v.grammar?.tokenIds ?? null, grammar: v.grammar ?? null })),
      translation: g.analysis.referenceTranslation,
    }
  }
  const grounded = m.groundVocabularyForDisplay(g.analysis.vocabulary, g.analysis.normalizedText, state.projection, sourceText)
  return {
    status: 'ready', schemaValid: g.meta?.schemaValid ?? null,
    vocabulary: grounded.map((v: any) => ({ word: v.word, pos: m.vocabularyPartOfSpeechLabel(v.partOfSpeech), meaning: v.contextualMeaning, tokenIds: null, grammar: null })),
    translation: g.analysis.referenceTranslation,
  }
}

async function readingGuideFlow(out: any, state: any, d: any, sourceText: string, isPhase3: boolean) {
  const targets = isPhase3 && typeof m.deriveReadingGuideRequest === 'function'
    ? null
    : m.deriveTreeReadingTargets(d.tree, d.analysisText, state.projection, sourceText)
  try {
    let outcome: any, shownTargets: any[], rgProjection: any
    if (isPhase3 && typeof m.deriveReadingGuideRequest === 'function') {
      const request = m.deriveReadingGuideRequest({ session: state, tree: d.tree, sourceText })
      shownTargets = request.targets
      rgProjection = request.projection
      outcome = await m.getReadingGuide({ provider, model, temperature, ...request.params })
    } else {
      shownTargets = targets!
      rgProjection = state.readingGuideProjection
      outcome = await m.getReadingGuide({ provider, model, originalText: state.readingGuideProjection.text, sentenceCore: d.core, targets: shownTargets, temperature })
    }
    out.marks.readingGuide = now()
    out.readingGuide = {
      status: outcome.success ? 'ready' : 'error',
      targets: shownTargets.map((t: any) => ({ targetId: t.targetId, role: t.role, displayText: t.displayText, syntax: t.syntax ?? null, componentNodeKeys: t.componentNodeKeys ?? null })),
      steps: outcome.success ? outcome.readingGuide.readingSteps : [],
      rawExpressions: outcome.success ? outcome.readingGuide.expressions.map((e: any) => ({ text: e.text, pattern: e.pattern })) : [],
      expressions: outcome.success ? (m.prepareExpressionsForDisplay(m.filterExpressionsByParse ? m.filterExpressionsByParse(outcome.readingGuide.expressions, rgProjection, state.projection, state.syntax.status === 'ready' ? state.syntax.value : null) : outcome.readingGuide.expressions, undefined, rgProjection, sourceText) as any[]) : [],
      invalidTargetIds: outcome.success ? outcome.invalidTargetIds : [],
      error: outcome.success ? null : outcome.error,
    }
  } catch (e) {
    out.marks.readingGuide = now()
    out.readingGuide = { status: 'error', error: String((e as Error).message), targets: [], steps: [], expressions: [] }
  }
}

let combinedAdapter: any = null
async function combinedFlow(out: any, state: any, d: any, sourceText: string) {
  combinedAdapter ??= await import('./adapters/phase3-combined.ts')
  const r = await combinedAdapter.runCombined({ m, provider, model, temperature, state, tree: d.tree, sourceText })
  out.marks.learningData = now()
  out.marks.readingGuide = out.marks.learningData
  out.learning = r.learning
  out.readingGuide = r.readingGuide
}

mkdirSync(path.dirname(outFile), { recursive: true })
for (const item of items) {
  for (const cache of warm ? ['cold', 'warm'] : ['cold']) {
    if (cache === 'cold') resetCaches()
    calls = []
    t0 = performance.now()
    const sourceText = m.trimSentenceForAnalysis(item.text)
    let rec: any
    try { rec = await run(sourceText) } catch (e) { rec = { thrown: String((e as Error).stack ?? e).slice(0, 600), marks: {} } }
    const free: string[] = [
      rec.learning?.translation ?? '',
      ...(rec.learning?.vocabulary ?? []).map((v: any) => v.meaning),
      ...(rec.readingGuide?.steps ?? []).map((s: any) => s.guidance),
      ...(rec.readingGuide?.expressions ?? []).flatMap((e: any) => [e.meaning, e.function, ...(e.examples ?? [])]),
    ]
    const leaks = [...new Set(free.flatMap((t) => leaksIn(t, sourceText)))]
    // mathematics kept in the reference translation: every source math run / display-equation placeholder
    const mathUnits = mathUnitsOf(sourceText)
    const tr = rec.learning?.translation ?? null
    const mathKept = tr === null ? null : mathUnits.map((u) => ({ unit: u, kept: mathKeptIn(u, tr) }))
    const line = {
      variant, srcId: path.basename(path.resolve(srcRoot, '..')).replace(/^pgt-(wt-)?/, '') + '/src', inject, cache, id: item.id, set: item.set, text: sourceText,
      marks: rec.marks, syntax: rec.syntax ?? null, learning: rec.learning ?? null, readingGuide: rec.readingGuide ?? null,
      learningStatus: rec.learningStatus ?? null, learningError: rec.learningError ?? null, thrown: rec.thrown ?? null,
      leaks, mathKept, calls, llmCount: calls.length,
      promptTokens: calls.reduce((s, c) => s + (c.promptTokens ?? 0), 0), outputTokens: calls.reduce((s, c) => s + (c.outputTokens ?? 0), 0),
      llmMs: calls.reduce((s, c) => s + (c.end - c.start), 0),
    }
    appendFileSync(outFile, JSON.stringify(line) + '\n')
    console.log(`${variant} ${cache} ${item.id} syntax=${Math.round(rec.marks.syntaxDisplay ?? -1)} learn=${Math.round(rec.marks.learningData ?? -1)} rg=${Math.round(rec.marks.readingGuide ?? -1)} all=${Math.round(rec.marks.allDone ?? -1)} llm=${calls.length} tok=${line.promptTokens}/${line.outputTokens} leaks=${leaks.join(',')}${rec.thrown ? ' THROWN ' + rec.thrown.slice(0, 160) : ''}`)
  }
}
