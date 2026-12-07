/**
 * Phase 2A adapter: identical to the Phase 1 adapter (the panel display logic did not change)
 * except that, like the Phase 2A App.tsx / AnalysisResultPanel.tsx, the ReadingGuide input is
 * taken from projectSentenceForReadingGuide and its projection is used to filter/restore the
 * displayed expressions, and the vocabulary display receives sourceText. Both projections come
 * from selectGrammarAnalysisProjections (display-equation representation selection), exactly
 * like App.tsx's handleAnalyze.
 */
import type { AdapterContext, DisplayedSkeleton, PipelineRecord } from '../types.ts'
import { recordSurfaces, SURFACE_MODULES } from './surfaces.ts'

export async function runPhase2a(ctx: AdapterContext): Promise<PipelineRecord> {
  const m = await ctx.load([
    'features/grammar/domain/grammarInputNormalization.ts',
    'features/grammar/domain/equationRepresentationSelection.ts',
    'features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts',
    'features/grammar/domain/basicSkeletonPresentation.ts',
    'features/grammar/domain/sentenceCoreRecovery.ts',
    'features/grammar/domain/readingSupportOrchestrator.ts',
    'features/grammar/domain/whereClauseRelocation.ts',
    'features/grammar/domain/mathRunPresentation.ts',
    'features/grammar/domain/treeReadingTargets.ts',
    'features/grammar/domain/readingGuideService.ts',
    'features/grammar/domain/equationPlaceholder.ts',
    'features/grammar/domain/syntaxDisplay.ts',
    ...SURFACE_MODULES,
  ])
  const { provider, model, temperature } = ctx
  const trimmed = m.trimSentenceForAnalysis(ctx.text)
  const t0 = performance.now()
  // timed together with the analysis: the selection's Stanza parses are part of the analysis cost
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
  const state = m.deriveSyntaxDisplayState(syntaxAuthority, coreFailure)
  const showSkeleton = state === 'skeleton'
  const showReadingSupport = m.canShowIndependentReadingSupport(state)

  let skeleton: DisplayedSkeleton
  if (!showSkeleton) {
    skeleton = { state: state === 'core-incomplete' ? 'core-failure' : state, message: m.SYNTAX_DISPLAY_NOTICE[state] }
  } else {
    const basic = m.restoreBasicSkeletonMathRuns(m.getBasicSkeletonDisplayText(effectiveCoreSet, core), core, projection, trimmed)
    skeleton = {
      state: 'skeleton',
      subject: basic.subject ?? core.subject?.text ?? null,
      // as AnalysisResultPanel (Phase 2A): head and V rendered by position; head omitted when it repeats S
      subjectHead: m.getSubjectHeadDisplayText(core, basic.subject, projection, trimmed),
      verb: m.getVerbDisplayText(core, projection, trimmed) ?? null,
      indirectObject: core.indirectObject ? basic.indirectObject ?? null : null,
      object: core.object ? basic.object ?? null : null,
      complement: core.complement && !coreUncertain ? basic.complement ?? null : null,
      pattern: coreUncertain ? '未確定' : core.pattern,
      spans: { subject: core.subject, subjectHead: core.subjectHead, verb: core.verb, indirectObject: core.indirectObject, object: core.object, complement: core.complement },
    }
  }

  const displayedTree = m.buildDisplayedStructureTree(analysis.normalizedText, syntaxAuthority, stanzaTokens, projection)
  let treeNodes: unknown[] = []
  let expressionsStatus: 'not-started' | 'success' | 'error' = 'not-started'
  let readingGuide: unknown = null
  if (showReadingSupport) {
    const t1 = performance.now()
    let targets: unknown[] = []
    if (showSkeleton) {
      // Unchanged Stanza-path behaviour: PredicateStructure / relative-link / where-clause calls
      // still run (their results do not reach the Stanza Tree; removal is Phase 3).
      const { structure: sp, relativeLink: rp } = m.startReadingSupport({ provider, model, originalText: analysis.normalizedText, sentenceCore: core, temperature })
      try {
        const so = await sp
        if (so.success) await m.applyFocusedWhereClauseRepair({ provider, model, temperature, sentence: analysis.normalizedText, sentenceCore: core, structure: so.structure })
      } catch { /* status error */ }
      if (rp) { try { await rp } catch { /* ignore */ } }
      treeNodes = m.restoreMathRunsInStructureTree(displayedTree.nodes, projection, trimmed)
      targets = m.deriveTreeReadingTargets(treeNodes, analysis.normalizedText, projection, trimmed)
    }
    try {
      const rg = await m.getReadingGuide({ provider, model, originalText: readingGuideText, sentenceCore: core, targets, temperature })
      expressionsStatus = rg.success ? 'success' : 'error'
      if (rg.success) readingGuide = rg.readingGuide
    } catch { expressionsStatus = 'error' }
    record.readingSupportMs = performance.now() - t1
  }
  const surfaces = recordSurfaces(m, { sourceText: trimmed, projection, readingGuideProjection: readingGuideProjection, normalizedText: analysis.normalizedText, skeleton, treeNodes: treeNodes as any[], vocabulary: analysis.vocabulary, readingGuide, phase2a: true })
  record.display = {
    ...surfaces,
    skeleton,
    tree: { shown: showSkeleton && showReadingSupport, nodes: treeNodes, rejected: displayedTree.rejected } as any,
    vocabularyShown: showReadingSupport,
    expressionsStatus,
    readingGuide,
    vocabulary: analysis.vocabulary,
    referenceTranslation: analysis.referenceTranslation,
  }
  return record
}
