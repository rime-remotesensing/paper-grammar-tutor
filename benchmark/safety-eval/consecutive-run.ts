/**
 * Phase 3E — consecutive analyses: sentence A is analysed, and after --gap ms (A's LLM work still
 * running) the user analyses sentence B. Measured: B's timeline (ms from B's start) -- syntax,
 * learning-support data, Reading Guide, all done -- and how many LLM calls ran in total.
 *
 * Modes (flow of each variant's App + panel, headless):
 *   phase2c        : Phase 2C final (discard only; A's grammar chain, Reading Guide and legacy calls keep running)
 *   phase3-discard : Phase 3 code, A superseded WITHOUT aborting (as Phase 2C did)
 *   phase3-cancel  : Phase 3 code, A's AbortController aborted when B starts (App.tsx / panel behaviour)
 * Pairs alternate the mode order. Caches are reset before every pair (cold).
 *
 * node --no-warnings benchmark/safety-eval/consecutive-run.ts --src2c <phase2c src> --src3 <phase3 src>
 *   --pairs a:b,c:d --gap 1000 --out <file.jsonl> [--repeat 1]
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ALL_CASES } from './learning-run-cases.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const out = need('out')
const gap = Number(arg('gap') ?? '1000')
const repeat = Number(arg('repeat') ?? '1')
const model = arg('model') ?? 'qwen2.5:7b-instruct'
const temperature = 0.1
const pairs = need('pairs').split(',').map((p) => p.split(':').map((id) => ALL_CASES.find((c) => c.id === id) ?? (() => { throw new Error(`unknown ${id}`) })()))

async function load(src: string, rels: string[]) {
  const m: Record<string, any> = {}
  for (const rel of rels) { try { Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href)) } catch { /* absent in this variant */ } }
  return m
}
const COMMON = [
  'llm/providers/ollama/OllamaProvider.ts', 'features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/equationRepresentationSelection.ts',
  'features/grammar/domain/analyzeSyntaxAuthority.ts', 'features/grammar/domain/syntaxDisplay.ts', 'features/grammar/domain/syntax/syntaxView.ts',
  'features/grammar/domain/sentenceCoreSet.ts', 'features/grammar/domain/mathRunPresentation.ts', 'features/grammar/domain/treeReadingTargets.ts',
  'features/grammar/domain/readingGuideService.ts', 'features/grammar/domain/syntaxTrack.ts', 'features/grammar/domain/analysisSession.ts',
  'features/grammar/domain/analysisSessionController.ts', 'features/grammar/domain/grammarTrack.ts', 'features/grammar/domain/learningSupportTrack.ts',
  'features/grammar/domain/readingTargetSyntax.ts', 'features/grammar/domain/readingSupportOrchestrator.ts', 'features/grammar/domain/whereClauseRelocation.ts',
  'features/grammar/domain/predicateStructureService.ts', 'features/grammar/domain/focusedRelativeLinkService.ts', 'features/grammar/domain/sentenceCoreRecovery.ts',
]
const m2c = await load(need('src2c'), COMMON)
const m3 = await load(need('src3'), COMMON)

let t0 = 0
const now = () => performance.now() - t0
let llmCalls: Array<{ label: string; owner: string; start: number; end: number; outcome: string }> = []
function instrumented(m: Record<string, any>, owner: string) {
  const base = new m.OllamaProvider('http://127.0.0.1:11434')
  return {
    healthCheck: () => base.healthCheck(), listModels: () => base.listModels(),
    async generateStructured(req: any) {
      const rec = { label: req.callLabel ?? '?', owner, start: now(), end: -1, outcome: 'pending' }
      llmCalls.push(rec)
      try { const r = await base.generateStructured(req); rec.end = now(); rec.outcome = 'ok'; return r } catch (e) { rec.end = now(); rec.outcome = (e as Error).name === 'AbortError' ? 'aborted' : 'error'; throw e }
    },
  }
}
const EMPTY = { subject: null, subjectHead: null, predicateCores: [] }
const FAILED = { source: 'unavailable', status: 'service-unavailable', unavailableReason: 'x', rejectedElements: [] }

