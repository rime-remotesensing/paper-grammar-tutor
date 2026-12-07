import type { VocabularyPartOfSpeech } from '../schemas/grammarAnalysis.schema.ts'
import type { VocabularyKind } from '../schemas/learningSupport.schema.ts'

/** A vocabulary item as the LLM returns it. Phase 3B: `partOfSpeech` is no longer requested
 * (the app derives it from the parse, vocabularyGrammar.ts); it is optional here so the
 * POS-specific safety filters below still apply to an item that carries one. */
export interface VocabularyItem {
  word: string
  contextualMeaning: string
  partOfSpeech?: VocabularyPartOfSpeech
  kind?: VocabularyKind
}
import { resolveSpanAfter } from '../../../utils/spanMatch.ts'
import { renderAnalysisRangeAsSource, syntheticRangeRelation } from './textProjection.ts'
import type { Projection } from './textProjection.ts'
import type { SourceSpan } from './treeReadingMatching.ts'

export interface GroundedVocabularyItem extends VocabularyItem {
  start: number
  end: number
}

const BASIC_FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those',
  'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'as', 'at', 'by', 'from', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'being',
])

const PART_OF_SPEECH_LABEL: Record<VocabularyPartOfSpeech, string> = {
  noun: '名詞',
  verb: '動詞',
  adjective: '形容詞',
  adverb: '副詞',
  nounPhrase: '名詞句',
  verbPhrase: '動詞句',
  adjectivePhrase: '形容詞句',
  adverbialPhrase: '副詞句',
  other: 'その他',
}

export function vocabularyPartOfSpeechLabel(partOfSpeech: VocabularyPartOfSpeech): string {
  return PART_OF_SPEECH_LABEL[partOfSpeech]
}

/** Keeps source order while deterministically removing standalone function words that a
 * small model occasionally puts in the vocabulary array despite the prompt. */
export function prepareVocabularyForDisplay<T extends VocabularyItem>(items: readonly T[]): T[] {
  return items.filter((item) => !BASIC_FUNCTION_WORDS.has(item.word.trim().toLowerCase()) && !looksLikeNonVocabularyChunk(item))
}

/** Narrow safety net for small-model output that is structurally valid but belongs to the
 * Reading/Expression channels rather than Vocabulary. It never rejects ordinary content
 * nouns, verbs, adjectives, adverbs, or technical noun phrases. */
function looksLikeNonVocabularyChunk(item: VocabularyItem): boolean {
  const normalized = item.word.trim().toLowerCase().replace(/[.,;:]$/, '')
  if (/\[equation(?:_\d+)?\]/.test(normalized)) return true
  if (/^[a-z]$/.test(normalized) || /^[A-Z][a-z]$/.test(item.word.trim())) return true
  if (/\s/.test(normalized) && /\b(?:is|are|was|were)\b/.test(normalized)) return true
  if (item.partOfSpeech === 'verbPhrase') {
    if (/^(?:can|could|may|might|must|should|would|is|are|was|were|be)\b/.test(normalized)) return true
    if (/\b(?:for|in|on|to|of|with|as|from|into)$/.test(normalized)) return true
  }
  if (
    (item.partOfSpeech === 'adverbialPhrase' || item.partOfSpeech === 'adjectivePhrase') &&
    /^(?:is|are|was|were|be|in|on|to|of|for|at|by|from|with)\b/.test(normalized)
  ) return true
  if (item.partOfSpeech === 'nounPhrase') {
    if (/^(?:this|that|these|those|is|are|was|were|be|of|in|on|to|for)\b/.test(normalized)) return true
    if (/\b(?:and|or)\b/.test(normalized)) return true
    if (/,/.test(item.word) || /\brespectively$/.test(normalized)) return true
    if (/^(?:a|an|the)\b/.test(normalized) && !/\b(?:of|for)$/.test(normalized)) return true
  }
  return /^[a-z]\s+(?:and|or)\s+[a-z]$/.test(normalized)
}

/**
 * Grounds source-ordered vocabulary against the same normalized sentence used by Tree
 * and ReadingGuide. Ungroundable items are omitted rather than attached semantically.
 *
 * Prototype 2.6G2.8M2.2a Track B item 9: `projection` (optional, for backward compatibility
 * with any caller that predates this) excludes any item whose ENTIRE grounded span falls
 * inside an internal "MATH_EXPR" synthetic run -- a shielded math expression is never a real
 * vocabulary word/phrase candidate, so it is DROPPED here, never translated/restored. This is
 * provenance-based (`Projection.syntheticRunSourceRanges`), never a literal
 * `item.word === 'MATH_EXPR'` string check.
 *
 * Phase 2A: an item that cuts through a synthetic run (e.g. "formula" inside the display-equation
 * surrogate "the formula") is dropped as well -- its text is partly internal analysis wording.
 * An item that CONTAINS a whole synthetic run (e.g. "The weighting term in the formula") is
 * shown with the source restored by position ("The weighting term in [式 (7)]") when
 * `sourceText` is given, and dropped otherwise. `start`/`end` stay in analysis coordinates.
 */
