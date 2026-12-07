/**
 * Phase 2C — per-stage DATA timeline of one analysis, for the Phase 2B flow and the Phase 2C flow,
 * using each variant's OWN functions (no rendering; browser paint times are measured separately by
 * browser-timeline.ts). Optional fault injection for the failure tests.
 *
 * Flows mirrored (App.tsx + AnalysisResultPanel.tsx of each variant):
 *   phase2b: projections -> analyzeSentenceWithSyntaxAuthority (Qwen chain ‖ Stanza, Promise.all)
 *            -> Basic Skeleton / Tree / vocabulary / translation all appear at once
 *            -> [legacy PredicateStructure ‖ relative-link] -> where-clause repair -> ReadingGuide
 *   phase2c: projections -> { grammar track (Qwen) ‖ syntax track (Stanza -> CSR) }
 *            -> Skeleton / Tree when the syntax track settles -> ReadingGuide -> legacy calls;
 *            vocabulary / translation when the grammar track settles
 *
 * Per run it records (ms from the analysis start): Stanza HTTP calls, projections, syntax data
 * ready (skeleton + Tree built), grammar data ready (vocabulary + translation), ReadingGuide
 * ready, all done; every LLM call (label, start, end, ok); the CSR build+validation time
 * (recomputed once on the parse); what each area would show (ok / error / absent).
 *
 * Each id is run COLD (all in-memory caches reset) then, in the same process, WARM (caches kept).
 *
 * node --no-warnings benchmark/safety-eval/timeline-run.ts --variant phase2b|phase2c --src <src>
 *   --set all+phase2a+phase2b --ids a,b --out <file.jsonl> [--inject <fault>] [--warm 0|1]
 * faults: qwen-delay=<ms> | qwen-timeout | qwen-throw | stanza-fail | rg-fail | translation-null
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES } from './cases.ts'
import { PHASE2A_CASES } from './cases-phase2a.ts'
import { PHASE2B_CASES } from './cases-phase2b.ts'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const variant = arg('variant') ?? (() => { throw new Error('--variant required') })()
const srcRoot = arg('src') ?? (() => { throw new Error('--src required') })()
const outFile = arg('out') ?? (() => { throw new Error('--out required') })()
const ids = (arg('ids') ?? '').split(',').filter(Boolean)
const inject = arg('inject') ?? 'none'
const warm = (arg('warm') ?? '1') === '1'
const model = arg('model') ?? 'qwen2.5:7b-instruct'
const temperature = 0.1

const ALL = [
  ...[...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => ({ id: c.id, set: 'corpus96', text: c.text })),
  ...SAFETY_EVAL_CASES.map((c) => ({ id: c.id, set: 'candidates', text: c.text })),
  ...PHASE2A_CASES.map((c) => ({ id: c.id, set: 'phase2a', text: c.text })),
  ...PHASE2B_CASES.map((c) => ({ id: c.id, set: 'phase2b', text: c.text })),
]
const items = ids.map((id) => ALL.find((c) => c.id === id) ?? (() => { throw new Error(`unknown id ${id}`) })())

const m: Record<string, any> = {}
const MODULES = [
  'llm/providers/ollama/OllamaProvider.ts',
  'llm/types.ts',
  'features/grammar/domain/grammarInputNormalization.ts',
  'features/grammar/domain/equationRepresentationSelection.ts',
  'features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts',
  'features/grammar/domain/analyzeSyntaxAuthority.ts',
  'features/grammar/domain/equationPlaceholder.ts',
  'features/grammar/domain/syntaxDisplay.ts',
  'features/grammar/domain/syntax/syntaxView.ts',
  'features/grammar/domain/syntax/buildCanonicalSyntax.ts',
  'features/grammar/domain/syntax/legacyProjection.ts',
  'features/grammar/domain/syntaxGrounding.ts',
  'features/grammar/domain/sentenceCoreSet.ts',
  'features/grammar/domain/sentenceCoreRecovery.ts',
  'features/grammar/domain/mathRunPresentation.ts',
  'features/grammar/domain/treeReadingTargets.ts',
  'features/grammar/domain/readingGuideService.ts',
  'features/grammar/domain/readingSupportOrchestrator.ts',
  'features/grammar/domain/whereClauseRelocation.ts',
  'features/grammar/domain/predicateStructureService.ts',
  'features/grammar/domain/focusedRelativeLinkService.ts',
  'features/grammar/domain/vocabularyPresentation.ts',
]
const OPTIONAL = ['features/grammar/domain/syntaxTrack.ts', 'features/grammar/domain/grammarTrack.ts', 'features/grammar/domain/analysisSession.ts', 'features/grammar/domain/analysisSessionController.ts']
for (const rel of MODULES) Object.assign(m, await import(pathToFileURL(path.resolve(srcRoot, rel)).href))
for (const rel of OPTIONAL) { try { Object.assign(m, await import(pathToFileURL(path.resolve(srcRoot, rel)).href)) } catch { /* not in this variant */ } }
if (variant === 'phase2c' && !m.runAnalysisSession) throw new Error('phase2c variant needs analysisSessionController.ts')

