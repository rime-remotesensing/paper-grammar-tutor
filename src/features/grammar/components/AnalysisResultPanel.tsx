import { useEffect, useReducer, useRef, useState } from 'react'
import { DEFAULT_TEMPERATURE } from '../../../config/settings'
import type { LLMProvider } from '../../../llm/types'
import type { VerifiedSentenceAnalysisWithSyntaxAuthority } from '../domain/analyzeSentenceWithSyntaxAuthority'
import { createRequestGuard } from '../../ocr/domain/requestGuard'
import { getReadingGuide } from '../domain/readingGuideService'
import { getPredicateStructure } from '../domain/predicateStructureService'
import { startReadingSupport } from '../domain/readingSupportOrchestrator'
import { applyFocusedWhereClauseRepair } from '../domain/whereClauseRelocation'
import { buildDisplayedStructureTree } from '../domain/syntaxDisplay'
import { buildSyntaxView, STATE_NOTICE, usesLegacyStructureCalls } from '../domain/syntax/syntaxView'
import { StructureTreeView } from './StructureTreeView'
import { TreeContextualReadingPanel } from './TreeContextualReadingPanel'
import type { ReadingGuide } from '../schemas/readingGuide.schema'
import type { PredicateStructure } from '../schemas/predicateStructure.schema'
import type { GroundedRelativeLinkRelation } from '../domain/relativeLinkGrounding'
import { isSentenceCoreFailure } from '../domain/sentenceCoreRecovery'
import type { StructureTreeNode } from '../domain/structureTree'
import { structureTreeNodeKey, structureTreeNodeSpan } from '../domain/treeReadingMatching'
import { activeTreeNodeKey, EMPTY_TREE_READING_INTERACTION, reduceTreeReadingInteraction } from '../domain/treeReadingInteraction'
import { findVocabularyForTreeNode, groundVocabularyForDisplay, vocabularyPartOfSpeechLabel } from '../domain/vocabularyPresentation'
import { restoreMathRunsInStructureTree } from '../domain/mathRunPresentation'
import { prepareExpressionsForDisplay } from '../domain/expressionPresentation'
import { projectAnalysisSpanToSourceHighlight } from '../domain/sourceSentenceHighlight'
import type { Projection } from '../domain/textProjection'
import { deriveTreeReadingTargets, findTreeReadingTargetForNode } from '../domain/treeReadingTargets'
import { isStructureTreeSuppliedByStanza, shouldShowPredicateStructureFailureWarning } from '../domain/structureFailurePresentation'
import type {
  ClauseKind,
  GrammaticalRole,
  ModifierKind,
  Span,
} from '../schemas/grammarAnalysis.schema'

interface AnalysisResultPanelProps {
  result: VerifiedSentenceAnalysisWithSyntaxAuthority
  /** Prototype 2.6G2.8B item 17: the true selected/typed source sentence (citations, equation
   * placeholders, and every scientific glyph intact) at the moment this result was produced --
   * distinct from `result.analysis.originalText`, the internal Stanza-facing projection. The
   * "英文" panel below displays THIS, never the projection. */
  sourceText: string
  /** Prototype 2.6G2.8E: the exact source->analysis character mapping captured at the same
   * moment as `sourceText`/`result` -- the authority for projecting an active Tree span back
   * to its true, exact source range (see sourceSentenceHighlight.ts's
   * projectAnalysisSpanToSourceHighlight). Text search is no longer used for this. */
  projection: Projection
  /** Prototype 2.6G2.8M2.2c -- source-faithful text for ReadingGuide/Ollama ONLY (citation
   * removal + equation-placeholder renaming + display-equation shielding, deliberately
   * WITHOUT the final math-run shielding step Stanza needs) -- see
   * grammarInputNormalization.ts's normalizeSentenceForReadingGuide. MATH_EXPR is a Stanza
   * syntax-shielding token; it must never leak into the ReadingGuide/Ollama prompt or its
   * generated output. */
  readingGuideText: string
  /** Phase 2A: projection of `readingGuideText` back to `sourceText` (absent only for callers
   * that predate it) -- lets ReadingGuide expressions, which are grounded against
   * `readingGuideText`, be filtered/restored by position like the Tree and Basic Skeleton. */
  readingGuideProjection?: Projection
  provider: LLMProvider
  model: string | null
}

