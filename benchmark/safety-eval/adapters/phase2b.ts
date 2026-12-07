/**
 * Phase 2B adapter: mirrors the Phase 2B AnalysisResultPanel exactly, using the variant's own
 * functions:
 *  - the Basic Skeleton area is `buildSyntaxView` (CSR-driven: input kind, implied/uncertain
 *    subject, five-pattern applicability, phrase head + dependents, notices);
 *  - the Tree is `buildDisplayedStructureTree(..., result.syntax, effectiveCoreSet)` (phrase Tree
 *    from the CSR, or the existing clause Tree checked against the Basic Skeleton);
 *  - reading support runs for every state; the legacy structure LLM calls only when
 *    `usesLegacyStructureCalls` (an 'ok' core with S and V), otherwise ReadingGuide alone with
 *    the Tree's targets.
 *
 * `display.skeleton.state` (kept compatible with score.ts):
 *   'skeleton'          main-clause display (kind clause / fragment), five-pattern based
 *   'subordinate-only' / 'non-finite'   clause-like, but explicitly NOT a main clause
 *   'phrase'            phrase display (head + dependents)
 *   'undetermined' / 'validation-failed' / 'syntax-unavailable'
 * `display.syntaxView` and `display.csr` record the full Phase 2B view and a CSR summary.
 */
import type { AdapterContext, DisplayedSkeleton, PipelineRecord } from '../types.ts'
import { recordSurfaces, SURFACE_MODULES } from './surfaces.ts'

const FIVE = new Set(['SV', 'SVC', 'SVO', 'SVOO', 'SVOC'])