// ---- clock, Stanza instrumentation and fault injection ------------------------------------
let t0 = 0
const now = () => performance.now() - t0
let stanzaCalls: Array<{ start: number; end: number; ok: boolean }> = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.includes(':8010/analyze')) return realFetch(input, init)
  const start = now()
  if (inject === 'stanza-fail') { stanzaCalls.push({ start, end: now(), ok: false }); throw new TypeError('injected: Stanza unreachable') }
  try {
    const res = await realFetch(input, init)
    stanzaCalls.push({ start, end: now(), ok: res.ok })
    return res
  } catch (e) { stanzaCalls.push({ start, end: now(), ok: false }); throw e }
}) as typeof fetch

const base = new m.OllamaProvider('http://127.0.0.1:11434')
let llmCalls: Array<{ label: string; start: number; end: number; ok: boolean }> = []
const isGrammarCall = (label: string) => /^grammar-analysis/.test(label ?? '')
const isReadingGuideCall = (label: string) => /reading-?guide/i.test(label ?? '')
const provider = {
  healthCheck: () => base.healthCheck(),
  listModels: () => base.listModels(),
  async generateStructured(req: any) {
    const start = now()
    const label = req.callLabel ?? 'unlabelled'
    try {
      if (isGrammarCall(label)) {
        const delay = /^qwen-delay=(\d+)$/.exec(inject)
        if (delay) await new Promise((r) => setTimeout(r, Number(delay[1])))
        if (inject === 'qwen-timeout') throw new m.LLMProviderError('Ollama did not respond in time (timeout)')
        if (inject === 'qwen-throw') throw new Error('injected: unexpected exception')
      }
      if (inject === 'rg-fail' && isReadingGuideCall(label)) throw new m.LLMProviderError('injected: ReadingGuide failure')
      const r = await base.generateStructured(req)
      let rawText = r.rawText
      if (inject === 'translation-null' && isGrammarCall(label)) {
        try { const j = JSON.parse(rawText); j.referenceTranslation = null; rawText = JSON.stringify(j) } catch { /* leave */ }
      }
      llmCalls.push({ label, start, end: now(), ok: true })
      return { ...r, rawText }
    } catch (e) {
      llmCalls.push({ label, start, end: now(), ok: false })
      throw e
    }
  },
}

function resetCaches() {
  for (const fn of ['resetSentenceAnalysisCache', 'resetSyntaxAuthorityCache', 'resetSyntaxTrackCache', 'resetGrammarTrackCache', 'resetReadingGuideCache', 'resetPredicateStructureCache', 'resetFocusedRelativeLinkCache']) m[fn]?.()
}

const EMPTY_CORE_SET = { subject: null, subjectHead: null, predicateCores: [] }
const FAILED_SYNTAX = { source: 'unavailable', status: 'service-unavailable', unavailableReason: 'syntax track error', rejectedElements: [] }

