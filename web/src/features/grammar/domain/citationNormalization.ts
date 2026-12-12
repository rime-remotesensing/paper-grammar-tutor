/**
 * Prototype 2.5H — removes numeric bibliographic citation markers ("[9]", "[1]–[3], [9],
 * [11]") from the sentence sent to grammar analysis. Citations are metadata, not
 * grammatical constituents (product decision) — they stay fully visible in the source
 * textarea/PDF, but must never appear as a clause/object/complement/modifier node.
 * Parenthetical author-year citations ("(Smith et al., 2020; Jones, 2021)") are removed
 * under the same policy -- see `AUTHOR_YEAR_CITATION_SOURCE` below.
 *
 * Deliberately narrow, matching the same "high-confidence only" discipline as
 * services/pymupdf_layout's equation-number guard: a citation token is a bracket
 * containing ONLY digits ("[9]"), nothing else. "[Equation]", "[x]", "[see Appendix A]",
 * "[式 (5)]", "[EQUATION_5]", and malformed lookalikes ("[9a]", "[1-foo]") never match —
 * their bracket contents aren't purely digits, so this never needs to know about equation
 * placeholders specifically to leave them alone (item 10/22: order-independent by
 * construction, not by careful sequencing).
 *
 * A run of citation tokens joined by a range dash ("[1]–[3]") or list commas
 * ("[9], [11]") is removed as ONE unit (item 8), together with exactly one adjacent
 * whitespace character, so removal never leaves double spaces or a dangling leading space
 * before trailing punctuation (item 7/19).
 */
import { mathRanges } from '../../math/latexText.ts'
import { collapseInternalSpaces, ProjectionBuilder, removeMatches, type Projection } from './textProjection.ts'

const CITATION_TOKEN = '\\[\\d{1,4}\\]'
const CITATION_CONNECTOR = '(?:\\s*[\\u2013-]\\s*|\\s*,\\s*)' // en dash (–) or hyphen for ranges; comma for lists
// Prototype 2.6G2.8A: a citation list/range can also be written as ONE bracket containing
// multiple numbers joined internally by a dash/en dash (range, "[3-6]"/"[3–6]") or comma
// (list, "[5, 7]") -- distinct from the sequence-of-separate-brackets shape above
// ("[5], [7]"), which papers also use. Requires at least two numbers so this never
// re-matches a plain "[9]" a second way, and "\d{1,4}" on both sides of the connector keeps
// a malformed lookalike like "[1-foo]" unmatched (item 30's own existing negative control).
const CITATION_LIST_TOKEN = `\\[\\d{1,4}(?:${CITATION_CONNECTOR}\\d{1,4})+\\]`
const CITATION_UNIT = `(?:${CITATION_LIST_TOKEN}|${CITATION_TOKEN})`
const CITATION_SEQUENCE_SOURCE = `${CITATION_UNIT}(?:${CITATION_CONNECTOR}${CITATION_UNIT})*`

// Parenthetical author-year citations: "(Smith, 2020)", "(Smith et al., 2020)",
// "(Smith, 2020; Jones & Brown, 2021)". Left in the analysis text, Stanza parses the authors
// as real syntax (dep/conj/nmod of the preceding noun) and the Tree surfaces each surname as a
// coordination member. Same "high-confidence only" discipline as the numeric rule: the WHOLE
// parenthetical must consist of citation items and nothing else, and every item must end in a
// year, so "(2000)", "(n = 2000)", "(ML)", "(Fig. 2)", "(A and B)", "(Smith)" and
// "(2020–2022)" can never match.
//  - surname: one capitalized word (Unicode letters, apostrophes, hyphens -- "García",
//    "O'Connor", "Li", "Smith-Jones"), optionally preceded by lowercase name particles
//    ("van der Meer", "de la Cruz"). Deliberately never a multi-word capitalized phrase, so an
//    ordinary "(Machine Learning, 2020)"-style aside is not mistaken for an author.
//  - item: "Surname et al.[,] Year" (comma optional -- "et al." alone is decisive), or
//    "Surname[ & / and Surname], Year" (comma required); one or more comma-joined years,
//    each optionally lettered ("2020a").
//  - items are joined by semicolons.
const NAME_PARTICLE = '(?:(?:van|von|der|den|de|del|della|da|di|du|dos|la|le|ten|ter)\\s+)*'
const SURNAME = `${NAME_PARTICLE}\\p{Lu}[\\p{L}\\p{M}'\\u2019-]*`
const CITATION_YEAR = '(?:1[5-9]|20)\\d{2}[a-z]?'
const CITATION_YEARS = `${CITATION_YEAR}(?:\\s*,\\s*${CITATION_YEAR})*`
const AUTHOR_YEAR_ITEM = `(?:${SURNAME}\\s+et\\s+al\\.,?\\s*${CITATION_YEARS}|${SURNAME}(?:\\s*(?:&|and)\\s*${SURNAME})?,\\s*${CITATION_YEARS})`
const AUTHOR_YEAR_CITATION_SOURCE = `\\(\\s*${AUTHOR_YEAR_ITEM}(?:\\s*;\\s*${AUTHOR_YEAR_ITEM})*\\s*\\)`

