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
import { containsRelationalOperator, detectMathRuns } from './mathRunDetection.ts'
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
 *
 * A superscript after a word is a citation or an exponent. Safety comes first: a meaningful
 * number lost is worse than a citation left in, so a superscript is removed only on clear evidence
 * and kept whenever it stays open (NDVI², NIR², SST², RMSE², ΔNDVI², distance², km², Ca²⁺ ...).
 * Neither the number of digits nor the size of the number decides anything.
 *  1. The PDF proves it: the layout service reports, for the very runs it read, those under a link
 *     to their entry in the reference list (`Fragment.citationRuns`); they reach the analysis as
 *     source ranges (`linkedCitations`, see `locateLinkedSuperscriptCitations`) and remove exactly
 *     those runs -- the same word and number elsewhere ("acquisitions⁴" twice, "reacquisitions⁴")
 *     are not touched.
 *  2. Without a link, only a citation format settles it:
 *     - a list ("¹,²", "¹, ²") or a range ("³⁻⁵", "³–⁵", "³-⁵") attached to a word, an acronym, a
 *       name or a parenthesis of words -- an exponent is one number, never a list or a range;
 *     - a run after a full stop, comma, colon, semicolon or closing quote that follows a word
 *       ("models.¹²", "regions,³", "‘problem’⁸") -- an exponent is never written there.
 *     A single number attached to a word ("acquisitions⁴", "GDT³³") is kept: only a link tells it
 *     apart from an exponent.
 *  Mathematics around the run keeps it in every case: an operator before the word or after the
 *  run ("NDVI² = 0.5", "NIR² + Red²", "∝ distance²"), a relational expression the analysis
 *  shields, a LaTeX formula, a Greek letter in the word, a single letter ("x²", "R²"), a number
 *  ("10⁵"), a unit ("km²", "m s⁻¹"), a function ("sin²θ"), a charge or an isotope ("Ca²⁺", "Ca²+",
 *  "CO3²-", "¹⁴C") or an element symbol ("Fe³"). Rule 2's math checks do not apply to rule 1, where
 *  the link is the evidence ("lDDT-Cα³⁴"), but a run inside a formula is never removed.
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
const CITATION_FOLLOWER = /^(?:$|\s|[.,;:!?)\]'"’”—–])/u
const PROSE_WORD = /^\p{L}\p{Ll}+$/u
const EXPRESSION_CHARS = /[=+×·*/^<>±−√∑∫∈≤≥≈∝∂∇~]/u
const GREEK = /\p{Script=Greek}/u

type Attachment = 'prose' | 'other' | 'math'

/** A run that can only be a reference: a list or a range of numbers. */
function isReferenceShapedRun(run: string): boolean {
  return /[,\-‐‑–—⁻]/.test(run)
}