const MODIFIER_KIND_LABEL: Record<ModifierKind, string> = {
  prepositionalPhrase: '前置詞句',
  participlePhrase: '分詞句',
  infinitivePhrase: '不定詞句',
  relativeClause: '関係詞節',
  adverbialPhrase: '副詞句',
  appositive: '同格',
  other: 'その他',
}

const CLAUSE_KIND_LABEL: Record<ClauseKind, string> = {
  nounClause: '名詞節',
  adjectiveClause: '形容詞節',
  adverbClause: '副詞節',
  other: 'その他',
}

const GRAMMATICAL_ROLE_LABEL: Record<GrammaticalRole, string> = {
  subject: '主語',
  object: '目的語',
  complement: '補語',
  modifier: '修飾',
  adverbial: '副詞的修飾',
  apposition: '同格',
  other: 'その他',
}

type AsyncStatus = 'idle' | 'loading' | 'success' | 'error'

function spanText(span: Span | null, placeholder = '(検出されませんでした)'): string {
  return span ? span.text : placeholder
}

function PhraseDependentRow({ label, text, connector }: { label: string; text: string; connector: string | null }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {connector && <span className="core-subject-head">{connector} </span>}
        {text}
      </dd>
    </>
  )
}

function findTreeNode(nodes: readonly StructureTreeNode[], key: string): StructureTreeNode | null {
  for (const node of nodes) {
    if (structureTreeNodeKey(node) === key) return node
    const child = findTreeNode(node.children, key)
    if (child) return child
  }
  return null
}