/** "...as a regulator [9] for..." -> "...as a regulator for..."
 *  "...areas [1]–[3], [9], [11] and..." -> "...areas and..."
 *  "...multiple models (Smith, 2020; Jones et al., 2021)." -> "...multiple models." */
export function removeCitationMarkersForAnalysis(text: string): string {
  let result = text
    // The overwhelmingly common shape: citation(s) preceded by a space ("word [9]") —
    // remove the sequence together with that leading space.
    .replace(new RegExp(`\\s+(?:${CITATION_SEQUENCE_SOURCE})`, 'g'), '')
    // Fallback: a citation sequence opening the string, with no leading space to consume —
    // remove it together with one trailing space instead.
    .replace(new RegExp(`^(?:${CITATION_SEQUENCE_SOURCE})\\s*`), '')
    // The same two shapes for a parenthetical author-year citation.
    .replace(new RegExp(`\\s+${AUTHOR_YEAR_CITATION_SOURCE}`, 'gu'), '')
    .replace(new RegExp(`^${AUTHOR_YEAR_CITATION_SOURCE}\\s*`, 'u'), '')
  // Safety net: collapse any doubled spaces the removal might still have left behind
  // (e.g. two adjacent, independently-removed citation groups).
  result = result.replace(/[ \t]{2,}/g, ' ')
  return result.trim()
}

/**
 * Prototype 2.6G2.8E — `Projection`-carrying twin of `removeCitationMarkersForAnalysis`,
 * mirroring its exact same three-step regex sequence (space-preceded removal, start-anchored
 * removal, double-space collapse -- `.trim()` is intentionally NOT applied here; the shared
 * pipeline in grammarInputNormalization.ts trims once, at the very end, after every step).
 * Reuses the SAME `CITATION_SEQUENCE_SOURCE`/`AUTHOR_YEAR_CITATION_SOURCE` patterns so the two
 * functions can never drift apart -- this is not a reimplementation of the citation rule,
 * only of how its removal is recorded against the source mapping.
 */
export function removeCitationMarkersFromProjection(input: Projection): Projection {
  let result = removeMatches(input, new RegExp(`\\s+(?:${CITATION_SEQUENCE_SOURCE})`, 'g'), 'citation')
  result = removeMatches(result, new RegExp(`^(?:${CITATION_SEQUENCE_SOURCE})\\s*`, 'g'), 'citation')
  result = removeMatches(result, new RegExp(`\\s+${AUTHOR_YEAR_CITATION_SOURCE}`, 'gu'), 'citation')
  result = removeMatches(result, new RegExp(`^${AUTHOR_YEAR_CITATION_SOURCE}\\s*`, 'gu'), 'citation')
  result = collapseInternalSpaces(result)
  return result
}

