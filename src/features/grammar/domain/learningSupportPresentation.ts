import type { AnalysisSession } from './analysisSession.ts'
import type { LearningSupportResult } from './LearningSupportAnalyzer.ts'
import type { VocabularyKind } from '../schemas/learningSupport.schema.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { SyntaxTrackResult } from './syntaxTrack.ts'
import type { Projection } from './textProjection.ts'
import { findVocabularyForTreeNode, groundVocabularyForDisplay } from './vocabularyPresentation.ts'
import {
  analysisRangeToSourceRange,
  classifyVocabularyItem,
  grammarTokensOf,
  sourceTokensOf,
  vocabularyGrammarLabel,
  type SourceRange,
  type VocabularyGrammar,
} from './vocabularyGrammar.ts'

/**
 * Phase 3B — what the vocabulary area shows: the LLM's chosen items and contextual meanings,
 * grounded in the source text, with the part of speech / verb form / role / phrase kind derived
 * from the Stanza parse (vocabularyGrammar.ts), never from the LLM.
 */
export interface DisplayVocabularyItem {
  word: string
  contextualMeaning: string
  kind: VocabularyKind | null
  /** SOURCE-text range of the item. */
  start: number
  end: number
  /** Null while the parse is not available (loading / failed / no tokens). */
  grammar: VocabularyGrammar | null
  /** e.g. 「現在分詞・名詞を後ろから修飾」; null when there is no parse. */
  partOfSpeechLabel: string | null
  /** 「専門用語」「熟語」 or null. */
  kindLabel: string | null
}

/** The projection of the text the learning-support LLM call received (its vocabulary is grounded
 * against this text): Phase 3C, the LLM projection (llmInputProjection.ts). */
export function learningProjectionOf(session: Pick<AnalysisSession, 'projection' | 'llmProjection'>): Projection | null {
  return session.llmProjection ?? session.projection
}

const KIND_LABEL: Record<VocabularyKind, string | null> = { technicalTerm: '専門用語', idiom: '熟語', general: null }

/** A multi-word item that is really a piece of clause syntax rather than a lexical unit: it
 * contains its own subject, starts with an auxiliary / copula, or coordinates items. Decided from
 * the parse only (Phase 3B replacement of the LLM-POS-based chunk filters). */
function isClauseLikeChunk(tokenIds: readonly number[], tokens: readonly StanzaToken[]): boolean {
  const members = tokens.filter((t) => tokenIds.includes(t.id) && t.upos !== 'PUNCT')
  if (members.length < 2) return false
  const ids = new Set(members.map((t) => t.id))
  if (members.some((t) => /^(nsubj|csubj)/.test(t.deprel) && ids.has(t.head))) return true
  const first = members[0]!
  if (first.upos === 'AUX' && (first.deprel.startsWith('aux') || first.deprel === 'cop')) return true
  return members.some((t) => t.upos === 'CCONJ')
}

export interface PresentVocabularyParams {
  learning: LearningSupportResult
  session: Pick<AnalysisSession, 'projection' | 'llmProjection'>
  /** The settled syntax track result, or null (loading / failed). */
  syntaxValue: SyntaxTrackResult | null
  sourceText: string
}

export function presentVocabulary({ learning, session, syntaxValue, sourceText }: PresentVocabularyParams): DisplayVocabularyItem[] {
  const projection = learningProjectionOf(session)
  if (!projection) return []
  const grounded = groundVocabularyForDisplay(learning.analysis.vocabulary, projection.text, projection, sourceText)
  const tokens = grammarTokensOf(syntaxValue)
  const analysisProjection = session.projection
  const sourceTokens = tokens && analysisProjection ? sourceTokensOf(tokens, analysisProjection) : null
  const out: DisplayVocabularyItem[] = []
  for (const item of grounded) {
    const range: SourceRange | null = analysisRangeToSourceRange(projection, item.start, item.end)
    if (!range) continue
    const grammar = sourceTokens && tokens ? classifyVocabularyItem(range, sourceTokens, tokens) : null
    if (grammar && tokens && isClauseLikeChunk(grammar.tokenIds, tokens)) continue
    const kind = item.kind ?? null
    out.push({
      word: item.word,
      contextualMeaning: item.contextualMeaning,
      kind,
      start: range.start,
      end: range.end,
      grammar,
      partOfSpeechLabel: grammar ? vocabularyGrammarLabel(grammar) : null,
      kindLabel: kind ? KIND_LABEL[kind] : null,
    })
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end)
}

/** Vocabulary for the active Tree node, compared in SOURCE coordinates. */
export function vocabularyForTreeSpan(
  items: readonly DisplayVocabularyItem[],
  treeSpan: SourceRange | null,
  analysisProjection: Projection,
): DisplayVocabularyItem[] {
  if (!treeSpan) return [...items]
  const source = analysisRangeToSourceRange(analysisProjection, treeSpan.start, treeSpan.end)
  return source ? findVocabularyForTreeNode(source, items) : []
}

const FUNCTION_UPOS = new Set(['ADP', 'DET', 'CCONJ', 'SCONJ', 'PRON', 'AUX', 'PART', 'PUNCT'])

/**
 * Phase 3C — drops an expression the parse shows to be made of function words only (a bare
 * preposition, "of the", "it is" ...): an expression must contain at least one content word.
 * Decided from UPOS only; with no parse every expression is kept. Expressions are grounded in
 * the LLM text (`llmProjection`); tokens are in the analysis text (`analysisProjection`); both
 * are compared in source coordinates.
 */
export function filterExpressionsByParse<T extends { start: number; end: number }>(
  expressions: readonly T[],
  llmProjection: Projection,
  analysisProjection: Projection | null,
  syntaxValue: SyntaxTrackResult | null,
): T[] {
  const tokens = grammarTokensOf(syntaxValue)
  if (!tokens || !analysisProjection) return [...expressions]
  const sourceTokens = sourceTokensOf(tokens, analysisProjection)
  return expressions.filter((e) => {
    const range = analysisRangeToSourceRange(llmProjection, e.start, e.end)
    if (!range) return true
    const covered = sourceTokens.filter((t) => t.start < range.end && t.end > range.start)
    if (covered.length === 0) return true
    // Phase 7: the subordinating conjunction of an adverbial clause ("Although", "because") is a
    // reusable clause frame although it is a function word
    const clauseConjunction = (t: (typeof covered)[number]) => t.token.upos === 'SCONJ' && t.token.deprel === 'mark' && tokens.some((h) => h.id === t.token.head && h.deprel.split(':')[0] === 'advcl')
    // a fixed multiword expression of the parse ("because of", "such as", "due to"): one unit of meaning
    const fixedExpression = (t: (typeof covered)[number]) => t.token.deprel === 'fixed' || tokens.some((c) => c.head === t.token.id && c.deprel === 'fixed')
    return covered.some((t) => t.synthetic || !FUNCTION_UPOS.has(t.token.upos ?? '') || clauseConjunction(t) || fixedExpression(t))
  })
}
