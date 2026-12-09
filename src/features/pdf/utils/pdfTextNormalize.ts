import { decideLineEndHyphen, replaceLigatures, type HyphenationLexicon } from '../domain/dehyphenation.ts'

// Line-end hyphen: a hyphen followed by a line break (only whitespace between). Phase 6.1: whether
// it is a broken word ("signifi-" / "cant") or a compound's own hyphen ("best-" / "performing")
// is decided by `decideLineEndHyphen` (document vocabulary, then an English word list); the
// former rule joined every alphabetic pair, dropping real compound hyphens, and left a digit
// compound as "152- layer".
const LINE_END_HYPHEN = /([\p{L}\p{N}]+)-[ \t]*\n\s*([\p{L}\p{N}]+)/gu

/**
 * Minimal normalization for text extracted from a PDF text-layer selection, per the
 * Prototype 1 spec: undo ordinary line-wrap breaks, resolve line-end hyphens, and collapse
 * irregular whitespace; Phase 6.1 also spells typographic ligatures ("ﬁ") as letters. This is
 * deliberately NOT a general PDF text reconstructor — reading order comes from the layout
 * service — and the user can still correct the result in the English editor before analyzing.
 */
export function normalizePdfSelectionText(rawText: string, lexicon?: HyphenationLexicon | null): string {
  return replaceLigatures(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(LINE_END_HYPHEN, (_m, left: string, right: string) => (decideLineEndHyphen(left, right, lexicon) === 'join' ? left + right : `${left}-${right}`))
    .replace(/\n+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
}