/** What the token ending at text[end] (letters, or letters then digits) is, for a superscript after it. */
function tokenBefore(text: string, end: number): Attachment {
  let start = end
  while (start > 0 && /[\p{L}0-9]/u.test(text[start - 1]!)) start--
  const token = text.slice(start, end)
  const letters = token.replace(/[0-9]/g, '')
  const before = text.slice(0, start)
  // joined to a digit or symbol before it ("5km²", "x·cm²"), or an operator before it ("∝ distance²", "/ m²")
  if (start > 0 && !/[\s([{"'“‘—–-]/u.test(text[start - 1]!)) return 'math'
  if (EXPRESSION_CHARS.test(before.trimEnd().slice(-1))) return 'math'
  if (letters.length <= 1 || GREEK.test(token)) return 'math' // "x²", "R²", "10⁵", "ΔNDVI²", "Cα²"
  if (UNIT_WORDS.has(letters) || FUNCTION_WORDS.has(letters)) return 'math'
  if (!/^\p{L}/u.test(token)) return 'math' // an identifier opening with a digit ("6Y4F")
  if (letters === token && token.length === 2 && /^\p{Lu}\p{Ll}$/u.test(token)) return 'math' // an element symbol ("Fe³")
  if (letters !== token || !PROSE_WORD.test(token)) return 'other' // a name, an acronym
  // a word right after a number ("100 pixels²", "5 ha²") may be a unit
  if (/\d\s?$/.test(before)) return 'other'
  return 'prose'
}

/** "(CASP14)¹⁵", "(TM-score)²⁷": a parenthesis holding words, never an expression or a symbol. */
function isWordParenthesisBefore(text: string, close: number): boolean {
  const open = text.lastIndexOf('(', close)
  if (open < 0 || close - open > 80) return false
  const inside = text.slice(open + 1, close)
  if (inside.includes(')') || EXPRESSION_CHARS.test(inside) || GREEK.test(inside)) return false
  const words = inside.match(/\p{L}{3,}/gu) ?? []
  return words.length > 0 && words.every((w) => !FUNCTION_WORDS.has(w))
}

/** Whether the superscript run text[start, end) is a citation (see above); in doubt, false. */
export function isSuperscriptCitationAt(text: string, start: number, end: number): boolean {
  if (start === 0 || !CITATION_FOLLOWER.test(text.slice(end, end + 1))) return false
  // an operator after the run ("NDVI² = 0.5", "NIR² + Red²")
  if (EXPRESSION_CHARS.test(text.slice(end).trimStart().slice(0, 1))) return false
  const run = text.slice(start, end)
  const prev = text[start - 1]!
  if (/[\p{L}0-9]/u.test(prev)) {
    return tokenBefore(text, start) !== 'math' && isReferenceShapedRun(run)
  }
  if (prev === ')') return isWordParenthesisBefore(text, start - 1) && isReferenceShapedRun(run)
  if (/[.,;:’”"]/u.test(prev)) {
    // "models.¹²", "regions,³", "‘problem’⁸": no exponent follows a mark closing a word -- but never
    // after a number ("5.²") or a symbol ("f’²", "x,²")
    if (start < 2) return false
    let at = start - 1
    if (/[’”"]/u.test(prev) && /[.,!?]/.test(text[start - 2]!)) at = start - 2
    return at >= 1 && /\p{L}/u.test(text[at - 1]!) && tokenBefore(text, at) !== 'math'
  }
  return false
}

export interface SourceRange {
  start: number
  end: number
}

/** The PDF fragments of a selection, as the editor text was built from them. */
export interface LinkedCitationFragment {
  /** the layout service's fragment text, which `citationRuns` count in */
  rawText: string
  /** the same text once its nuisance lines are dropped and it is normalized for the editor */
  filteredText: string
  citationRuns?: readonly number[]
}

const runsOf = (text: string) => [...text.matchAll(SUPERSCRIPT_RUN)]
const sameRuns = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((r, i) => r.replace(/\s/g, '') === b[i]!.replace(/\s/g, ''))

/**
 * Where the runs the PDF links to their reference (`citationRuns`, counted in each fragment's text)
 * are in `text`, the editor text built from the fragments. Every step from the service's text to
 * the editor text must keep every superscript run, in order: the fragment texts once filtered hold
 * the same runs, and `text` holds exactly the runs of the filtered texts, one after the other (a
 * formula written in, a dropped line, anything else that adds or removes a run: no evidence at all).
 */
export function locateLinkedSuperscriptCitations(fragments: readonly LinkedCitationFragment[], text: string): SourceRange[] {
  const linked: boolean[] = []
  const expected: string[] = []
  for (const f of fragments) {
    const raw = runsOf(f.rawText).map((m) => m[0])
    const filtered = runsOf(f.filteredText).map((m) => m[0])
    if (!sameRuns(raw, filtered)) return []
    const cited = new Set(f.citationRuns ?? [])
    if ([...cited].some((n) => n >= raw.length)) return []
    filtered.forEach((r, n) => { expected.push(r); linked.push(cited.has(n)) })
  }
  if (!linked.includes(true)) return []
  const found = runsOf(text)
  if (!sameRuns(found.map((m) => m[0]), expected)) return []
  return found.filter((_, n) => linked[n]).map((m) => ({ start: m.index, end: m.index + m[0].length }))
}

/** The link evidence of a PDF selection: the editor text it was found in, and where. */
export interface LinkedCitationEvidence {
  text: string
  ranges: readonly SourceRange[]
}

/**
 * The linked runs, as ranges of the analysed (trimmed) text -- only while the editor holds exactly
 * the text of the selection: after any edit the evidence no longer says where its runs are, and
 * none is used.
 */
export function linkedCitationsForAnalysis(evidence: LinkedCitationEvidence | null, editorText: string): SourceRange[] {
  if (evidence === null || evidence.ranges.length === 0 || evidence.text !== editorText) return []
  const offset = editorText.length - editorText.trimStart().length
  const length = editorText.trim().length
  return evidence.ranges
    .map((r) => ({ start: r.start - offset, end: r.end - offset }))
    .filter((r) => r.start >= 0 && r.end <= length)
}

/** The superscript citations of `text`, as [start, end) ranges (inside no LaTeX formula).
 *  `linked`: the runs of `text` the PDF links to their reference (see the module comment). */
export function findSuperscriptCitations(text: string, linked: readonly SourceRange[] = []): SourceRange[] {
  const formulas = mathRanges(text)
  // a relational expression the analysis shields as MATH_EXPR ("NDVI² = 0.5"): its superscripts are mathematics
  const relations = detectMathRuns(text).filter((run) => containsRelationalOperator(run.text))
  const out: SourceRange[] = []
  for (const match of text.matchAll(SUPERSCRIPT_RUN)) {
    const start = match.index
    const end = start + match[0].length
    if (formulas.some((f) => start < f.end && f.start < end)) continue
    if (relations.some((r) => start < r.end && r.start < end)) continue
    if (linked.some((r) => r.start === start && r.end === end) || isSuperscriptCitationAt(text, start, end)) out.push({ start, end })
  }
  return out
}

/**
 * Removes the superscript citations of the source text from the analysis projection, by source
 * position (decided on `sourceText`, where the formulas and the words around each run are intact,
 * and on the links the PDF proves, `linked`).
 * A run whose characters are no longer all present, in order, in `input` is left alone.
 */
export function removeSuperscriptCitationsFromProjection(input: Projection, sourceText: string, linked: readonly SourceRange[] = []): Projection {
  const citations = findSuperscriptCitations(sourceText, linked)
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