export function AnalysisResultPanel({ result, sourceText, projection, readingGuideText, readingGuideProjection, provider, model }: AnalysisResultPanelProps) {
  const { meta, analysis, rawCore, effectiveCore, effectiveCoreSet, verification, coreRepair } = result
  const { syntaxAuthority, stanzaTokens } = result
  const [userNote, setUserNote] = useState('')
  const [treeInteraction, dispatchTreeInteraction] = useReducer(
    reduceTreeReadingInteraction,
    EMPTY_TREE_READING_INTERACTION,
  )

  // Phase 1: `effectiveCore`/`effectiveCoreSet` come ONLY from the Stanza syntax authority (no
  // Qwen syntax fallback, no automatic forced-core recovery). `syntaxDisplayState` decides what
  // the Basic Skeleton / Structure Tree area may show; `coreFailure` now only distinguishes a
  // Stanza 'ok' core that still lacks S or V (e.g. an imperative) -- unchanged behaviour there.
  //
  // Prototype 2.3I item 20: every downstream consumer in this component (basic-core display,
  // pattern display, PredicateStructure/ReadingGuide cache keys, hybrid merger, structure
  // tree) uses `core` = effectiveCore, never rawCore/analysis.sentenceCore directly — a
  // confirmed_supplementary_ing verification already nulled the bogus complement there, and
  // an 'uncertain' verification leaves it equal to rawCore (never guess) but the UI below
  // still avoids presenting it with full confidence (see coreUncertain).
  const core = effectiveCore
  const coreFailure = isSentenceCoreFailure(core)
  const coreUncertain = verification.status === 'uncertain'
  // Phase 2B: the Basic Skeleton / Structure Tree display is derived from the CSR
  // (result.syntax): input kind, implied/uncertain subjects, five-pattern applicability and phrase
  // structure. Reading support is offered for every state. The pre-Phase-2B structure LLM calls
  // (PredicateStructure / where-clause / relative-link) are kept exactly for the inputs that used
  // them (an 'ok' core with S and V); every other input gets ReadingGuide alone, with Tree targets.
  const displayedTree = buildDisplayedStructureTree(analysis.normalizedText, syntaxAuthority, stanzaTokens, projection, result.syntax, effectiveCoreSet)
  const syntaxView = buildSyntaxView({
    syntaxAuthority,
    syntax: result.syntax,
    core,
    coreSet: effectiveCoreSet,
    coreUncertain,
    projection,
    sourceText,
    treeNotices: displayedTree.skeletonMismatches.length > 0 ? ['基本の骨格と文の構造で一致しない要素があります。解析結果の一部が不確実です。'] : [],
  })
  const showStructure = syntaxView.state === 'structure'
  const legacyStructureCalls = usesLegacyStructureCalls(syntaxAuthority, !coreFailure)
  const showReadingSupport = true

  // Prototype 2.6B6: PredicateStructure resolves first; ReadingGuide then receives compact
  // targets from the final repaired Tree. Status and stale-request guards remain separate
  // so ReadingGuide failure never removes an already-valid Tree.
  const [readingGuideStatus, setReadingGuideStatus] = useState<AsyncStatus>('idle')
  const [readingGuide, setReadingGuide] = useState<ReadingGuide | null>(null)
  const readingGuideGuardRef = useRef(createRequestGuard())

  const [structureStatus, setStructureStatus] = useState<AsyncStatus>('idle')
  // The PredicateStructure value itself is no longer read for display (Phase 1: no Qwen-syntax
  // Tree); only its status remains, for the loading indicator on the Stanza path.
  const [, setStructure] = useState<PredicateStructure | null>(null)
  const structureGuardRef = useRef(createRequestGuard())

  // Prototype 2.3O item 48: Focused Relative-Link is failure-independent from both of the
  // above — a technical failure (or the prefilter simply finding no candidate token, item
  // 16) just means `relations` stays empty; it never blocks/warns on top of the basic core
  // or the rest of the structure tree, and gets no dedicated status/retry UI (item 48: "警告
  // を大きく表示する必要なし").
  const [relations, setRelations] = useState<GroundedRelativeLinkRelation[]>([])
  const relativeLinkGuardRef = useRef(createRequestGuard())

  // Invalidate any in-flight/stale requests whenever the analysis result itself changes (a
  // genuinely new analysis, even if App.tsx's key-based remount didn't fire because the
  // sentence text happened to be identical) or the model changes mid-flight — Prototype
  // 2.1 item 20, reusing the same request-guard discipline as the OCR flow, now applied
  // independently to both services (item 27 — stale result discard for each).
  useEffect(() => {
    setReadingGuideStatus('idle')
    setReadingGuide(null)
    readingGuideGuardRef.current.next()
    setStructureStatus('idle')
    setStructure(null)
    structureGuardRef.current.next()
    setRelations([])
    relativeLinkGuardRef.current.next()
    dispatchTreeInteraction({ type: 'clearPin' })
  }, [result, model])

  // Phase 1: the Tree is the Stanza hierarchical Tree when the syntax status is 'ok' (and it
  // passes the grounding invariants), otherwise empty. The former PredicateStructure-driven
  // hybrid / core-only Tree builders (Qwen syntax) are no longer a display path.
  const buildFinalTree = (): StructureTreeNode[] => displayedTree.nodes

  // ReadingGuide alone (no PredicateStructure/relative-link call, since nothing would consume
  // it). Phase 2B: with the Tree's targets whenever a Tree is shown (phrase / imperative /
  // subordinate-only / non-finite inputs); with no targets otherwise (expressions only).
  const startIndependentReadingSupport = async () => {
    if (!model) return
    const readingGuideRequestId = readingGuideGuardRef.current.next()
    setReadingGuideStatus('loading')
    try {
      const outcome = await getReadingGuide({
        provider,
        model,
        originalText: readingGuideText,
        sentenceCore: core,
        targets: deriveTreeReadingTargets(
          restoreMathRunsInStructureTree(buildFinalTree(), projection, sourceText),
          analysis.normalizedText,
          projection,
          sourceText,
        ),
        temperature: DEFAULT_TEMPERATURE,
      })
      if (!readingGuideGuardRef.current.isCurrent(readingGuideRequestId)) return
      if (outcome.success) {
        setReadingGuide(outcome.readingGuide)
        setReadingGuideStatus('success')
      } else {
        setReadingGuideStatus('error')
      }
    } catch {
      if (!readingGuideGuardRef.current.isCurrent(readingGuideRequestId)) return
      setReadingGuideStatus('error')
    }
  }

  const handleStart = async () => {
    if (!model || !showReadingSupport) return
    if (!legacyStructureCalls) {
      await startIndependentReadingSupport()
      return
    }
    const readingGuideRequestId = readingGuideGuardRef.current.next()
    const structureRequestId = structureGuardRef.current.next()
    const relativeLinkRequestId = relativeLinkGuardRef.current.next()
    setReadingGuideStatus('loading')
    setStructureStatus('loading')

    const { structure: structurePromise, relativeLink: relativeLinkPromise } = startReadingSupport({
      provider,
      model,
      originalText: analysis.normalizedText,
      sentenceCore: core,
      temperature: DEFAULT_TEMPERATURE,
    })

    let nextStructure: PredicateStructure | null = null
    try {
      const outcome = await structurePromise
      if (!structureGuardRef.current.isCurrent(structureRequestId)) return
      if (outcome.success) {
        const repaired = await applyFocusedWhereClauseRepair({
          provider,
          model,
          temperature: DEFAULT_TEMPERATURE,
          sentence: analysis.normalizedText,
          sentenceCore: core,
          structure: outcome.structure,
        })
        if (!structureGuardRef.current.isCurrent(structureRequestId)) return
        nextStructure = repaired.structure
        setStructure(nextStructure)
        setStructureStatus('success')
      } else {
        setStructureStatus('error')
      }
    } catch {
      if (!structureGuardRef.current.isCurrent(structureRequestId)) return
      setStructureStatus('error')
    }

    let nextRelations: GroundedRelativeLinkRelation[] = []
    if (relativeLinkPromise) {
      try {
        const outcome = await relativeLinkPromise
        if (!relativeLinkGuardRef.current.isCurrent(relativeLinkRequestId)) return
        if (outcome.success) nextRelations = outcome.relations
      } catch {
        // A focused-link failure safely leaves the final Tree without focused relations.
      }
    }
    if (!relativeLinkGuardRef.current.isCurrent(relativeLinkRequestId)) return
    setRelations(nextRelations)

    const targets = deriveTreeReadingTargets(
      restoreMathRunsInStructureTree(buildFinalTree(), projection, sourceText),
      analysis.normalizedText,
      projection,
      sourceText,
    )
    try {
      const outcome = await getReadingGuide({
        provider,
        model,
        originalText: readingGuideText,
        sentenceCore: core,
        targets,
        temperature: DEFAULT_TEMPERATURE,
      })
      if (!readingGuideGuardRef.current.isCurrent(readingGuideRequestId)) return
      if (outcome.success) {
        setReadingGuide(outcome.readingGuide)
        setReadingGuideStatus('success')
      } else {
        setReadingGuideStatus('error')
      }
    } catch {
      if (!readingGuideGuardRef.current.isCurrent(readingGuideRequestId)) return
      setReadingGuideStatus('error')
    }
  }

  const handleRetryReadingGuide = async () => {
    if (!model || !showReadingSupport) return
    const requestId = readingGuideGuardRef.current.next()
    setReadingGuideStatus('loading')
    try {
      const outcome = await getReadingGuide({
        provider,
        model,
        originalText: readingGuideText,
        sentenceCore: core,
        targets: deriveTreeReadingTargets(
          restoreMathRunsInStructureTree(buildFinalTree(), projection, sourceText),
          analysis.normalizedText,
          projection,
          sourceText,
        ),
        temperature: DEFAULT_TEMPERATURE,
      })
      if (!readingGuideGuardRef.current.isCurrent(requestId)) return
      if (outcome.success) {
        setReadingGuide(outcome.readingGuide)
        setReadingGuideStatus('success')
      } else {
        setReadingGuideStatus('error')
      }
    } catch {
      if (!readingGuideGuardRef.current.isCurrent(requestId)) return
      setReadingGuideStatus('error')
    }
  }

  const handleRetryStructure = async () => {
    // A structure retry only exists where the legacy structure calls are made.
    if (!model || !legacyStructureCalls) return
    const requestId = structureGuardRef.current.next()
    const readingRequestId = readingGuideGuardRef.current.next()
    setStructureStatus('loading')
    setReadingGuideStatus('loading')
    let repairedStructure: PredicateStructure
    try {
      const outcome = await getPredicateStructure({
        provider,
        model,
        originalText: analysis.normalizedText,
        sentenceCore: core,
        temperature: DEFAULT_TEMPERATURE,
      })
      if (!structureGuardRef.current.isCurrent(requestId)) return
      if (!outcome.success) {
        setStructureStatus('error')
        setReadingGuideStatus('error')
        return
      }
      const repaired = await applyFocusedWhereClauseRepair({
        provider,
        model,
        temperature: DEFAULT_TEMPERATURE,
        sentence: analysis.normalizedText,
        sentenceCore: core,
        structure: outcome.structure,
      })
      if (!structureGuardRef.current.isCurrent(requestId)) return
      repairedStructure = repaired.structure
      setStructure(repairedStructure)
      setStructureStatus('success')
    } catch {
      if (!structureGuardRef.current.isCurrent(requestId)) return
      setStructureStatus('error')
      setReadingGuideStatus('error')
      return
    }

    const targets = deriveTreeReadingTargets(
      restoreMathRunsInStructureTree(buildFinalTree(), projection, sourceText),
      analysis.normalizedText,
      projection,
      sourceText,
    )
    try {
      const readingOutcome = await getReadingGuide({
        provider,
        model,
        originalText: readingGuideText,
        sentenceCore: core,
        targets,
        temperature: DEFAULT_TEMPERATURE,
      })
      if (!readingGuideGuardRef.current.isCurrent(readingRequestId)) return
      if (readingOutcome.success) {
        setReadingGuide(readingOutcome.readingGuide)
        setReadingGuideStatus('success')
      } else {
        setReadingGuideStatus('error')
      }
    } catch {
      if (!readingGuideGuardRef.current.isCurrent(readingRequestId)) return
      setReadingGuideStatus('error')
    }
  }

  // Prototype 2.6B6: Tree authority is resolved first, then the existing ReadingGuide call
  // writes notes for those targets. Hover, focus, and click perform exact local lookup only.
  useEffect(() => {
    if (model && showReadingSupport) void handleStart()
    // result/model are the analysis identity; provider is stable for one mounted App.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, model])

  // Prototype 2.6G2-F1: `effectiveCoreSet` always corresponds to `core` (`effectiveCore`), so
  // `getBasicSkeletonDisplayText` selecting from its `predicateCores[0]` is the same "primary"
  // predicate `core`'s V/IO/O/C were projected from (see `projectPrimaryCore`). See
  // basicSkeletonPresentation.ts for the citation-free-presentation-text-over-grounded-.text
  // fallback policy itself.

  // Phase 1: Stanza Tree only (see buildFinalTree); empty for every non-'skeleton' state.
  const rawTree = buildFinalTree()
  // Prototype 2.6G2.8M2.2a Track B: restores every text-bearing field of the tree so the
  // internal "MATH_EXPR" Stanza-shielding token (mathRunProjection.ts) can never be shown to
  // the user -- applied ONCE, here, before anything downstream (reading targets, vocabulary
  // matching, node rendering) ever sees the tree. `.start`/`.end` are untouched, so every
  // offset-based consumer below (activeSpan, source highlighting) is unaffected.
  const tree = restoreMathRunsInStructureTree(rawTree, projection, sourceText)

  // Prototype 2.6G2-D2: on the Stanza authority path, `tree` above is built directly from
  // Stanza (buildFinalTree's own early-return, unconditional on `structure`/`structureStatus`)
  // and every other visible consumer of the legacy PredicateStructure call (ReadingGuide
  // targets, relative-link relations) is likewise derived from THIS already-Stanza-built
  // `tree`, never from `structure` itself -- a PredicateStructure failure here has no visible
  // effect on anything the user is looking at, so it must not be shown as a Tree-level error.
  const structureTreeSuppliedByStanza = isStructureTreeSuppliedByStanza(syntaxAuthority.source, Boolean(stanzaTokens))
  const showPredicateStructureFailureWarning = shouldShowPredicateStructureFailureWarning(structureStatus, structureTreeSuppliedByStanza)

  const started = readingGuideStatus !== 'idle' || structureStatus !== 'idle'
  const activeKey = activeTreeNodeKey(treeInteraction)
  const activeNode = activeKey ? findTreeNode(tree, activeKey) : null
  const activeSpan = activeNode ? structureTreeNodeSpan(activeNode) : null
  const readingTargets = deriveTreeReadingTargets(tree, analysis.normalizedText, projection, sourceText)
  const activeReadingTarget = findTreeReadingTargetForNode(activeNode, readingTargets)
  const readingSteps = readingGuide?.readingSteps ?? []
  // Prototype 2.6G2.8M2.2c: `readingGuide.expressions` are now grounded against
  // `readingGuideText` (source-faithful, never MATH_EXPR-shielded -- see the ReadingGuide
  // call sites above), a DIFFERENT coordinate space than `projection` (which is
  // Stanza-facing/`analysis.normalizedText`-relative). MATH_EXPR can no longer appear in
  // ReadingGuide's own input at all, so the synthetic-range exclusion this used to need is
  // moot; passing `projection` here would compare mismatched coordinate spaces.
  // Phase 2A: the ReadingGuide text's OWN projection is passed instead (same coordinate space as
  // the expressions), so an expression containing the display-equation surrogate is shown with
  // the source equation, and one cutting through it is dropped.
  const displayedExpressions = prepareExpressionsForDisplay(readingGuide?.expressions ?? [], undefined, readingGuideProjection, sourceText)
  const groundedVocabulary = groundVocabularyForDisplay(analysis.vocabulary, analysis.normalizedText, projection, sourceText)
  const displayedVocabulary = activeSpan
    ? findVocabularyForTreeNode(activeSpan, groundedVocabulary)
    : groundedVocabulary
  const sourceHighlight = projectAnalysisSpanToSourceHighlight(sourceText, projection, activeSpan)

  return (
    <div className="analysis-result">
      {!meta.schemaValid && (
        <div className="analysis-warning" role="alert">
          解析結果を正しく取得できませんでした。以下は表示できる範囲の情報です。
        </div>
      )}

      <section>
        <h2>基本の骨格</h2>
        {!showStructure ? (
          <p className="analysis-warning" role="alert">
            {STATE_NOTICE[syntaxView.state as Exclude<typeof syntaxView.state, 'structure'>]}
          </p>
        ) : (
          <>
            {coreUncertain && syntaxView.clause && (
              <p className="analysis-warning" role="alert">
                文の骨格の一部を確定できませんでした。
              </p>
            )}
            <p className="syntax-kind">
              入力の種類：<strong>{syntaxView.kindLabel}</strong>
            </p>
            {syntaxView.notices.map((notice) => (
              <p key={notice} className="empty-note">{notice}</p>
            ))}
            {syntaxView.clause && (
              <>
                {syntaxView.clause.heading && <p className="syntax-clause-heading">{syntaxView.clause.heading}</p>}
                <dl className="core-compact">
                  {syntaxView.clause.subject.mode !== 'notApplicable' && (
                    <>
                      <dt>S</dt>
                      <dd>
                        {syntaxView.clause.subject.mode === 'overt' ? (
                          <>
                            {syntaxView.clause.subject.text}
                            {syntaxView.clause.subject.head !== null && <span className="core-subject-head">（{syntaxView.clause.subject.head}）</span>}
                          </>
                        ) : (
                          <span className="core-implied-element">{syntaxView.clause.subject.text}</span>
                        )}
                      </dd>
                    </>
                  )}
                  <dt>V</dt>
                  <dd>{syntaxView.clause.verb ?? spanText(core.verb)}</dd>
                  {syntaxView.clause.indirectObject && (
                    <>
                      <dt>IO</dt>
                      <dd>{syntaxView.clause.indirectObject}</dd>
                    </>
                  )}
                  {syntaxView.clause.object && (
                    <>
                      <dt>O</dt>
                      <dd>{syntaxView.clause.object}</dd>
                    </>
                  )}
                  {syntaxView.clause.complement && (
                    <>
                      <dt>C</dt>
                      <dd>{syntaxView.clause.complement}</dd>
                    </>
                  )}
                  <dt>型</dt>
                  <dd>{syntaxView.clause.patternText}</dd>
                </dl>
              </>
            )}
            {syntaxView.phrase && (
              <dl className="core-compact">
                {syntaxView.phrase.preposition && (
                  <>
                    <dt>前置詞</dt>
                    <dd>{syntaxView.phrase.preposition}</dd>
                  </>
                )}
                {syntaxView.phrase.headPhrase !== syntaxView.phrase.headWord && (
                  <>
                    <dt>中心の名詞句</dt>
                    <dd>{syntaxView.phrase.headPhrase}</dd>
                  </>
                )}
                <dt>中心語</dt>
                <dd>{syntaxView.phrase.headWord}</dd>
                {syntaxView.phrase.dependents.map((d) => (
                  <PhraseDependentRow key={`${d.label}:${d.text}`} label={d.label} text={d.text} connector={d.connector} />
                ))}
              </dl>
            )}
          </>
        )}
      </section>

      {showReadingSupport && started && (
        <section>
          <div className="source-reference">
            <h2>英文</h2>
            <p className="source-reference-text">
              {sourceHighlight.activeRuns.length === 0 ? (
                sourceHighlight.sourceText
              ) : (
                <>
                  {sourceHighlight.activeRuns.map((run, index) => {
                    const previousEnd = index === 0 ? 0 : sourceHighlight.activeRuns[index - 1].end
                    return (
                      <span key={`${run.start}-${run.end}`}>
                        {sourceHighlight.sourceText.slice(previousEnd, run.start)}
                        <mark className="source-active-span">{sourceHighlight.sourceText.slice(run.start, run.end)}</mark>
                      </span>
                    )
                  })}
                  {sourceHighlight.sourceText.slice(sourceHighlight.activeRuns[sourceHighlight.activeRuns.length - 1].end)}
                </>
              )}
            </p>
            <p className="source-reference-note">選択した原文です。文構造の要素によっては、この原文中でハイライトされない場合があります。</p>
          </div>
          <h2>文の構造</h2>
          {showStructure && tree.length > 0 ? (
          <>
          <StructureTreeView
            nodes={tree}
            sentence={analysis.normalizedText}
            multipleRelations={relations.length > 1}
            structuredSyntax={syntaxAuthority.source === 'stanza'}
            activeNodeKey={activeKey}
            pinnedNodeKey={treeInteraction.pinnedKey}
            onPreview={(node) => dispatchTreeInteraction({ type: 'preview', key: structureTreeNodeKey(node) })}
            onLeave={(node) => dispatchTreeInteraction({ type: 'leave', key: structureTreeNodeKey(node) })}
            onTogglePin={(node) => dispatchTreeInteraction({ type: 'togglePin', key: structureTreeNodeKey(node) })}
            onClearPin={() => dispatchTreeInteraction({ type: 'clearPin' })}
          />
          {structureStatus === 'loading' && <p className="empty-note">構造を解析中…</p>}
          {showPredicateStructureFailureWarning && (
            <>
              <p className="analysis-warning" role="alert">
                詳細な文構造を作成できませんでした
              </p>
              <button type="button" onClick={() => void handleRetryStructure()}>
                構造を再試行
              </button>
            </>
          )}
          <TreeContextualReadingPanel
            hasActiveNode={activeNode !== null}
            activeTarget={activeReadingTarget}
            readingGuideStatus={readingGuideStatus}
            readingSteps={readingSteps}
            onRetry={() => void handleRetryReadingGuide()}
          />
          </>
          ) : (
            <p className="empty-note">文の構造は表示しません（理由は「基本の骨格」を参照してください）。</p>
          )}

          <div className="contextual-vocabulary">
            <h3>{activeSpan ? 'この部分の語彙' : '語彙'}</h3>
            {displayedVocabulary.length === 0 ? (
              <p className="empty-note">
                {activeSpan ? 'この部分には特に確認する語彙はありません。' : '重要語彙は検出されませんでした。'}
              </p>
            ) : (
              <ul className="card-list vocabulary-cards">
                {displayedVocabulary.map((v) => (
                  <li key={`${v.start}:${v.end}`}>
                    <p className="vocabulary-card-heading">
                      <span className="card-title">{v.word}</span>
                      <span className="vocabulary-pos">{vocabularyPartOfSpeechLabel(v.partOfSpeech)}</span>
                    </p>
                    <p>{v.contextualMeaning}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      <section className="expression-section">
        <h2>表現・語法</h2>
        {(readingGuideStatus === 'idle' || readingGuideStatus === 'loading') && (
          <p className="empty-note">表現を解析中…</p>
        )}
        {readingGuideStatus === 'error' && (
          <>
            <p className="analysis-warning" role="alert">表現・語法を作成できませんでした。</p>
            <button type="button" onClick={() => void handleRetryReadingGuide()}>再試行</button>
          </>
        )}
        {readingGuideStatus === 'success' && displayedExpressions.length === 0 && (
          <p className="empty-note">この文には特に取り上げる表現・語法はありません。</p>
        )}
        {displayedExpressions.length > 0 && (
          <ul className="card-list expression-cards">
            {displayedExpressions.map((expression) => (
              <li key={expression.pattern}>
                <p className="card-title">{expression.pattern}</p>
                <p>{expression.meaning}</p>
                <p className="empty-note">{expression.function}</p>
                <p className="expression-examples">{expression.examples.join(' / ')}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>あなた自身の解釈（メモ）</h2>
        <textarea
          rows={3}
          value={userNote}
          onChange={(e) => setUserNote(e.target.value)}
          placeholder="参考訳を見る前に、自分なりの理解をここに書いてみましょう。"
        />
      </section>

      <section>
        <details>
          <summary>参考訳（必要な場合のみ開く）</summary>
          <p>{analysis.referenceTranslation ?? '生成されていません。'}</p>
        </details>
      </section>

      <details className="meta-details">
        <summary>従来の解析情報（デバッグ用）</summary>
        <section>
          <h2>修飾関係</h2>
          {analysis.modifiers.length === 0 ? (
            <p className="empty-note">特筆すべき修飾関係はありません。</p>
          ) : (
            <ul className="card-list">
              {analysis.modifiers.map((m, i) => (
                <li key={i}>
                  <p className="card-title">{m.phrase.text}</p>
                  <p>
                    種類: {MODIFIER_KIND_LABEL[m.kind]} / 修飾先: {spanText(m.target, '不明')}
                  </p>
                  <p>{m.explanation}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2>節</h2>
          {analysis.clauses.length === 0 ? (
            <p className="empty-note">従属節は検出されませんでした。</p>
          ) : (
            <ul className="card-list">
              {analysis.clauses.map((c, i) => (
                <li key={i}>
                  <p className="card-title">{c.span.text}</p>
                  <p>
                    種類: {CLAUSE_KIND_LABEL[c.kind]} / 役割: {GRAMMATICAL_ROLE_LABEL[c.grammaticalRole]}
                  </p>
                  <p>{c.roleExplanation}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {analysis.phrases.length > 0 && (
          <section>
            <h2>熟語・定型表現</h2>
            <ul className="card-list">
              {analysis.phrases.map((p, i) => (
                <li key={i}>
                  <p className="card-title">{p.span.text}</p>
                  <p>{p.meaning}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

      </details>

      <details className="meta-details">
        <summary>解析メタ情報（デバッグ用）</summary>
        <dl>
          <dt>confidence</dt>
          <dd>{analysis.confidence.toFixed(2)}</dd>
          <dt>schemaValid</dt>
          <dd>{String(meta.schemaValid)}</dd>
          <dt>regenerated</dt>
          <dd>{String(meta.regenerated)}</dd>
          <dt>elapsedMs</dt>
          <dd>{Math.round(meta.elapsedMs)}</dd>
          {meta.parseError && (
            <>
              <dt>parseError</dt>
              <dd>{meta.parseError}</dd>
            </>
          )}
          <dt>coreRepair</dt>
          <dd>
            {coreRepair.failureReason} → {coreRepair.strategy} ({coreRepair.status})
          </dd>
          <dt>complementVerification</dt>
          <dd>
            {verification.status}
            {verification.classification && ` (${verification.classification} / ${verification.reasonCode})`}
          </dd>
          {verification.status === 'confirmed_supplementary_ing' && (
            <>
              <dt>rawC（検証前・置換前）</dt>
              <dd>{rawCore.complement?.text ?? 'null'}</dd>
            </>
          )}
        </dl>
        {analysis.needsMoreContext && (
          <p className="empty-note">前後の文脈があるとより正確に解析できる可能性があります。</p>
        )}
        {analysis.uncertainties.length > 0 && (
          <ul>
            {analysis.uncertainties.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        )}
      </details>
    </div>
  )
}