/** Basic Skeleton + Tree + targets exactly as the variant's panel builds them. */
function buildSyntaxDisplay(args: { analysisText: string; syntaxAuthority: any; stanzaTokens: any; projection: any; syntax: any; coreSet: any; core: any; coreUncertain: boolean; sourceText: string }) {
  const shown = m.buildDisplayedStructureTree(args.analysisText, args.syntaxAuthority, args.stanzaTokens, args.projection, args.syntax, args.coreSet)
  const view = m.buildSyntaxView({ syntaxAuthority: args.syntaxAuthority, syntax: args.syntax, core: args.core, coreSet: args.coreSet, coreUncertain: args.coreUncertain, projection: args.projection, sourceText: args.sourceText, treeNotices: [] })
  const tree = view.state === 'structure' ? m.restoreMathRunsInStructureTree(shown.nodes, args.projection, args.sourceText) : []
  const targets = m.deriveTreeReadingTargets(tree, args.analysisText, args.projection, args.sourceText)
  return { view, tree, targets }
}

async function legacyCalls(analysisText: string, core: any) {
  const { structure, relativeLink } = m.startReadingSupport({ provider, model, originalText: analysisText, sentenceCore: core, temperature })
  try {
    const o = await structure
    if (o.success) await m.applyFocusedWhereClauseRepair({ provider, model, temperature, sentence: analysisText, sentenceCore: core, structure: o.structure })
  } catch { /* not displayed */ }
  if (relativeLink) { try { await relativeLink } catch { /* not displayed */ } }
}

async function readingGuide(readingGuideText: string, core: any, targets: any[]) {
  try {
    const o = await m.getReadingGuide({ provider, model, originalText: readingGuideText, sentenceCore: core, targets, temperature })
    return o.success ? 'ok' : 'error'
  } catch { return 'error' }
}

async function runPhase2b(sourceText: string) {
  const out: any = { marks: {} as Record<string, number>, shown: {} as Record<string, string> }
  const { projection, readingGuideProjection } = await m.selectGrammarAnalysisProjections(sourceText)
  out.marks.projections = now()
  let outcome: any
  try { outcome = await m.analyzeSentenceWithSyntaxAuthority({ provider, model, sentence: projection.text, projection, temperature }) } catch (e) { outcome = { success: false, error: String((e as Error).message) } }
  out.marks.analysisResult = now()
  if (!outcome.success) {
    // Phase 2B App: the whole result is replaced by an error message
    Object.assign(out.shown, { skeleton: 'absent', tree: 'absent', vocabulary: 'absent', translation: 'absent', readingGuide: 'absent' })
    out.error = outcome.error
    out.marks.allDone = now()
    return out
  }
  const r = outcome.result
  const d = buildSyntaxDisplay({ analysisText: r.analysis.normalizedText, syntaxAuthority: r.syntaxAuthority, stanzaTokens: r.stanzaTokens, projection, syntax: r.syntax, coreSet: r.effectiveCoreSet, core: r.effectiveCore, coreUncertain: r.verification.status === 'uncertain', sourceText })
  out.marks.syntaxDisplay = now()
  out.marks.grammarData = out.marks.syntaxDisplay
  out.shown.skeleton = d.view.state
  out.shown.tree = d.tree.length > 0 ? 'ok' : 'none'
  out.shown.vocabulary = 'ok'
  out.shown.translation = r.analysis.referenceTranslation ? 'ok' : 'empty'
  out.coreUncertain = r.verification.status === 'uncertain'
  const legacy = m.usesLegacyStructureCalls(r.syntaxAuthority, !m.isSentenceCoreFailure(r.effectiveCore))
  if (legacy) await legacyCalls(r.analysis.normalizedText, r.effectiveCore)
  out.marks.legacyDone = now()
  out.shown.readingGuide = await readingGuide(readingGuideProjection.text, r.effectiveCore, d.targets)
  out.marks.readingGuide = now()
  out.marks.allDone = now()
  out.view = d.view
  return out
}

