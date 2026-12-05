/**
 * Baseline adapter: drives the UNCHANGED production modules of a given source tree exactly the
 * way App.tsx (handleAnalyze) + AnalysisResultPanel.tsx (auto handleStart, buildFinalTree,
 * Basic Skeleton rendering) did at HEAD 8881c70, and returns what the user would SEE.
 * The panel's own logic lives in a React component, so it is mirrored here line-for-line;
 * see AnalysisResultPanel.tsx:104-190 and :371-482 at 8881c70.
 */
import type { AdapterContext, DisplayedSkeleton, PipelineRecord } from '../types.ts'

export async function runBaseline(ctx: AdapterContext): Promise<PipelineRecord> {
  const m = await ctx.load([
    'features/grammar/domain/grammarInputNormalization.ts',
    'features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts',
    'features/grammar/domain/basicSkeletonPresentation.ts',
    'features/grammar/domain/sentenceCoreRecovery.ts',
    'features/grammar/domain/readingSupportOrchestrator.ts',
    'features/grammar/domain/whereClauseRelocation.ts',
    'features/grammar/domain/structureTree.ts',
    'features/grammar/domain/stanzaStructureTree.ts',
    'features/grammar/domain/hybridPredicateMerger.ts',
    'features/grammar/domain/supplementSpanResolution.ts',
    'features/grammar/domain/mathRunPresentation.ts',
    'features/grammar/domain/treeReadingTargets.ts',
    'features/grammar/domain/readingGuideService.ts',
    'features/grammar/domain/equationPlaceholder.ts',
  ])
  const { provider, model, temperature } = ctx
  const trimmed = m.trimSentenceForAnalysis(ctx.text)
  const projection = m.projectSentenceForGrammarAnalysis(trimmed)
  const readingGuideText = m.normalizeSentenceForReadingGuide(trimmed)

  const t0 = performance.now()
  const outcome = await m.analyzeSentenceWithSyntaxAuthority({ provider, model, sentence: projection.text, temperature })
  const analysisMs = performance.now() - t0
  const record: PipelineRecord = {
    input: { trimmed, analysisText: projection.text, readingGuideText, projection },
    analysisMs, readingSupportMs: 0,
    pipeline: null, display: null, error: null,
  }
  if (!outcome.success) {
    record.error = outcome.error
    record.display = { skeleton: { state: 'analysis-error', message: outcome.error }, tree: { shown: false, nodes: [] }, vocabularyShown: false, expressionsStatus: 'not-started', referenceTranslation: null }
    return record
  }
  const result = { ...outcome.result, analysis: m.restoreEquationPlaceholdersInFreeText(outcome.result.analysis) }
  const { analysis, effectiveCore: core, effectiveCoreSet, rawCore, verification, syntaxAuthority, stanzaTokens } = result
  record.pipeline = {
    syntaxAuthority, coreRepair: result.coreRepair, verification, copularRepair: result.copularRepair, passiveRepair: result.passiveRepair,
    qwenCoreSet: analysis.sentenceCoreSet, effectiveCoreSet, effectiveCore: core,
    qwenRawModelText: result.meta.rawModelText, uncertainties: analysis.uncertainties,
  }
  const coreFailure = m.isSentenceCoreFailure(core)
  const coreUncertain = verification.status === 'uncertain'

  let skeleton: DisplayedSkeleton
  if (coreFailure) {
    skeleton = { state: 'core-failure', message: '文の骨格を確定できませんでした。文全体を選び直して、もう一度お試しください。' }
  } else {
    const basic = m.getBasicSkeletonDisplayText(effectiveCoreSet, core)
    skeleton = {
      state: 'skeleton',
      subject: basic.subject ?? core.subject?.text ?? null,
      subjectHead: core.subjectHead && core.subject && core.subjectHead.text !== core.subject.text ? core.subjectHead.text : null,
      verb: core.verb?.text ?? null,
      indirectObject: core.indirectObject ? basic.indirectObject ?? null : null,
      object: core.object ? basic.object ?? null : null,
      complement: core.complement && !coreUncertain ? basic.complement ?? null : null,
      pattern: coreUncertain ? '未確定' : core.pattern,
      spans: { subject: core.subject, subjectHead: core.subjectHead, verb: core.verb, indirectObject: core.indirectObject, object: core.object, complement: core.complement },
    }
  }

  // handleStart only runs when !coreFailure (AnalysisResultPanel.tsx:371).
  let treeNodes: unknown[] = []
  let expressionsStatus: 'not-started' | 'success' | 'error' = 'not-started'
  let readingGuide: unknown = null
  if (!coreFailure) {
    const t1 = performance.now()
    const { structure: sp, relativeLink: rp } = m.startReadingSupport({ provider, model, originalText: analysis.normalizedText, sentenceCore: core, temperature })
    let structure: unknown = null
    try {
      const so = await sp
      if (so.success) structure = (await m.applyFocusedWhereClauseRepair({ provider, model, temperature, sentence: analysis.normalizedText, sentenceCore: core, structure: so.structure })).structure
    } catch { /* structureStatus error */ }
    let relations: unknown[] = []
    if (rp) { try { const ro = await rp; if (ro.success) relations = ro.relations } catch { /* ignore */ } }
    const buildFinalTree = () => {
      if (syntaxAuthority.source === 'stanza' && stanzaTokens) return m.buildStanzaHierarchicalTree(analysis.normalizedText, stanzaTokens)
      if (!structure) return m.buildCoreOnlyTree(core)
      const hybrid = m.mergeHybridPredicateStructure(analysis.normalizedText, core, structure, effectiveCoreSet)
      const supplementSpan = m.resolveSupplementSpan(analysis.normalizedText, core, rawCore, verification, hybrid)
      return m.buildHybridStructureTree(core, hybrid, supplementSpan, relations)
    }
    treeNodes = m.restoreMathRunsInStructureTree(buildFinalTree(), projection, trimmed)
    const targets = m.deriveTreeReadingTargets(treeNodes, analysis.normalizedText, projection, trimmed)
    try {
      const rg = await m.getReadingGuide({ provider, model, originalText: readingGuideText, sentenceCore: core, targets, temperature })
      expressionsStatus = rg.success ? 'success' : 'error'
      if (rg.success) readingGuide = rg.readingGuide
    } catch { expressionsStatus = 'error' }
    record.readingSupportMs = performance.now() - t1
  }
  record.display = {
    skeleton,
    tree: { shown: !coreFailure, nodes: treeNodes },
    vocabularyShown: !coreFailure,
    expressionsStatus,
    readingGuide,
    vocabulary: analysis.vocabulary,
    referenceTranslation: analysis.referenceTranslation,
  }
  return record
}
