import { resolveSpanAfter } from '../../../utils/spanMatch.ts'
import type { LlmReadingGuide, ReadingGuide } from '../schemas/readingGuide.schema.ts'
import type { TreeReadingTarget } from './treeReadingTargets.ts'
import { containsSimplifiedChineseCharacters } from './japaneseLanguagePurity.ts'

/** True when `note` contains an equation placeholder ("[EQUATION...]" / "[式 ...]") that is not one
 * of the sentence's own "[EQUATION_n]" placeholders. */
function inventsEquationPlaceholder(note: string, sentence: string): boolean {
  for (const m of note.matchAll(/\[(?:EQUATION[^\]]*|式[^\]]*)\]/g)) if (!sentence.includes(m[0])) return true
  return false
}

/** Hiragana, katakana or a CJK ideograph: a note without any of them is not Japanese. */
const JAPANESE_CHARACTER = /[぀-ヿ一-鿿]/

export interface GroundReadingGuideResult {
  readingGuide: ReadingGuide
  invalidTargetIds: string[]
  duplicateTargetIds: string[]
}

/** Phase 7: a note in the wrong language -- Chinese (Qwen drifts into it on long prompts) or no
 * Japanese at all (the English sentence copied). */
export function isWrongLanguageNote(guidance: string): boolean {
  const text = guidance.trim()
  return text !== '' && (containsSimplifiedChineseCharacters(text) || !JAPANESE_CHARACTER.test(text))
}

/** Validates model-owned note IDs against the application request set. Unknown/duplicate,
 * blank, or wrong-language notes are dropped without disturbing valid notes or Expressions.
 * Tree text and offsets never come from this result. */
export function groundReadingGuide(
  llm: LlmReadingGuide,
  sentence: string,
  targets: readonly TreeReadingTarget[],
): GroundReadingGuideResult {
  const allowedIds = new Set(targets.map(({ targetId }) => targetId))
  const invalidTargetIds: string[] = []
  // Valid notes per target, in first-appearance order. Phase 3C: Qwen often REPEATS a note for one
  // target; repeats are resolved without choosing arbitrarily between two different readings:
  //  - identical text is one note;
  //  - an unfinished note (no sentence terminator, e.g. cut off mid-sentence) gives way to a
  //    finished one;
  //  - two different finished notes still conflict: every occurrence is dropped (as before).
  const order: string[] = []
  const notes = new Map<string, string[]>()
  for (const step of llm.readingSteps) {
    if (!allowedIds.has(step.targetId)) {
      invalidTargetIds.push(step.targetId)
      continue
    }
    const guidance = step.guidance.trim()
    // Phase 3C: a note with no Japanese at all (the model copied the English sentence) is a
    // wrong-language note as well
    if (!guidance || containsSimplifiedChineseCharacters(guidance) || !JAPANESE_CHARACTER.test(guidance)) continue
    // Phase 3 final: a note citing an equation placeholder the sentence does not contain (the model
    // invented "[式 (0)]" / "[EQUATION_0_n]") is not grounded in the sentence
    if (inventsEquationPlaceholder(guidance, sentence)) continue
    if (!notes.has(step.targetId)) { notes.set(step.targetId, []); order.push(step.targetId) }
    const list = notes.get(step.targetId)!
    if (!list.includes(guidance)) list.push(guidance)
  }
  const duplicateTargetIds = [...new Set(llm.readingSteps.map((s) => s.targetId).filter((id, i, all) => all.indexOf(id) !== i))]
  const readingSteps: ReadingGuide['readingSteps'] = []
  for (const targetId of order) {
    const list = notes.get(targetId)!
    const finished = list.filter((g) => /[。．.！？!?」）)]$/.test(g))
    const candidates = finished.length > 0 ? finished : list
    if (candidates.length !== 1) continue // conflicting readings: none is shown
    readingSteps.push({ targetId, guidance: candidates[0]! })
  }

  return {
    readingGuide: {
      readingSteps,
      expressions: groundExpressions(llm.expressions, sentence),
    },
    invalidTargetIds,
    duplicateTargetIds,
  }
}

function groundExpressions(
  expressions: LlmReadingGuide['expressions'],
  sentence: string,
): ReadingGuide['expressions'] {
  const seenSpans = new Set<string>()
  const grounded: ReadingGuide['expressions'] = []
  let nextStart = 0
  for (const expr of expressions) {
    if (!expr.pattern.trim() || !expr.meaning.trim() || !expr.function.trim()) continue
    if (!isReusableExpression(expr.text, expr.pattern)) continue
    if (containsBibliographicCitation(`${expr.pattern} ${expr.meaning} ${expr.function}`)) continue
    if (
      containsSimplifiedChineseCharacters(expr.pattern) ||
      containsSimplifiedChineseCharacters(expr.meaning) ||
      containsSimplifiedChineseCharacters(expr.function)
    ) continue
    // Phase 7: expressions may overlap ("overlooked because" / "because of"): one not found after
    // the previous expression is looked for in the whole sentence (identical spans stay one)
    let resolved = resolveSpanAfter(sentence, expr.text, nextStart)
    if (!resolved.resolved) resolved = resolveSpanAfter(sentence, expr.text, 0)
    if (!resolved.resolved) continue
    const spanKey = `${resolved.start}:${resolved.end}`
    if (seenSpans.has(spanKey)) continue
    seenSpans.add(spanKey)
    grounded.push({ ...expr, text: resolved.text, start: resolved.start, end: resolved.end })
    nextStart = Math.max(nextStart, resolved.end)
  }
  return grounded.sort((a, b) => a.start - b.start || a.end - b.end)
}

function isReusableExpression(text: string, pattern: string): boolean {
  const normalizedText = text.trim()
  if (/\bbe\s+based\s+on\b/i.test(pattern) && !/\bbased\s+on\b/i.test(normalizedText)) return false
  // "where X is ~" only as the explanation of a formula's symbols (Phase 7), never a plain where-clause
  if (/^where\b/i.test(normalizedText) && !/\$|\[EQUATION/.test(normalizedText)) return false
  if (/^be\s*\+\s*past participle$/i.test(pattern.trim())) return false
  if (/^(?:can|may|must|should|could)\s+be\s+\w+(?:ed|en)$/i.test(normalizedText)) return false
  return true
}

function containsBibliographicCitation(text: string): boolean {
  return /\bet\s+al\.|\b(?:19|20)\d{2}[a-z]?\b/i.test(text)
}