async function runPhase2c(sourceText: string) {
  const out: any = { marks: {} as Record<string, number>, shown: {} as Record<string, string> }
  let state: any = null
  let readingSupport: Promise<void> | null = null
  const dispatch = (action: any) => {
    state = m.reduceAnalysisSession(state, action)
    if (action.type === 'projected') out.marks.projections = now()
    if (action.type === 'grammarSettled') {
      out.marks.grammarData = now()
      out.shown.vocabulary = state.grammar.status === 'ready' ? 'ok' : 'error'
      out.shown.translation = state.grammar.status === 'ready' ? (state.grammar.value.analysis.referenceTranslation ? 'ok' : 'empty') : 'error'
      if (state.grammar.status === 'error') out.grammarError = state.grammar.error
    }
    if (action.type === 'syntaxSettled') {
      // the panel: Skeleton / Tree from the syntax track alone, then ReadingGuide, then legacy calls
      const v = state.syntax.value
      const d = buildSyntaxDisplay({
        analysisText: v?.analysisText ?? state.projection.text, syntaxAuthority: v?.syntaxAuthority ?? FAILED_SYNTAX, stanzaTokens: v?.stanzaTokens ?? null,
        projection: state.projection, syntax: v?.syntax ?? null, coreSet: v?.coreSet ?? EMPTY_CORE_SET, core: v?.core ?? m.projectPrimaryCore(EMPTY_CORE_SET), coreUncertain: false, sourceText,
      })
      out.marks.syntaxDisplay = now()
      out.shown.skeleton = state.syntax.status === 'error' ? 'syntax-error' : d.view.state
      out.shown.tree = d.tree.length > 0 ? 'ok' : 'none'
      out.view = d.view
      const core = v?.core ?? m.projectPrimaryCore(EMPTY_CORE_SET)
      const legacy = v ? m.usesLegacyStructureCalls(v.syntaxAuthority, !m.isSentenceCoreFailure(core)) : false
      readingSupport = (async () => {
        out.shown.readingGuide = await readingGuide(state.readingGuideProjection.text, core, d.targets)
        out.marks.readingGuide = now()
        if (legacy) await legacyCalls(v.analysisText, core)
        out.marks.legacyDone = now()
      })()
    }
  }
  await m.runAnalysisSession({ requestId: 1, sourceText, provider, model, temperature, dispatch, isCurrent: () => true, deps: { selectProjections: m.selectGrammarAnalysisProjections, analyzeSyntax: m.analyzeSyntaxTrack, analyzeGrammar: m.analyzeGrammarTrack, now } })
  if (readingSupport) await readingSupport
  out.marks.allDone = now()
  return out
}

/** CSR build + legacy projection + grounding validation on the recorded parse (ms). */
function csrBuildMs(analysisText: string, tokens: any[] | null, projection: any): number | null {
  if (!tokens) return null
  const t = performance.now()
  const csr = m.buildCanonicalSyntax(analysisText, tokens, { projection })
  const coreSet = m.projectCanonicalSyntaxToCoreSet(csr)
  m.validateCoreSetGrounding({ text: analysisText, tokens, projection }, coreSet)
  return performance.now() - t
}

mkdirSync(path.dirname(outFile), { recursive: true })
for (const item of items) {
  for (const cache of warm ? ['cold', 'warm'] : ['cold']) {
    if (cache === 'cold') resetCaches()
    stanzaCalls = []; llmCalls = []
    t0 = performance.now()
    const sourceText = m.trimSentenceForAnalysis(item.text)
    let rec: any
    try { rec = variant === 'phase2b' ? await runPhase2b(sourceText) : await runPhase2c(sourceText) } catch (e) { rec = { thrown: String((e as Error).message), marks: {}, shown: {} } }
    let csrMs: number | null = null
    try {
      const p = m.projectSentenceForGrammarAnalysis(sourceText)
      const sa = await m.analyzeSyntaxAuthority(p.text)
      csrMs = csrBuildMs(p.text, sa.tokens, p)
    } catch { /* service down */ }
    const line = {
      variant, inject, cache, id: item.id, set: item.set,
      marks: rec.marks, shown: rec.shown, error: rec.error ?? rec.grammarError ?? rec.thrown ?? null,
      kind: rec.view?.kind ?? null, patternText: rec.view?.clause?.patternText ?? null, coreUncertain: rec.coreUncertain ?? false,
      stanza: stanzaCalls, llm: llmCalls, llmCount: llmCalls.length, csrBuildMs: csrMs,
    }
    appendFileSync(outFile, JSON.stringify(line) + '\n')
    console.log(`${variant} ${inject} ${cache} ${item.id} syntax=${Math.round(rec.marks.syntaxDisplay ?? -1)} grammar=${Math.round(rec.marks.grammarData ?? -1)} rg=${Math.round(rec.marks.readingGuide ?? -1)} all=${Math.round(rec.marks.allDone ?? -1)} llm=${llmCalls.length} shown=${JSON.stringify(rec.shown)}`)
  }
}