export function groundVocabularyForDisplay<T extends VocabularyItem>(
  items: readonly T[],
  sentence: string,
  projection?: Projection,
  sourceText?: string,
): Array<T & GroundedVocabularyItem> {
  const grounded: Array<T & GroundedVocabularyItem> = []
  let nextStart = 0

  for (const item of prepareVocabularyForDisplay(items)) {
    const resolved = resolveSpanAfter(sentence, item.word, nextStart)
    if (!resolved.resolved) continue
    let word = resolved.text
    if (projection) {
      const relation = syntheticRangeRelation(projection, resolved.start, resolved.end)
      const restored = relation === 'contains' && sourceText !== undefined && projection.text === sentence
        ? renderAnalysisRangeAsSource(projection, sourceText, resolved.start, resolved.end)
        : null
      if (relation !== 'none' && restored === null) {
        nextStart = resolved.end
        continue
      }
      if (restored !== null) word = restored
    }
    grounded.push({
      ...item,
      word,
      ...(item.partOfSpeech !== undefined ? { partOfSpeech: normalizeSingleTokenPartOfSpeech(resolved.text, item.partOfSpeech) } : {}),
      start: resolved.start,
      end: resolved.end,
    })
    nextStart = resolved.end
  }

  return ensureRequiredRespectivelyVocabulary(grounded, sentence) as Array<T & GroundedVocabularyItem>
}

/** Product-required narrow recovery for an interpretation-changing academic relation word.
 * qwen occasionally omits it in long sentences even under an explicit prompt. This does not
 * infer coordination or pairings: the exact token in normalizedText remains the sole span
 * authority, and an already generated occurrence is never duplicated. */
function ensureRequiredRespectivelyVocabulary(
  grounded: readonly GroundedVocabularyItem[],
  sentence: string,
): GroundedVocabularyItem[] {
  const recovered = [...grounded]
  const occurrence = /\brespectively\b/gi
  for (const match of sentence.matchAll(occurrence)) {
    const start = match.index
    const end = start + match[0].length
    if (recovered.some((item) => item.start === start && item.end === end)) continue
    recovered.push({
      word: sentence.slice(start, end),
      contextualMeaning: 'それぞれ、各々その順に',
      partOfSpeech: 'adverb',
      kind: 'general',
      start,
      end,
    })
  }
  return recovered.sort((left, right) => left.start - right.start || left.end - right.end)
}

/** A one-token item cannot be a phrase. Correct only this structurally impossible coarse
 * label; all genuine linguistic choices remain model metadata. */
function normalizeSingleTokenPartOfSpeech(
  text: string,
  partOfSpeech: VocabularyPartOfSpeech,
): VocabularyPartOfSpeech {
  if (/\s/.test(text.trim())) return partOfSpeech
  if (partOfSpeech === 'nounPhrase') return 'noun'
  if (partOfSpeech === 'verbPhrase') return 'verb'
  if (partOfSpeech === 'adjectivePhrase') return 'adjective'
  if (partOfSpeech === 'adverbialPhrase') return 'adverb'
  return partOfSpeech
}

/** Includes vocabulary contained by the Tree node, plus boundary-crossing phrases when
 * at least half of the vocabulary span overlaps. Text equality is never consulted. */
export function findVocabularyForTreeNode<T extends SourceSpan>(
  treeSpan: SourceSpan,
  vocabulary: readonly T[],
): T[] {
  if (!validSpan(treeSpan)) return []
  return vocabulary.filter((item) => {
    if (!validSpan(item)) return false
    if (treeSpan.start <= item.start && item.end <= treeSpan.end) return true
    const intersection = Math.max(0, Math.min(treeSpan.end, item.end) - Math.max(treeSpan.start, item.start))
    return intersection >= Math.ceil((item.end - item.start) / 2)
  })
}

function validSpan(span: SourceSpan): boolean {
  return Number.isInteger(span.start) && Number.isInteger(span.end) && span.start >= 0 && span.end > span.start
}
