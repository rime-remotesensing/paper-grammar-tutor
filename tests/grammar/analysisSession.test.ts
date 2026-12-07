import { describe, expect, it } from 'vitest'
import { reduceAnalysisSession, type AnalysisSession, type AnalysisSessionAction } from '../../src/features/grammar/domain/analysisSession.ts'
import { runAnalysisSession, runGrammarAttempt, SYNTAX_TRACK_ERROR, type AnalysisSessionDeps } from '../../src/features/grammar/domain/analysisSessionController.ts'
import type { GrammarTrackOutcome } from '../../src/features/grammar/domain/grammarTrack.ts'
import { projectSentenceForGrammarAnalysis, projectSentenceForReadingGuide } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { SyntaxTrackResult } from '../../src/features/grammar/domain/syntaxTrack.ts'
import type { LLMProvider } from '../../src/llm/types.ts'

/** A promise the test resolves / rejects explicitly, to control which track settles first. */
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

const NO_PROVIDER: LLMProvider = {
  listModels: async () => [],
  healthCheck: async () => ({ ok: true, message: 'ok' }),
  generateStructured: async () => { throw new Error('the session controller must not call the provider itself') },
}

function syntaxResult(text: string): SyntaxTrackResult {
  return {
    analysisText: text,
    syntaxAuthority: { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] },
    coreSet: { subject: null, subjectHead: null, predicateCores: [] },
    core: { subject: null, subjectHead: null, verb: null, indirectObject: null, object: null, complement: null, pattern: 'unknown' } as never,
    stanzaTokens: [],
    syntax: null,
  }
}

function grammarOk(translation: string): GrammarTrackOutcome {
  return {
    success: true,
    recoveryUsed: false,
    result: {
      analysis: { referenceTranslation: translation, vocabulary: [], phrases: [], modifiers: [], clauses: [], normalizedText: 'x' } as never,
      meta: { schemaValid: true } as never,
      rawCore: {} as never,
      rawCoreSet: {} as never,
      effectiveCore: {} as never,
      effectiveCoreSet: {} as never,
      verification: { status: 'uncertain', classification: null, reasonCode: null },
      coreRepair: {} as never,
      copularRepair: { status: 'not_applicable' },
      passiveRepair: { status: 'not_applicable' },
    },
  }
}

/** Drives runAnalysisSession against the real reducer, with injected tracks. */
function harness() {
  let state: AnalysisSession | null = null
  let current = 0
  const log: string[] = []
  const dispatch = (action: AnalysisSessionAction) => {
    log.push(`${action.type}${'requestId' in action ? `#${action.requestId}` : ''}`)
    state = reduceAnalysisSession(state, action)
  }
  const syntaxCalls: Array<ReturnType<typeof deferred<SyntaxTrackResult>>> = []
  const grammarCalls: Array<ReturnType<typeof deferred<GrammarTrackOutcome>>> = []
  const deps: AnalysisSessionDeps = {
    selectProjections: async (source) => ({ projection: projectSentenceForGrammarAnalysis(source), readingGuideProjection: projectSentenceForReadingGuide(source), representation: 'none' }),
    analyzeSyntax: () => { const d = deferred<SyntaxTrackResult>(); syntaxCalls.push(d); return d.promise },
    analyzeGrammar: () => { const d = deferred<GrammarTrackOutcome>(); grammarCalls.push(d); return d.promise },
    now: () => 0,
  }
  const start = (sourceText: string) => {
    const requestId = ++current
    const run = runAnalysisSession({ requestId, sourceText, provider: NO_PROVIDER, model: 'm', temperature: 0.1, dispatch, isCurrent: (id) => id === current, deps })
    return { requestId, run }
  }
  const retry = () => {
    const s = state!
    return runGrammarAttempt({ requestId: s.requestId, attempt: s.grammarAttempt + 1, analysisText: s.projection!.text, provider: NO_PROVIDER, model: 'm', temperature: 0.1, dispatch, isCurrent: (id) => id === current, deps })
  }
  const clear = () => { current++; dispatch({ type: 'clear' }) }
  return { get state() { return state }, log, syntaxCalls, grammarCalls, start, retry, clear, dispatch }
}

describe('Phase 2C analysis session: the syntax result never waits for the LLM', () => {
  it('shows the syntax result while the grammar (Qwen) track is still pending', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    expect(h.state!.syntax.status).toBe('loading')
    expect(h.syntaxCalls).toHaveLength(1)
    expect(h.grammarCalls).toHaveLength(1) // both tracks started together
    h.syntaxCalls[0]!.resolve(syntaxResult('The model converged.'))
    await tick()
    expect(h.state!.syntax.status).toBe('ready')
    expect(h.state!.grammar.status).toBe('loading')
  })

  it('a Qwen failure (timeout / provider error) marks only the grammar track; the syntax result stays', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    const syntax = syntaxResult('The model converged.')
    h.syntaxCalls[0]!.resolve(syntax)
    h.grammarCalls[0]!.resolve({ success: false, error: 'Ollama did not respond in time (timeout)' })
    await tick()
    expect(h.state!.syntax).toEqual({ status: 'ready', value: syntax, error: null })
    expect(h.state!.grammar).toEqual({ status: 'error', value: null, error: 'Ollama did not respond in time (timeout)' })
  })

  it('a grammar dependency that THROWS is contained as a grammar error', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    h.grammarCalls[0]!.reject(new Error('boom'))
    h.syntaxCalls[0]!.resolve(syntaxResult('The model converged.'))
    await tick()
    expect(h.state!.syntax.status).toBe('ready')
    expect(h.state!.grammar.status).toBe('error')
  })

  it('a Stanza / syntax-track exception marks only the syntax track; vocabulary and translation still arrive', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    h.syntaxCalls[0]!.reject(new Error('stanza exploded'))
    h.grammarCalls[0]!.resolve(grammarOk('モデルは収束した。'))
    await tick()
    expect(h.state!.syntax).toEqual({ status: 'error', value: null, error: SYNTAX_TRACK_ERROR })
    expect(h.state!.grammar.status).toBe('ready')
    expect(h.state!.grammar.value!.analysis.referenceTranslation).toBe('モデルは収束した。')
  })

  it("Qwen's complement verification ('uncertain') is stored with the grammar track only, never with the syntax result", async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    const syntax = syntaxResult('The model converged.')
    h.syntaxCalls[0]!.resolve(syntax)
    await tick()
    const before = h.state!.syntax
    h.grammarCalls[0]!.resolve(grammarOk('t'))
    await tick()
    expect(h.state!.grammar.value!.verification.status).toBe('uncertain')
    expect(h.state!.syntax).toBe(before) // same object: untouched by the grammar result
  })
})

