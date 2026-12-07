import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { DEFAULT_TEMPERATURE } from '../../../config/settings'
import type { LLMProvider } from '../../../llm/types'
import type { AnalysisSession } from '../domain/analysisSession'
import type { SyntaxAuthorityMeta } from '../domain/analyzeSentenceWithSyntaxAuthority'
import { createRequestGuard } from '../../ocr/domain/requestGuard'
import { getReadingGuide } from '../domain/readingGuideService'
import { startReadingSupport } from '../domain/readingSupportOrchestrator'
import { applyFocusedWhereClauseRepair } from '../domain/whereClauseRelocation'
import { buildDisplayedStructureTree } from '../domain/syntaxDisplay'
import { buildSyntaxView, STATE_NOTICE, usesLegacyStructureCalls } from '../domain/syntax/syntaxView'
import { StructureTreeView } from './StructureTreeView'
import { TreeContextualReadingPanel } from './TreeContextualReadingPanel'
import type { ReadingGuide } from '../schemas/readingGuide.schema'
import { isSentenceCoreFailure } from '../domain/sentenceCoreRecovery'
import { projectPrimaryCore } from '../domain/sentenceCoreSet'
import type { StructureTreeNode } from '../domain/structureTree'
import { structureTreeNodeKey, structureTreeNodeSpan } from '../domain/treeReadingMatching'
import { activeTreeNodeKey, EMPTY_TREE_READING_INTERACTION, reduceTreeReadingInteraction } from '../domain/treeReadingInteraction'
import { findVocabularyForTreeNode, groundVocabularyForDisplay, vocabularyPartOfSpeechLabel } from '../domain/vocabularyPresentation'
import { restoreMathRunsInStructureTree } from '../domain/mathRunPresentation'
import { prepareExpressionsForDisplay } from '../domain/expressionPresentation'
import { projectAnalysisSpanToSourceHighlight } from '../domain/sourceSentenceHighlight'
import type { Projection } from '../domain/textProjection'
import { deriveTreeReadingTargets, findTreeReadingTargetForNode } from '../domain/treeReadingTargets'
import type {
  ClauseKind,
  GrammaticalRole,
  ModifierKind,
  SentenceCoreSet,
  Span,
} from '../schemas/grammarAnalysis.schema'