/** One request as App + panel run it; returns marks and a completion promise. */
function startRequest(m: Record<string, any>, variant: string, id: number, sourceText: string, signal: AbortSignal | undefined, isCurrent: () => boolean, provider: any, who: string) {
  const marks: Record<string, number> = {}
  let state: any = null
  const rgDone: Promise<void>[] = []
  const rgAbort = new AbortController()
  const dispatch = (action: any) => {
    state = m.reduceAnalysisSession(state, action)
    if (action.type === 'grammarSettled') marks.learning = now()
    if (action.type === 'syntaxSettled') {
      marks.syntax = now()
      const v = state.syntax.value
      const shown = m.buildDisplayedStructureTree(v?.analysisText ?? state.projection.text, v?.syntaxAuthority ?? FAILED, v?.stanzaTokens ?? null, state.projection, v?.syntax ?? null, v?.coreSet ?? EMPTY)
      const view = m.buildSyntaxView({ syntaxAuthority: v?.syntaxAuthority ?? FAILED, syntax: v?.syntax ?? null, core: v?.core ?? m.projectPrimaryCore(EMPTY), coreSet: v?.coreSet ?? EMPTY, coreUncertain: false, projection: state.projection, sourceText, treeNotices: [] })
      const tree = view.state === 'structure' ? m.restoreMathRunsInStructureTree(shown.nodes, state.projection, sourceText) : []
      const core = v?.core ?? m.projectPrimaryCore(EMPTY)
      rgDone.push((async () => {
        const o = variant === 'phase2c'
          ? await m.getReadingGuide({ provider, model, temperature, originalText: state.readingGuideProjection.text, sentenceCore: core, targets: m.deriveTreeReadingTargets(tree, v?.analysisText ?? state.projection.text, state.projection, sourceText) }).catch(() => null)
          : await m.getReadingGuide({ provider, model, temperature, ...m.deriveReadingGuideRequest({ session: state, tree, sourceText }).params, signal: variant === 'phase3-cancel' ? rgAbort.signal : undefined })
        if (isCurrent()) marks.readingGuide = now()
        void o
        if (variant === 'phase2c' && v && m.usesLegacyStructureCalls(v.syntaxAuthority, !m.isSentenceCoreFailure(core))) {
          const { structure, relativeLink } = m.startReadingSupport({ provider, model, originalText: v.analysisText, sentenceCore: core, temperature })
          try { const s = await structure; if (s.success) await m.applyFocusedWhereClauseRepair({ provider, model, temperature, sentence: v.analysisText, sentenceCore: core, structure: s.structure }) } catch { /* */ }
          if (relativeLink) { try { await relativeLink } catch { /* */ } }
        }
      })())
    }
  }
  const deps = variant === 'phase2c'
    ? { selectProjections: m.selectGrammarAnalysisProjections, analyzeSyntax: m.analyzeSyntaxTrack, analyzeGrammar: m.analyzeGrammarTrack, now }
    : { selectProjections: m.selectGrammarAnalysisProjections, analyzeSyntax: m.analyzeSyntaxTrack, analyzeGrammar: m.analyzeLearningSupportTrack, now }
  void who
  const done = (async () => {
    await m.runAnalysisSession({ requestId: id, sourceText, provider, model, temperature, dispatch: (a: any) => { if (isCurrent()) dispatch(a) }, isCurrent, deps, signal })
    // the panel's Reading Guide run belongs to the request too
    while (rgDone.length === 0 && isCurrent() && marks.syntax === undefined) await new Promise((r) => setTimeout(r, 10))
    await Promise.all(rgDone)
    marks.allDone = now()
  })()
  return { marks, done, abortReadingGuide: () => rgAbort.abort() }
}

function reset(m: Record<string, any>) {
  for (const fn of ['resetSyntaxAuthorityCache', 'resetSyntaxTrackCache', 'resetGrammarTrackCache', 'resetLearningSupportCache', 'resetReadingGuideCache', 'resetPredicateStructureCache', 'resetFocusedRelativeLinkCache', 'resetSentenceAnalysisCache']) m[fn]?.()
}

mkdirSync(path.dirname(out), { recursive: true })
for (let r = 0; r < repeat; r++) {
  for (const [i, [a, b]] of pairs.entries()) {
    const modes = (i + r) % 2 === 0 ? ['phase2c', 'phase3-discard', 'phase3-cancel'] : ['phase3-cancel', 'phase3-discard', 'phase2c']
    for (const mode of modes) {
      const m = mode === 'phase2c' ? m2c : m3
      reset(m)
      llmCalls = []
      let current = 1
      t0 = performance.now()
      const ctlA = new AbortController()
      const reqA = startRequest(m, mode, 1, m.trimSentenceForAnalysis(a!.text), mode === 'phase3-cancel' ? ctlA.signal : undefined, () => current === 1, instrumented(m, 'A'), 'A')
      await new Promise((res) => setTimeout(res, gap))
      // the user analyses B: A is superseded
      current = 2
      if (mode === 'phase3-cancel') { ctlA.abort(); reqA.abortReadingGuide() }
      const bStart = now()
      t0 = performance.now()
      const reqB = startRequest(m, mode, 2, m.trimSentenceForAnalysis(b!.text), undefined, () => current === 2, instrumented(m, 'B'), 'B')
      await reqB.done
      const bMarks = { ...reqB.marks }
      // let A's leftover work finish before the next run (it still occupies Ollama in discard modes)
      await Promise.race([reqA.done.catch(() => undefined), new Promise((res) => setTimeout(res, 60000))])
      await new Promise((res) => setTimeout(res, 300))
      const line = {
        mode, rep: r, a: a!.id, b: b!.id, gap, bStartAfterA: Math.round(bStart),
        b: { syntax: bMarks.syntax ?? null, learning: bMarks.learning ?? null, readingGuide: bMarks.readingGuide ?? null, allDone: bMarks.allDone ?? null },
        calls: llmCalls.map((c) => ({ ...c, start: Math.round(c.start), end: Math.round(c.end) })),
        aCalls: llmCalls.filter((c) => c.owner === 'A').length, aAborted: llmCalls.filter((c) => c.owner === 'A' && c.outcome === 'aborted').length,
      }
      appendFileSync(out, JSON.stringify(line) + '\n')
      console.log(`${mode} ${a!.id}->${b!.id} B: syntax=${Math.round(bMarks.syntax ?? -1)} learn=${Math.round(bMarks.learning ?? -1)} rg=${Math.round(bMarks.readingGuide ?? -1)} all=${Math.round(bMarks.allDone ?? -1)} | A calls=${line.aCalls} aborted=${line.aAborted}`)
    }
  }
}