describe('Phase 2C analysis session: stale results never reach a newer request', () => {
  it('an older request whose LLM (and parse) completes late is ignored', async () => {
    const h = harness()
    h.start('First sentence.')
    await tick()
    const second = h.start('Second sentence.')
    await tick()
    // the old request settles AFTER the new one started
    h.syntaxCalls[0]!.resolve(syntaxResult('First sentence.'))
    h.grammarCalls[0]!.resolve(grammarOk('一文目'))
    await tick()
    expect(h.state!.requestId).toBe(second.requestId)
    expect(h.state!.sourceText).toBe('Second sentence.')
    expect(h.state!.syntax.status).toBe('loading')
    expect(h.state!.grammar.status).toBe('loading')
    h.syntaxCalls[1]!.resolve(syntaxResult('Second sentence.'))
    h.grammarCalls[1]!.resolve(grammarOk('二文目'))
    await tick()
    expect(h.state!.syntax.value!.analysisText).toBe('Second sentence.')
    expect(h.state!.grammar.value!.analysis.referenceTranslation).toBe('二文目')
  })

  it('an older request that FAILS late does not mark the newer request as failed', async () => {
    const h = harness()
    h.start('First sentence.')
    await tick()
    h.start('Second sentence.')
    await tick()
    h.grammarCalls[0]!.resolve({ success: false, error: 'old failure' })
    h.syntaxCalls[0]!.reject(new Error('old syntax failure'))
    await tick()
    expect(h.state!.grammar.status).toBe('loading')
    expect(h.state!.syntax.status).toBe('loading')
  })

  it('clear during analysis: every late result is dropped', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    h.clear()
    h.syntaxCalls[0]!.resolve(syntaxResult('The model converged.'))
    h.grammarCalls[0]!.resolve(grammarOk('t'))
    await tick()
    expect(h.state).toBeNull()
  })

  it('re-analysis of the same sentence: the newer request owns the state, the note is kept', async () => {
    const h = harness()
    const first = h.start('Same sentence.')
    await tick()
    h.dispatch({ type: 'note', requestId: first.requestId, note: 'my reading' })
    const second = h.start('Same sentence.')
    await tick()
    expect(h.state!.note).toBe('my reading')
    h.grammarCalls[0]!.resolve(grammarOk('old'))
    h.grammarCalls[1]!.resolve(grammarOk('new'))
    h.syntaxCalls[1]!.resolve(syntaxResult('Same sentence.'))
    await tick()
    expect(h.state!.requestId).toBe(second.requestId)
    expect(h.state!.grammar.value!.analysis.referenceTranslation).toBe('new')
    // a different sentence starts with an empty note
    h.start('Another sentence.')
    expect(h.state!.note).toBe('')
  })

  it('grammar retry: only the newest attempt may settle; the syntax result is untouched', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    const syntax = syntaxResult('The model converged.')
    h.syntaxCalls[0]!.resolve(syntax)
    h.grammarCalls[0]!.resolve({ success: false, error: 'timeout' })
    await tick()
    void h.retry() // attempt 2
    await tick()
    void h.retry() // attempt 3
    await tick()
    expect(h.state!.grammarAttempt).toBe(3)
    h.grammarCalls[1]!.resolve(grammarOk('attempt 2 (stale)'))
    await tick()
    expect(h.state!.grammar.status).toBe('loading')
    h.grammarCalls[2]!.resolve(grammarOk('attempt 3'))
    await tick()
    expect(h.state!.grammar.value!.analysis.referenceTranslation).toBe('attempt 3')
    expect(h.state!.syntax.value).toBe(syntax)
    expect(h.syntaxCalls).toHaveLength(1) // a retry never re-parses
  })

  it('a malformed grammar result ends the attempt as an error instead of staying in loading', async () => {
    const h = harness()
    h.start('The model converged.')
    await tick()
    h.grammarCalls[0]!.resolve({ success: true, recoveryUsed: false, result: { analysis: {} } } as never)
    await tick()
    expect(h.state!.grammar.status).toBe('error')
  })

  it('the reducer itself ignores actions for another request id and actions after clear', () => {
    let s = reduceAnalysisSession(null, { type: 'start', requestId: 5, sourceText: 'A.', at: 0 })
    s = reduceAnalysisSession(s, { type: 'syntaxSettled', requestId: 4, at: 1, outcome: { ok: true, value: syntaxResult('B.') } })
    expect(s!.syntax.status).toBe('loading')
    s = reduceAnalysisSession(s, { type: 'clear' })
    s = reduceAnalysisSession(s, { type: 'grammarSettled', requestId: 5, attempt: 1, at: 2, outcome: grammarOk('t') })
    expect(s).toBeNull()
  })
})
