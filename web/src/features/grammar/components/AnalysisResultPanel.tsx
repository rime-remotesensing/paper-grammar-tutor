import { Fragment, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { DEFAULT_TEMPERATURE } from '../../../config/settings'
import type { LLMProvider } from '../../../llm/types'
import type { AnalysisSession } from '../domain/analysisSession'
import type { SyntaxAuthorityMeta } from '../domain/syntaxTrack'
import { createRequestGuard } from '../../ocr/domain/requestGuard'
import { getReadingGuide } from '../domain/readingGuideService'
import { buildDisplayedStructureTree } from '../domain/syntaxDisplay'
import { buildSyntaxView, STATE_NOTICE } from '../domain/syntax/syntaxView'
import { StructureTreeView } from './StructureTreeView'
import { MathText } from '../../math/MathText'
import { TreeContextualReadingPanel } from './TreeContextualReadingPanel'
import type { ReadingGuide } from '../schemas/readingGuide.schema'
import { projectPrimaryCore } from '../domain/sentenceCoreSet'
import type { StructureTreeNode } from '../domain/structureTree'
import { structureTreeNodeKey, structureTreeNodeSpan } from '../domain/treeReadingMatching'
import { activeTreeNodeKey, EMPTY_TREE_READING_INTERACTION, reduceTreeReadingInteraction } from '../domain/treeReadingInteraction'
import { filterExpressionsByParse, presentVocabulary, vocabularyForTreeSpan } from '../domain/learningSupportPresentation'
import { restoreMathRunsInStructureTree } from '../domain/mathRunPresentation'
import { prepareExpressionsForDisplay } from '../domain/expressionPresentation'
import { translationSourceLabel } from '../domain/translationModel'
import { projectAnalysisSpanToSourceHighlight } from '../domain/sourceSentenceHighlight'
import type { Projection } from '../domain/textProjection'
import { findTreeReadingTargetForNode } from '../domain/treeReadingTargets'
import { deriveReadingGuideRequest } from '../domain/readingTargetSyntax'
import type { SentenceCoreSet, Span } from '../schemas/grammarAnalysis.schema'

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
  /** Phase 3C: projection of the text every LLM call receives (llmInputProjection.ts: source-
   * faithful mathematics, "[EQUATION_n]" for display equations) -- the coordinate space of the
   * vocabulary and of the Reading Guide expressions. */
  llmProjection: Projection
  provider: LLMProvider
  model: string | null
  /** Re-runs only the grammar track (vocabulary / translation) of this request. */
  onRetryGrammar: () => void
  onNoteChange: (note: string) => void
  /** 'columns' (Text mode's wide workspace) groups the same sections into three columns; the
   * default 'single' is one column (PDF mode's side pane, Floating Analysis). */
  arrangement?: 'single' | 'columns'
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
        <MathText text={text} inlineDisplay />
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

export function AnalysisResultPanel({ session, projection, llmProjection, provider, model, onRetryGrammar, onNoteChange, arrangement = 'single' }: AnalysisResultPanelProps) {
  const sourceText = session.sourceText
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
  // Prototype 2.6G2.8M2.2a Track B: every text-bearing field of the Tree is restored once, here,
  // so the internal "MATH_EXPR" token is never shown; offsets are untouched.
  const tree = useMemo(() => restoreMathRunsInStructureTree(displayedTree.nodes, projection, sourceText), [displayedTree, projection, sourceText])

  // ---- learning-support track (Qwen: vocabulary + reference translation; Phase 3A) ----------
  const grammarStatus = session.grammar.status
  const grammar = session.grammar.value

  // ---- ReadingGuide (expressions + reading steps); needs only the settled syntax track -------
  const [readingGuideStatus, setReadingGuideStatus] = useState<AsyncStatus>('idle')
  const [readingGuide, setReadingGuide] = useState<ReadingGuide | null>(null)
  const readingGuideGuardRef = useRef(createRequestGuard())

  // Phase 3C: the Reading Guide request -- LLM text, Tree targets WITH parse facts (a whole
  // prepositional phrase is one target), and the parsed-words line (readingTargetSyntax.ts).
  const readingGuideRequest = useMemo(
    () => deriveReadingGuideRequest({ session, tree, sourceText }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the syntax result / projections are the identity
    [tree, session.syntax, session.projection, session.llmProjection, sourceText],
  )

  // Phase 3E: the AbortController of the running Reading Guide request; aborted when a newer run
  // starts, on retry, and when the panel unmounts (a new sentence, a clear, Floating toggle). The
  // shared LLM call survives a quick remount (llm/abortableCache.ts grace period).
  const readingGuideAbortRef = useRef<AbortController | null>(null)

  const runReadingGuide = async (requestId: number): Promise<void> => {
    if (!model) return
    readingGuideAbortRef.current?.abort()
    const controller = new AbortController()
    readingGuideAbortRef.current = controller
    setReadingGuideStatus('loading')
    try {
      const outcome = await getReadingGuide({
        provider,
        model,
        ...readingGuideRequest.params,
        temperature: DEFAULT_TEMPERATURE,
        signal: controller.signal,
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

  // Starts once the syntax track has settled (ready OR failed: ReadingGuide still runs, with no
  // Tree targets, when there is no structure), and again only for a new syntax result / model.
  // Grammar-track progress never restarts it, and never resets the Tree pin.
  useEffect(() => {
    setReadingGuideStatus('idle')
    setReadingGuide(null)
    const readingGuideRequestId = readingGuideGuardRef.current.next()
    dispatchTreeInteraction({ type: 'clearPin' })
    if (!model || !syntaxSettled) return
    void runReadingGuide(readingGuideRequestId)
    return () => {
      // a newer run / unmount: this run's LLM work is no longer needed
      readingGuideAbortRef.current?.abort()
      readingGuideAbortRef.current = null
    }
    // syntaxValue / syntaxSettled / model are the identity of this reading support run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syntaxValue, syntaxSettled, model])

  const handleRetryReadingGuide = () => {
    void runReadingGuide(readingGuideGuardRef.current.next())
  }

  const activeKey = activeTreeNodeKey(treeInteraction)
  const activeNode = activeKey ? findTreeNode(tree, activeKey) : null
  const activeSpan = activeNode ? structureTreeNodeSpan(activeNode) : null
  const activeReadingTarget = findTreeReadingTargetForNode(activeNode, readingGuideRequest.targets)
  const readingSteps = readingGuide?.readingSteps ?? []
  // Phase 3C: expressions are grounded in the LLM text; one made only of function words is dropped
  // by the parse (filterExpressionsByParse), then grouped / restored as before.
  const displayedExpressions = prepareExpressionsForDisplay(
    filterExpressionsByParse(readingGuide?.expressions ?? [], llmProjection, session.projection, session.syntax.status === 'ready' ? syntaxValue : null),
    undefined,
    llmProjection,
    sourceText,
  )
  // Phase 3B: the LLM chooses the vocabulary and its contextual meaning; the part of speech, verb
  // form, role and phrase kind come from the parse (learningSupportPresentation.ts). Items are in
  // SOURCE coordinates, so the Tree filter compares source ranges.
  const vocabulary = useMemo(
    () => (grammar ? presentVocabulary({ learning: grammar, session, syntaxValue: session.syntax.status === 'ready' ? syntaxValue : null, sourceText }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- session.projection / syntax result are the identity
    [grammar, syntaxValue, session.syntax.status, session.projection, sourceText],
  )
  const displayedVocabulary = vocabularyForTreeSpan(vocabulary, activeSpan, projection)
  const sourceHighlight = projectAnalysisSpanToSourceHighlight(sourceText, projection, activeSpan)
  // a long source (a display formula, several sentences) scrolls in its own box: keep the
  // highlighted part of the hovered / pinned Tree row in view there (only that box scrolls)
  const sourceBoxRef = useRef<HTMLParagraphElement>(null)
  const highlightKey = sourceHighlight.activeRuns.map((r) => `${r.start}-${r.end}`).join(',')
  useEffect(() => {
    const box = sourceBoxRef.current
    const mark = box?.querySelector('mark')
    if (!box || !(mark instanceof HTMLElement)) return
    const top = mark.offsetTop
    const bottom = top + mark.offsetHeight
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 8)
  }, [highlightKey])

  const skeletonSection = (
      <section className="skeleton-section">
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
                            <MathText text={syntaxView.clause.subject.text} inlineDisplay />
                            {syntaxView.clause.subject.head !== null && <span className="core-subject-head">（{syntaxView.clause.subject.head}）</span>}
                          </>
                        ) : (
                          <span className="core-implied-element">{syntaxView.clause.subject.text}</span>
                        )}
                      </dd>
                    </>
                  )}
                  <dt>V</dt>
                  <dd>
                    {syntaxView.clause.correlativeLead && <><span className="core-connector">{syntaxView.clause.correlativeLead}</span>{' '}</>}
                    <MathText text={syntaxView.clause.verb ?? spanText(core.verb)} inlineDisplay />
                  </dd>
                  {syntaxView.clause.indirectObject && (
                    <>
                      <dt>IO</dt>
                      <dd><MathText text={syntaxView.clause.indirectObject} inlineDisplay /></dd>
                    </>
                  )}
                  {syntaxView.clause.object && (
                    <>
                      <dt>O</dt>
                      <dd><MathText text={syntaxView.clause.object} inlineDisplay /></dd>
                    </>
                  )}
                  {syntaxView.clause.complement && (
                    <>
                      <dt>C</dt>
                      <dd><MathText text={syntaxView.clause.complement} inlineDisplay /></dd>
                    </>
                  )}
                  {/* Phase 5: predicates coordinated with the first under the same subject */}
                  {syntaxView.clause.coordinated.map((p, i) => (
                    <Fragment key={`coordinated-${i}`}>
                      <dt>V</dt>
                      <dd>
                        {p.connector && <><span className="core-connector">{p.connector}</span>{' '}</>}
                        <MathText text={p.verb} inlineDisplay />
                        <span className="core-subject-head">（並列述語）</span>
                      </dd>
                      {p.indirectObject && (
                        <>
                          <dt>IO</dt>
                          <dd><MathText text={p.indirectObject} inlineDisplay /></dd>
                        </>
                      )}
                      {p.object && (
                        <>
                          <dt>O</dt>
                          <dd><MathText text={p.object} inlineDisplay /></dd>
                        </>
                      )}
                      {p.complement && (
                        <>
                          <dt>C</dt>
                          <dd><MathText text={p.complement} inlineDisplay /></dd>
                        </>
                      )}
                      {/* an argument shared by this predicate and earlier ones, shown once */}
                      {p.shared.map((s) => (
                        <Fragment key={`shared-${s.slot}`}>
                          <dt>{s.slot}</dt>
                          <dd>
                            <MathText text={s.text} inlineDisplay />
                            <span className="core-subject-head">（{s.sharedBy} に共通）</span>
                          </dd>
                        </Fragment>
                      ))}
                    </Fragment>
                  ))}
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
  )

  const sourceReference = (
          <div className="source-reference">
            <h2>英文</h2>
            <p className="source-reference-text" ref={sourceBoxRef}>
              {sourceHighlight.activeRuns.length === 0 ? (
                <MathText text={sourceHighlight.sourceText} />
              ) : (
                <>
                  {sourceHighlight.activeRuns.map((run, index) => {
                    const previousEnd = index === 0 ? 0 : sourceHighlight.activeRuns[index - 1].end
                    return (
                      <span key={`${run.start}-${run.end}`}>
                        <MathText text={sourceHighlight.sourceText.slice(previousEnd, run.start)} />
                        <mark className="source-active-span"><MathText text={sourceHighlight.sourceText.slice(run.start, run.end)} /></mark>
                      </span>
                    )
                  })}
                  <MathText text={sourceHighlight.sourceText.slice(sourceHighlight.activeRuns[sourceHighlight.activeRuns.length - 1].end)} />
                </>
              )}
            </p>
            <p className="source-reference-note">文の構造の行を指すと、該当する部分がハイライトされます（要素によってはハイライトされない場合があります）。</p>
          </div>
  )

  const structureBody = (
          <>
          <h2 className="structure-heading">文の構造</h2>
          {showStructure && tree.length > 0 ? (
          <>
          <StructureTreeView
            nodes={tree}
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
          </>
  )

  // the vocabulary follows the hovered / pinned Tree row (vocabularyForTreeSpan)
  const vocabularyBlock = (
          <div className="contextual-vocabulary">
            <h3>{activeSpan ? 'この部分の語彙' : '語彙'}</h3>
            {grammarStatus === 'loading' ? (
              <p className="empty-note" role="status">語彙を生成中…</p>
            ) : grammarStatus === 'error' ? (
              <>
                <p className="analysis-warning" role="alert">語彙・参考訳を作成できませんでした。{session.grammar.error ? `（${session.grammar.error}）` : ''}</p>
                <button type="button" className="retry-button" onClick={onRetryGrammar}>再試行</button>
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
                      <span className="vocabulary-pos">
                        {[v.partOfSpeechLabel ?? (syntaxSettled ? '品詞：判定できません' : '品詞を確認中…'), v.kindLabel].filter(Boolean).join('・')}
                      </span>
                    </p>
                    <p className="vocabulary-meaning"><MathText text={v.contextualMeaning} inlineDisplay /></p>
                    {v.grammar?.role && <p className="vocabulary-role">文中の働き：{v.grammar.role}</p>}
                    {v.grammar?.clauseRole && <p className="vocabulary-role">節の働き：{v.grammar.clauseRole}</p>}
                  </li>
                ))}
              </ul>
            )}
            {grammar && !grammar.meta.schemaValid && (
              <>
                <p className="analysis-warning" role="alert">語彙・参考訳の生成結果を正しく取得できませんでした。表示できる範囲の情報です。</p>
                <button type="button" className="retry-button" onClick={onRetryGrammar}>再試行</button>
              </>
            )}
          </div>
  )

  const expressionSection = (
      <section className="expression-section">
        <h2>表現・語法</h2>
        {(readingGuideStatus === 'idle' || readingGuideStatus === 'loading') && (
          <p className="empty-note" role="status">表現を解析中…</p>
        )}
        {readingGuideStatus === 'error' && (
          <>
            <p className="analysis-warning" role="alert">表現・語法を作成できませんでした。</p>
            <button type="button" className="retry-button" onClick={handleRetryReadingGuide}>再試行</button>
          </>
        )}
        {readingGuideStatus === 'success' && displayedExpressions.length === 0 && (
          <p className="empty-note">この文には特に取り上げる表現・語法はありません。</p>
        )}
        {displayedExpressions.length > 0 && (
          <ul className="card-list expression-cards">
            {displayedExpressions.map((expression) => (
              <li key={expression.pattern}>
                <p className="card-title"><MathText text={expression.pattern} inlineDisplay /></p>
                <p className="expression-meaning"><MathText text={expression.meaning} inlineDisplay /></p>
                <p className="expression-function"><MathText text={expression.function} inlineDisplay /></p>
                <p className="expression-examples"><MathText text={expression.examples.join(' / ')} inlineDisplay /></p>
              </li>
            ))}
          </ul>
        )}
      </section>
  )

  const noteSection = (
      <section className="note-section">
        <h2>あなた自身の解釈（メモ）</h2>
        <textarea
          aria-label="あなた自身の解釈（メモ）"
          rows={3}
          value={session.note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder="参考訳を見る前に、自分なりの理解をここに書いてみましょう。"
        />
      </section>
  )

  const translationSection = (
      <section className="translation-section">
        <details className="translation-details">
          <summary>参考訳（必要な場合のみ開く）</summary>
          {grammarStatus === 'loading' ? (
            <p className="empty-note" role="status">参考訳を生成中…</p>
          ) : grammarStatus === 'error' ? (
            <>
              <p className="analysis-warning" role="alert">参考訳を作成できませんでした。</p>
              <button type="button" className="retry-button" onClick={onRetryGrammar}>再試行</button>
            </>
          ) : (
            <>
              <p className="translation-text">{grammar?.analysis.referenceTranslation ? <MathText text={grammar.analysis.referenceTranslation} /> : '生成されていません。'}</p>
              {grammar?.analysis.referenceTranslation && (
                <p className="empty-note translation-source">{translationSourceLabel(grammar.meta, model)}</p>
              )}
            </>
          )}
        </details>
      </section>
  )

  const metaDetails = grammar && (
      <details className="meta-details">
        <summary>解析メタ情報（デバッグ用）</summary>
        <dl>
          <dt>schemaValid</dt>
          <dd>{String(grammar.meta.schemaValid)}</dd>
          <dt>regenerated</dt>
          <dd>{String(grammar.meta.regenerated)}</dd>
          <dt>elapsedMs</dt>
          <dd>{Math.round(grammar.meta.elapsedMs)}</dd>
          <dt>translation</dt>
          <dd>{translationSourceLabel(grammar.meta, model)}{grammar.meta.translatedTermCount !== undefined ? `（専門用語 ${grammar.meta.translatedTermCount} 語）` : ''}</dd>
          {grammar.meta.parseError && (
            <>
              <dt>parseError</dt>
              <dd>{grammar.meta.parseError}</dd>
            </>
          )}
        </dl>
      </details>
  )

  // Text mode's workspace, three columns that scroll independently (App.css): the sentence as a
  // whole (the sentence with the Tree highlight, its skeleton, the reader's own interpretation, then
  // the reference translation) | the Structure Tree with its reading note | its words and phrases
  // (the vocabulary following the Tree, expressions). The same blocks as the single column.
  if (arrangement === 'columns') {
    return (
      <div className="analysis-result is-columns">
        <div className="analysis-column analysis-overview">
          {syntaxSettled && sourceReference}
          {skeletonSection}
          {noteSection}
          {translationSection}
          {metaDetails}
        </div>
        <div className="analysis-column analysis-structure">
          {syntaxSettled ? (
            <section className="structure-section">{structureBody}</section>
          ) : (
            <p className="empty-note" role="status">構文を解析中…</p>
          )}
        </div>
        <div className="analysis-column analysis-aside">
          {syntaxSettled && <section className="vocabulary-section">{vocabularyBlock}</section>}
          {expressionSection}
        </div>
      </div>
    )
  }

  return (
    <div className="analysis-result">
      {skeletonSection}
      {syntaxSettled && (
        <section className="structure-section">
          {sourceReference}
          {structureBody}
          {vocabularyBlock}
        </section>
      )}
      {expressionSection}
      {noteSection}
      {translationSection}
      {metaDetails}
    </div>
  )
}