interface AnalysisResultPanelProps {
  /** Phase 2C: one analysis request (analysisSession.ts), progressively filled by the syntax
   * track (Basic Skeleton / Structure Tree / source highlight) and the grammar track
   * (vocabulary / translation / debug fields). App.tsx renders this panel only once the
   * projections are chosen, and keys it on the source sentence, so progressive updates of the
   * same request never remount it. */
  session: AnalysisSession
  /** The exact source->analysis character mapping captured with the request (Prototype
   * 2.6G2.8E): the authority for projecting a Tree span back to the source sentence. */
  projection: Projection
  /** Phase 2A: projection of the source-faithful ReadingGuide text (Prototype 2.6G2.8M2.2c --
   * no MATH_EXPR), the coordinate space of the ReadingGuide expressions. */
  readingGuideProjection: Projection
  provider: LLMProvider
  model: string | null
  /** Re-runs only the grammar track (vocabulary / translation) of this request. */
  onRetryGrammar: () => void
  onNoteChange: (note: string) => void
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

/** Shown when the syntax track itself failed (a programming error, not a service outage --
 * a service outage is a normal 'service-unavailable' syntax result). */
const FAILED_SYNTAX_AUTHORITY: SyntaxAuthorityMeta = { source: 'unavailable', status: 'service-unavailable', unavailableReason: 'syntax track error', rejectedElements: [] }
const EMPTY_CORE_SET: SentenceCoreSet = { subject: null, subjectHead: null, predicateCores: [] }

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

export function AnalysisResultPanel({ session, projection, readingGuideProjection, provider, model, onRetryGrammar, onNoteChange }: AnalysisResultPanelProps) {
  const sourceText = session.sourceText
  const readingGuideText = readingGuideProjection.text
  const [treeInteraction, dispatchTreeInteraction] = useReducer(
    reduceTreeReadingInteraction,
    EMPTY_TREE_READING_INTERACTION,
  )

  // ---- syntax track (Stanza -> CSR; no LLM) ------------------------------------------------
  // Phase 2C: everything in the Basic Skeleton / Structure Tree / source-highlight area comes
  // from the syntax track alone, and is shown as soon as it settles. Qwen's own core, its
  // complement verification and its repairs are NOT inputs here (debug display only) -- in
  // Phase 2B an 'uncertain' Qwen complement verification still turned the Stanza pattern into
  // 「未確定」; that path is removed (coreUncertain is always false for the CSR display).
  const syntaxValue = session.syntax.value
  const syntaxSettled = session.syntax.status !== 'loading'
  const syntaxFailed = session.syntax.status === 'error'
  const analysisText = syntaxValue?.analysisText ?? projection.text
  const syntaxAuthority = syntaxValue?.syntaxAuthority ?? FAILED_SYNTAX_AUTHORITY
  const stanzaTokens = syntaxValue?.stanzaTokens ?? null
  const effectiveCoreSet = syntaxValue?.coreSet ?? EMPTY_CORE_SET
  const core = useMemo(() => syntaxValue?.core ?? projectPrimaryCore(EMPTY_CORE_SET), [syntaxValue])
  const coreFailure = isSentenceCoreFailure(core)
  const displayedTree = useMemo(
    () => buildDisplayedStructureTree(analysisText, syntaxAuthority, stanzaTokens, projection, syntaxValue?.syntax ?? null, effectiveCoreSet),
    // the syntax track result is the identity of everything above
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syntaxValue, projection],
  )
  const syntaxView = useMemo(() => buildSyntaxView({
    syntaxAuthority,
    syntax: syntaxValue?.syntax ?? null,
    core,
    coreSet: effectiveCoreSet,
    coreUncertain: false,
    projection,
    sourceText,
    treeNotices: displayedTree.skeletonMismatches.length > 0 ? ['基本の骨格と文の構造で一致しない要素があります。解析結果の一部が不確実です。'] : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [syntaxValue, projection, sourceText, displayedTree])
  const showStructure = syntaxSettled && syntaxView.state === 'structure'
  const legacyStructureCalls = usesLegacyStructureCalls(syntaxAuthority, !coreFailure)
  // Prototype 2.6G2.8M2.2a Track B: every text-bearing field of the Tree is restored once, here,
  // so the internal "MATH_EXPR" token is never shown; offsets are untouched.
  const tree = useMemo(() => restoreMathRunsInStructureTree(displayedTree.nodes, projection, sourceText), [displayedTree, projection, sourceText])

  // ---- grammar track (Qwen: vocabulary, reference translation, debug fields) ----------------
  const grammarStatus = session.grammar.status
  const grammar = session.grammar.value

  // ---- ReadingGuide (expressions + reading steps); needs only the settled syntax track -------
  const [readingGuideStatus, setReadingGuideStatus] = useState<AsyncStatus>('idle')
  const [readingGuide, setReadingGuide] = useState<ReadingGuide | null>(null)
  const readingGuideGuardRef = useRef(createRequestGuard())
  // The legacy structure calls (PredicateStructure / where-clause / relative-link) are still
  // made where Phase 2B made them, but nothing they return is displayed (the Tree is the Stanza
  // Tree); removing them is Phase 3. They now run AFTER ReadingGuide, so the serial Ollama
  // queue never makes a visible result wait for them.
  const legacyGuardRef = useRef(createRequestGuard())

  const readingTargetsFor = () => deriveTreeReadingTargets(tree, analysisText, projection, sourceText)

  const runReadingGuide = async (requestId: number): Promise<void> => {
    if (!model) return
    setReadingGuideStatus('loading')
    try {
      const outcome = await getReadingGuide({
        provider,
        model,
        originalText: readingGuideText,
        sentenceCore: core,
        targets: readingTargetsFor(),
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

  const runLegacyStructureCalls = async (requestId: number): Promise<void> => {
    if (!model || !legacyStructureCalls) return
    const { structure: structurePromise, relativeLink: relativeLinkPromise } = startReadingSupport({
      provider,
      model,
      originalText: analysisText,
      sentenceCore: core,
      temperature: DEFAULT_TEMPERATURE,
    })
    try {
      const outcome = await structurePromise
      if (!legacyGuardRef.current.isCurrent(requestId)) return
      if (outcome.success) {
        await applyFocusedWhereClauseRepair({
          provider,
          model,
          temperature: DEFAULT_TEMPERATURE,
          sentence: analysisText,
          sentenceCore: core,
          structure: outcome.structure,
        })
      }
    } catch {
      // not displayed; a failure has no visible effect
    }
    if (relativeLinkPromise) {
      try { await relativeLinkPromise } catch { /* not displayed */ }
    }
  }

  // Starts once the syntax track has settled (ready OR failed: ReadingGuide still runs, with no
  // Tree targets, when there is no structure), and again only for a new syntax result / model.
  // Grammar-track progress never restarts it, and never resets the Tree pin.
  useEffect(() => {
    setReadingGuideStatus('idle')
    setReadingGuide(null)
    const readingGuideRequestId = readingGuideGuardRef.current.next()
    const legacyRequestId = legacyGuardRef.current.next()
    dispatchTreeInteraction({ type: 'clearPin' })
    if (!model || !syntaxSettled) return
    void (async () => {
      await runReadingGuide(readingGuideRequestId)
      if (readingGuideGuardRef.current.isCurrent(readingGuideRequestId)) await runLegacyStructureCalls(legacyRequestId)
    })()
    // syntaxValue / syntaxSettled / model are the identity of this reading support run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syntaxValue, syntaxSettled, model])

  const handleRetryReadingGuide = () => {
    void runReadingGuide(readingGuideGuardRef.current.next())
  }

  const activeKey = activeTreeNodeKey(treeInteraction)
  const activeNode = activeKey ? findTreeNode(tree, activeKey) : null
  const activeSpan = activeNode ? structureTreeNodeSpan(activeNode) : null
  const readingTargets = useMemo(() => deriveTreeReadingTargets(tree, analysisText, projection, sourceText), [tree, analysisText, projection, sourceText])
  const activeReadingTarget = findTreeReadingTargetForNode(activeNode, readingTargets)
  const readingSteps = readingGuide?.readingSteps ?? []
  // Prototype 2.6G2.8M2.2c / Phase 2A: ReadingGuide expressions are grounded against the
  // ReadingGuide text, so its own projection is passed (same coordinate space).
  const displayedExpressions = prepareExpressionsForDisplay(readingGuide?.expressions ?? [], undefined, readingGuideProjection, sourceText)
  // Vocabulary spans are relative to the grammar track's normalized text.
  const groundedVocabulary = useMemo(
    () => (grammar ? groundVocabularyForDisplay(grammar.analysis.vocabulary, grammar.analysis.normalizedText, projection, sourceText) : []),
    [grammar, projection, sourceText],
  )
  const displayedVocabulary = activeSpan
    ? findVocabularyForTreeNode(activeSpan, groundedVocabulary)
    : groundedVocabulary
  const sourceHighlight = projectAnalysisSpanToSourceHighlight(sourceText, projection, activeSpan)

  return (
    <div className="analysis-result">
      <section>
        <h2>基本の骨格</h2>
        {!syntaxSettled ? (
          <p className="empty-note" role="status">構文を解析中…</p>
        ) : syntaxFailed ? (
          <p className="analysis-warning" role="alert">
            構文解析中にエラーが発生したため、文の骨格と構造は表示できません。語彙・表現は引き続き確認できます。
          </p>
        ) : !showStructure ? (
          <p className="analysis-warning" role="alert">
            {STATE_NOTICE[syntaxView.state as Exclude<typeof syntaxView.state, 'structure'>]}
          </p>
        ) : (
          <>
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

      {syntaxSettled && (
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
            sentence={analysisText}
            // Phase 2C: the relative-link LLM output is not applied to the Stanza Tree, so it no
            // longer reaches the Tree display at all (it only toggled relation markers here).
            multipleRelations={false}
            structuredSyntax={syntaxAuthority.source === 'stanza'}
            activeNodeKey={activeKey}
            pinnedNodeKey={treeInteraction.pinnedKey}
            onPreview={(node) => dispatchTreeInteraction({ type: 'preview', key: structureTreeNodeKey(node) })}
            onLeave={(node) => dispatchTreeInteraction({ type: 'leave', key: structureTreeNodeKey(node) })}
            onTogglePin={(node) => dispatchTreeInteraction({ type: 'togglePin', key: structureTreeNodeKey(node) })}
            onClearPin={() => dispatchTreeInteraction({ type: 'clearPin' })}
          />
          <TreeContextualReadingPanel
            hasActiveNode={activeNode !== null}
            activeTarget={activeReadingTarget}
            readingGuideStatus={readingGuideStatus}
            readingSteps={readingSteps}
            onRetry={handleRetryReadingGuide}
          />
          </>
          ) : (
            <p className="empty-note">文の構造は表示しません（理由は「基本の骨格」を参照してください）。</p>
          )}

          <div className="contextual-vocabulary">
            <h3>{activeSpan ? 'この部分の語彙' : '語彙'}</h3>
            {grammarStatus === 'loading' ? (
              <p className="empty-note" role="status">語彙を生成中…</p>
            ) : grammarStatus === 'error' ? (
              <>
                <p className="analysis-warning" role="alert">語彙・参考訳を作成できませんでした。{session.grammar.error ? `（${session.grammar.error}）` : ''}</p>
                <button type="button" onClick={onRetryGrammar}>再試行</button>
              </>
            ) : displayedVocabulary.length === 0 ? (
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
            {grammar && !grammar.meta.schemaValid && (
              <p className="analysis-warning" role="alert">語彙・参考訳の生成結果を正しく取得できませんでした。表示できる範囲の情報です。</p>
            )}
          </div>
        </section>
      )}

      <section className="expression-section">
        <h2>表現・語法</h2>
        {(readingGuideStatus === 'idle' || readingGuideStatus === 'loading') && (
          <p className="empty-note" role="status">表現を解析中…</p>
        )}
        {readingGuideStatus === 'error' && (
          <>
            <p className="analysis-warning" role="alert">表現・語法を作成できませんでした。</p>
            <button type="button" onClick={handleRetryReadingGuide}>再試行</button>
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
          value={session.note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder="参考訳を見る前に、自分なりの理解をここに書いてみましょう。"
        />
      </section>

      <section>
        <details>
          <summary>参考訳（必要な場合のみ開く）</summary>
          {grammarStatus === 'loading' ? (
            <p className="empty-note" role="status">参考訳を生成中…</p>
          ) : grammarStatus === 'error' ? (
            <>
              <p className="analysis-warning" role="alert">参考訳を作成できませんでした。</p>
              <button type="button" onClick={onRetryGrammar}>再試行</button>
            </>
          ) : (
            <p>{grammar?.analysis.referenceTranslation ?? '生成されていません。'}</p>
          )}
        </details>
      </section>

      {grammar && (
      <>
      <details className="meta-details">
        <summary>従来の解析情報（デバッグ用）</summary>
        <section>
          <h2>修飾関係</h2>
          {grammar.analysis.modifiers.length === 0 ? (
            <p className="empty-note">特筆すべき修飾関係はありません。</p>
          ) : (
            <ul className="card-list">
              {grammar.analysis.modifiers.map((m, i) => (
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
          {grammar.analysis.clauses.length === 0 ? (
            <p className="empty-note">従属節は検出されませんでした。</p>
          ) : (
            <ul className="card-list">
              {grammar.analysis.clauses.map((c, i) => (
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

        {grammar.analysis.phrases.length > 0 && (
          <section>
            <h2>熟語・定型表現</h2>
            <ul className="card-list">
              {grammar.analysis.phrases.map((p, i) => (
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
          <dd>{grammar.analysis.confidence.toFixed(2)}</dd>
          <dt>schemaValid</dt>
          <dd>{String(grammar.meta.schemaValid)}</dd>
          <dt>regenerated</dt>
          <dd>{String(grammar.meta.regenerated)}</dd>
          <dt>elapsedMs</dt>
          <dd>{Math.round(grammar.meta.elapsedMs)}</dd>
          {grammar.meta.parseError && (
            <>
              <dt>parseError</dt>
              <dd>{grammar.meta.parseError}</dd>
            </>
          )}
          <dt>coreRepair</dt>
          <dd>
            {grammar.coreRepair.failureReason} → {grammar.coreRepair.strategy} ({grammar.coreRepair.status})
          </dd>
          <dt>complementVerification</dt>
          <dd>
            {grammar.verification.status}
            {grammar.verification.classification && ` (${grammar.verification.classification} / ${grammar.verification.reasonCode})`}
          </dd>
          {grammar.verification.status === 'confirmed_supplementary_ing' && (
            <>
              <dt>rawC（検証前・置換前）</dt>
              <dd>{grammar.rawCore.complement?.text ?? 'null'}</dd>
            </>
          )}
        </dl>
        {grammar.analysis.needsMoreContext && (
          <p className="empty-note">前後の文脈があるとより正確に解析できる可能性があります。</p>
        )}
        {grammar.analysis.uncertainties.length > 0 && (
          <ul>
            {grammar.analysis.uncertainties.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        )}
      </details>
      </>
      )}
    </div>
  )
}