/*
 * Superscript numeric citations ("... acquisitions³⁻⁵, and ...", "... was high.¹²"). Their
 * evidence comes from the PDF, not from a pattern on plain digits: the layout service writes a
 * digit as a Unicode superscript ("¹") only when PyMuPDF marks its span as superscript (raised
 * baseline and smaller type, `_apply_superscript_encoding`), so a plain "3" is never touched here.
 * Whether a superscript run is a citation is then decided from what it is attached to, and every
 * shape with another meaning is kept -- in doubt, keep:
 *  - a citation follows a word of prose ("models³", two letters or more, lowercase after the
 *    first), a name ("TensorFlow⁷⁰", "HHBlits⁶¹", "Uniclust30³⁶": mixed case of four letters or
 *    more, or letters then digits with three letters or more), an acronym of three capitals or
 *    more ("GDT³³"), the punctuation or closing quote after one ("models.¹²", "regions,³",
 *    "‘problem’⁸"), or a parenthesis of words ("(CASP14)¹⁵", "(TM-score)²⁷");
 *  - kept: an exponent of a number ("10⁵") or of a single-letter symbol ("x²", "R²", "χ²", "Cα²"), a
 *    unit ("km²", "m s⁻¹", "5 ha²"), a function power ("sin²θ", "log² n", "(sin x)²"), a squared
 *    statistic ("RMSE²"), a charge or isotope ("Ca²⁺", "Ca²+", "CO3²-", "¹⁴C"), an element symbol
 *    ("Fe³"), a bracket holding an expression or a symbol ("(x + 1)²", "(ab)²", "[x]²"), an
 *    identifier opening with a digit ("6Y4F⁷⁷"), and anything inside a LaTeX formula;
 *  - a run can list ("¹,²", "¹, ²") or range ("³⁻⁵", "³–⁵", "³-⁵") several numbers.
 * The run is removed alone (it is attached to the word, so no space is involved) and recorded as a
 * removed 'citation' source range, like the bracket citations above: the source text, the PDF and
 * every highlight keep it.
 */
const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const SUPERSCRIPT_RUN = new RegExp(`[${SUPERSCRIPT_DIGITS}]+(?:(?:\\s?,\\s?|[-‐‑–—⁻])[${SUPERSCRIPT_DIGITS}]+)*`, 'gu')
/** Units written before a superscript (multi-letter ones: a single letter is kept anyway). */
const UNIT_WORDS = new Set([
  'km', 'cm', 'mm', 'µm', 'μm', 'nm', 'pm', 'dm', 'Mm', 'Gm', 'ms', 'µs', 'μs', 'ns', 'kg', 'mg', 'µg', 'μg', 'ng', 'ha', 'sr', 'rad',
  'mol', 'Pa', 'kPa', 'MPa', 'hPa', 'Hz', 'kHz', 'MHz', 'GHz', 'kW', 'MW', 'kJ', 'MJ', 'eV', 'keV', 'MeV', 'ft', 'in', 'mi', 'yd', 'px', 'deg', 'yr', 'day', 'min', 'mL', 'ml',
])
/** Functions whose power is written as a superscript ("sin²θ", "log² n"). */
const FUNCTION_WORDS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'arcsin', 'arccos', 'arctan', 'log', 'ln', 'lg', 'exp', 'max', 'min', 'det', 'var', 'Var', 'cov', 'Cov'])
/** Acronyms of statistics that are squared ("RMSE²"). */
const SQUARED_STATISTICS = new Set(['RMSE', 'MSE', 'RMS', 'SSE', 'SST', 'SSR', 'MAE'])
const CITATION_FOLLOWER = /^(?:$|\s|[.,;:!?)\]'"’”—–])/u
const PROSE_WORD = /^\p{L}\p{Ll}+$/u
const MIXED_CASE_NAME = /^(?=.*\p{Ll})(?=.\p{L}*\p{Lu})\p{L}{4,}$/u
const ACRONYM = /^\p{Lu}{3,}$/u
const EXPRESSION_CHARS = /[=+×·*/^<>±−√∑∫∈≤≥≈∝∂∇]/u