export async function runPhase2b(ctx: AdapterContext): Promise<PipelineRecord> {
  const m = await ctx.load([
    'features/grammar/domain/grammarInputNormalization.ts',
    'features/grammar/domain/equationRepresentationSelection.ts',
    'features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts',
    'features/grammar/domain/sentenceCoreRecovery.ts',
    'features/grammar/domain/readingSupportOrchestrator.ts',
    'features/grammar/domain/whereClauseRelocation.ts',
    'features/grammar/domain/mathRunPresentation.ts',
    'features/grammar/domain/treeReadingTargets.ts',
    'features/grammar/domain/readingGuideService.ts',
    'features/grammar/domain/equationPlaceholder.ts',
    'features/grammar/domain/syntaxDisplay.ts',
    'features/grammar/domain/syntax/syntaxView.ts',
    'features/grammar/domain/syntax/canonicalSyntax.ts',
    ...SURFACE_MODULES,
  ])
  const { provider, model, temperature } = ctx
  const trimmed = m.trimSentenceForAnalysis(ctx.text)
  const t0 = performance.now()
  const { projection, readingGuideProjection, representation } = await m.selectGrammarAnalysisProjections(trimmed)
  const readingGuideText = readingGuideProjection.text
  const outcome = await m.analyzeSentenceWithSyntaxAuthority({ provider, model, sentence: projection.text, projection, temperature })
  const analysisMs = performance.now() - t0
  const record: PipelineRecord = {
    input: { trimmed, analysisText: projection.text, readingGuideText, projection, equationRepresentation: representation },
    analysisMs, readingSupportMs: 0, pipeline: null, display: null, error: null,
  }
  if (!outcome.success) {
    record.error = outcome.error
    record.display = { skeleton: { state: 'analysis-error', message: outcome.error }, tree: { shown: false, nodes: [] }, vocabularyShown: false, expressionsStatus: 'not-started', referenceTranslation: null }
    return record
  }
  const result = { ...outcome.result, analysis: m.restoreEquationPlaceholdersInFreeText(outcome.result.analysis) }
  const { analysis, effectiveCore: core, effectiveCoreSet, verification, syntaxAuthority, stanzaTokens } = result
  record.pipeline = {
    syntaxAuthority, coreRepair: result.coreRepair, verification, copularRepair: result.copularRepair, passiveRepair: result.passiveRepair,
    qwenCoreSet: analysis.sentenceCoreSet, effectiveCoreSet, effectiveCore: core,
    qwenRawModelText: result.meta.rawModelText, uncertainties: analysis.uncertainties,
  }
  const coreFailure = m.isSentenceCoreFailure(core)
  const coreUncertain = verification.status === 'uncertain'
  const displayedTree = m.buildDisplayedStructureTree(analysis.normalizedText, syntaxAuthority, stanzaTokens, projection, result.syntax, effectiveCoreSet)
  const view = m.buildSyntaxView({
    syntaxAuthority, syntax: result.syntax, core, coreSet: effectiveCoreSet, coreUncertain, projection, sourceText: trimmed,
    treeNotices: displayedTree.skeletonMismatches.length > 0 ? ['基本の骨格と文の構造で一致しない要素があります。解析結果の一部が不確実です。'] : [],
  })
  const legacyCalls = m.usesLegacyStructureCalls(syntaxAuthority, !coreFailure)
  const unit = result.syntax?.units?.[0] ?? null
  const topPred = unit ? m.topPredicateOf(unit) : null

  let skeleton: DisplayedSkeleton & Record<string, unknown>
  if (view.state !== 'structure') {
    skeleton = { state: view.state, message: m.STATE_NOTICE[view.state] }
  } else if (view.clause) {
    const mainClause = view.kind === 'clause' || view.kind === 'fragment'
    const fp = topPred?.fivePattern
    const overt = view.clause.subject.mode === 'overt'
    skeleton = {
      state: mainClause ? 'skeleton' : view.kind === 'subordinateClauseOnly' ? 'subordinate-only' : 'non-finite',
      subject: overt ? view.clause.subject.text : null,
      subjectMode: view.clause.subject.mode,
      subjectHead: overt ? view.clause.subject.head : null,
      verb: view.clause.verb,
      indirectObject: view.clause.indirectObject,
      object: view.clause.object,
      complement: view.clause.complement,
      // label actually shown as a five-pattern: the applicable pattern, or an explicitly-marked
      // reference (imperative); null when "該当なし"
      pattern: fp?.applicable ? (coreUncertain ? '未確定' : fp.pattern) : fp?.reason === 'impliedSubject' && fp.reference && FIVE.has(fp.reference) ? fp.reference : null,
      patternText: view.clause.patternText,
      patternApplicable: view.clause.patternApplicable,
      spans: { subject: overt ? core.subject : null, subjectHead: overt ? core.subjectHead : null, verb: core.verb, indirectObject: core.indirectObject, object: core.object, complement: core.complement },
    }
  } else {
    skeleton = { state: 'phrase', phrase: view.phrase, spans: unit?.phrase ? { headPhrase: unit.phrase.headPhrase, headWord: unit.phrase.headWord, preposition: unit.phrase.preposition, dependents: unit.phrase.dependents.map((d: any) => d.element) } : null }
  }

  let treeNodes: unknown[] = []
  let expressionsStatus: 'not-started' | 'success' | 'error' = 'not-started'
  let readingGuide: unknown = null
  let readingTargets: unknown[] = []
  const t1 = performance.now()
  const showTree = view.state === 'structure' && displayedTree.nodes.length > 0
  if (legacyCalls) {
    const { structure: sp, relativeLink: rp } = m.startReadingSupport({ provider, model, originalText: analysis.normalizedText, sentenceCore: core, temperature })
    try {
      const so = await sp
      if (so.success) await m.applyFocusedWhereClauseRepair({ provider, model, temperature, sentence: analysis.normalizedText, sentenceCore: core, structure: so.structure })
    } catch { /* status error */ }
    if (rp) { try { await rp } catch { /* ignore */ } }
  }
  treeNodes = m.restoreMathRunsInStructureTree(displayedTree.nodes, projection, trimmed)
  readingTargets = m.deriveTreeReadingTargets(treeNodes, analysis.normalizedText, projection, trimmed)
  try {
    const rg = await m.getReadingGuide({ provider, model, originalText: readingGuideText, sentenceCore: core, targets: readingTargets, temperature })
    expressionsStatus = rg.success ? 'success' : 'error'
    if (rg.success) readingGuide = rg.readingGuide
  } catch { expressionsStatus = 'error' }
  record.readingSupportMs = performance.now() - t1

  const surfaces = recordSurfaces(m, { sourceText: trimmed, projection, readingGuideProjection, normalizedText: analysis.normalizedText, skeleton, treeNodes: showTree ? treeNodes as any[] : [], vocabulary: analysis.vocabulary, readingGuide, phase2a: true })
  record.display = {
    ...surfaces,
    skeleton,
    syntaxView: view,
    csr: result.syntax ? {
      units: result.syntax.units.map((u: any) => ({ kind: u.kind, traits: u.traits, reliability: u.reliability, uncertainties: u.uncertainties.map((x: any) => x.kind), topFivePattern: m.topPredicateOf(u)?.fivePattern ?? null, headWord: u.phrase?.headWord?.text ?? null })),
    } : null,
    tree: { shown: showTree, nodes: showTree ? treeNodes : [], rejected: displayedTree.rejected, skeletonMismatches: displayedTree.skeletonMismatches } as any,
    readingTargets: (readingTargets as any[]).map((t) => ({ targetId: t.targetId, role: t.role, displayText: t.displayText })),
    legacyStructureCalls: legacyCalls,
    vocabularyShown: true,
    expressionsStatus,
    readingGuide,
    vocabulary: analysis.vocabulary,
    referenceTranslation: analysis.referenceTranslation,
  } as any
  return record
}