/** Whether the token ending at text[end] (letters, or letters then digits) is one a citation follows. */
function isCitedTokenBefore(text: string, end: number): boolean {
  let start = end
  while (start > 0 && /[\p{L}0-9]/u.test(text[start - 1]!)) start--
  const token = text.slice(start, end)
  const letters = token.replace(/[0-9]/g, '')
  // a token joined to a digit or symbol before it ("5km²", "x·cm²") is not a word
  if (start > 0 && !/[\s([{"'“‘—–/-]/u.test(text[start - 1]!)) return false
  if (letters !== token) {
    // a name with digits ("Uniclust30", "MMseqs2", "PDB70"); never one opening with a digit ("6Y4F")
    return /^\p{L}/u.test(token) && letters.length >= 3 && !FUNCTION_WORDS.has(letters) && !UNIT_WORDS.has(letters)
  }
  if (UNIT_WORDS.has(token) || FUNCTION_WORDS.has(token)) return false
  if (ACRONYM.test(token)) return !SQUARED_STATISTICS.has(token)
  if (MIXED_CASE_NAME.test(token)) return true
  if (!PROSE_WORD.test(token)) return false
  // an element symbol ("Fe³", "Ca²") -- a capitalised two-letter word is rarely cited prose
  if (token.length === 2 && /^\p{Lu}/u.test(token)) return false
  // an unknown short unit after a number ("5 ha²", "3 kt²") -- a word of prose is rarely that short there
  if (token.length <= 3 && /\d\s?$/.test(text.slice(0, start))) return false
  return true
}

/** "(CASP14)¹⁵", "(TM-score)²⁷": a parenthesis holding words, never an expression or a symbol. */
function isWordParenthesisBefore(text: string, close: number): boolean {
  const open = text.lastIndexOf('(', close)
  if (open < 0 || close - open > 80) return false
  const inside = text.slice(open + 1, close)
  if (inside.includes(')') || EXPRESSION_CHARS.test(inside)) return false
  const words = inside.match(/\p{L}{3,}/gu) ?? []
  return words.length > 0 && words.every((w) => !FUNCTION_WORDS.has(w))
}

/** Whether the superscript run text[start, end) is a citation (see above); in doubt, false. */
export function isSuperscriptCitationAt(text: string, start: number, end: number): boolean {
  if (start === 0 || !CITATION_FOLLOWER.test(text.slice(end, end + 1))) return false
  const prev = text[start - 1]!
  // a number ("10⁵") has no letters, so it is never a cited token
  if (/[\p{L}0-9]/u.test(prev)) return isCitedTokenBefore(text, start)
  if (prev === ')') return isWordParenthesisBefore(text, start - 1)
  if (/[.,;:’”"]/u.test(prev)) {
    // "models.¹²", "regions,³", "‘problem’⁸": the mark closes a word, not a number ("5.²") or a symbol
    if (start < 2) return false
    const before = text[start - 2]!
    if (/[’”"]/u.test(prev) && /[.,!?]/.test(before)) return start >= 3 && /\p{L}/u.test(text[start - 3]!) && isCitedTokenBefore(text, start - 2)
    return /\p{L}/u.test(before) && isCitedTokenBefore(text, start - 1)
  }
  return false
}

/** The superscript citations of `text`, as [start, end) ranges (inside no LaTeX formula). */
export function findSuperscriptCitations(text: string): Array<{ start: number; end: number }> {
  const formulas = mathRanges(text)
  const out: Array<{ start: number; end: number }> = []
  for (const match of text.matchAll(SUPERSCRIPT_RUN)) {
    const start = match.index
    const end = start + match[0].length
    if (formulas.some((f) => start < f.end && f.start < end)) continue
    if (isSuperscriptCitationAt(text, start, end)) out.push({ start, end })
  }
  return out
}

/**
 * Removes the superscript citations of the source text from the analysis projection, by source
 * position (decided on `sourceText`, where the formulas and the words around each run are intact).
 * A run whose characters are no longer all present, in order, in `input` is left alone.
 */
export function removeSuperscriptCitationsFromProjection(input: Projection, sourceText: string): Projection {
  const citations = findSuperscriptCitations(sourceText)
  if (citations.length === 0) return input
  const analysisIndexOf = new Map<number, number>()
  input.sourceIndexOf.forEach((s, i) => { if (s !== null) analysisIndexOf.set(s, i) })
  const b = new ProjectionBuilder(input)
  let cursor = 0
  for (const c of citations) {
    const from = analysisIndexOf.get(c.start)
    if (from === undefined || from < cursor) continue
    let intact = true
    for (let k = 0; k < c.end - c.start; k++) if (input.sourceIndexOf[from + k] !== c.start + k) { intact = false; break }
    if (!intact) continue
    b.copy(cursor, from)
    b.recordRemoved(from, from + (c.end - c.start), 'citation')
    cursor = from + (c.end - c.start)
  }
  b.copy(cursor, input.text.length)
  return b.build()
}
