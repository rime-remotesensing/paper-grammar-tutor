/**
 * Prototype 2.6G2.8E — explicit source↔analysis character mapping.
 *
 * Root cause of the live mapping bug: `buildSourceHighlightSegmentsFromSourceText`
 * (2.6G2.8B) located a Tree span's text in `sourceText` via `resolveSpan`, i.e. best-effort
 * SUBSTRING SEARCH. For a one-character scientific variable ("b"), that search can — and did,
 * live — match inside a completely unrelated word ("be rotated") long before the real
 * occurrence, with no way to tell the two apart from the text alone. Substring search can
 * never be a source-of-truth mapping; it is deleted as a mapping authority in this phase
 * (kept, if at all, only as an explicitly-labeled diagnostic, never wired to the visible
 * highlight).
 *
 * A `Projection` instead carries the mapping FORWARD, character by character, through every
 * pre-Stanza transformation (citation removal, equation-placeholder normalization, display-
 * equation shielding) as each one runs — never reconstructed afterward by matching text. Each
 * character of `text` (the analysis-facing string) is tagged with the exact source-text index
 * it came from, or `null` if it has no literal source origin (synthetic — e.g. the internal
 * "the formula" surrogate, or a period scientificTextShielding.ts appends to close a
 * truncated sentence). Projecting an analysis-side span back to `sourceText` is then exact
 * index lookup, never search — see `projectAnalysisSpanToSourceSegments` in
 * sourceSentenceHighlight.ts.
 */

/**
 * Phase 2A — what a recorded synthetic analysis range stands for in the source.
 *  - 'math-run': an internal "MATH_EXPR" token replacing one relational/assignment math run
 *    (mathRunProjection.ts).
 *  - 'equation-placeholder': the intermediate "[EQUATION_N]" spelling of a source "[式 (N)]"
 *    display-equation placeholder (equationPlaceholder.ts). Normally consumed by display-
 *    equation shielding, which turns it into an 'equation-surrogate'.
 *  - 'equation-surrogate': the analysis-only noun phrase ("the formula") standing in for one
 *    display equation, or for several display equations adjacent in the source
 *    (scientificTextShielding.ts).
 * Characters with `sourceIndexOf === null` that lie in NO recorded range are pure synthetic
 * (an appended closing period, a separating space): they have no source counterpart at all.
 */
export type SyntheticRunKind = 'math-run' | 'equation-placeholder' | 'equation-surrogate'

/** Prototype 2.6G2.8M2 — records that the synthetic analysis-text range
 * [analysisStart, analysisEnd) (e.g. an internal "MATH_EXPR" token) stands in for the
 * COMPLETE, CONTIGUOUS source range [sourceStart, sourceEnd) it replaced. Every character of
 * the analysis range is synthetic (`sourceIndexOf` null); the whole source range is still known,
 * highlightable, and restorable for display.
 *
 * Phase 2A: every Projection transform below carries these ranges forward (re-indexing them
 * into its own output), so a range recorded early in the pipeline stays valid after later
 * removal, replacement, trimming and space collapsing. `kind` is absent only on ranges built
 * by code that predates Phase 2A; such ranges are treated as 'math-run'. */
export interface SyntheticRunSourceRange {
  analysisStart: number
  analysisEnd: number
  sourceStart: number
  sourceEnd: number
  kind?: SyntheticRunKind
}

/** Phase 2A — source content deliberately left out of the analysis text.
 *  - 'citation': a citation marker removed by citationNormalization.ts;
 *  - 'after-sentence-boundary': text after a display equation that ends the sentence
 *    (scientificTextShielding.ts), i.e. the start of the next sentence;
 *  - 'equation-not-analyzed': a display equation left out of the analysis text because its
 *    surrogate disturbed the parse of the surrounding words (equationRepresentationSelection.ts).
 * Whitespace dropped by trimming/space collapsing is not recorded. */
export type RemovedSourceKind = 'citation' | 'after-sentence-boundary' | 'equation-not-analyzed'
export interface RemovedSourceRange {
  sourceStart: number
  sourceEnd: number
  kind: RemovedSourceKind
}

export interface Projection {
  /** The analysis-facing text (what Stanza/the grammar pipeline actually parses). */
  text: string
  /** sourceIndexOf[i] is the index into the ORIGINAL sourceText that text[i] was copied
   * from, or null when text[i] has no literal source character (synthetic). Always the same
   * length as `text`. */
  sourceIndexOf: ReadonlyArray<number | null>
  /** Synthetic analysis ranges with a known source range — see `SyntheticRunSourceRange`.
   * Sorted by `analysisStart`, non-overlapping. */
  syntheticRunSourceRanges?: ReadonlyArray<SyntheticRunSourceRange>
  /** Source ranges deliberately removed from the analysis text — see `RemovedSourceRange`. */
  removedSourceRanges?: ReadonlyArray<RemovedSourceRange>
}

/** The starting point of every projection pipeline: every character is copied verbatim from
 * itself, i.e. the identity mapping.
 *
 * Phase 2A fix: one entry per UTF-16 code unit (the unit `text[i]` and every offset in this
 * codebase use). `Array.from(sourceText, ...)` iterated by CODE POINT, so after any astral
 * character (e.g. a PDF's mathematical italic "𝑥", U+1D465) `sourceIndexOf` was one entry short
 * and every later index pointed one character too early. */
export function projectionFromSource(sourceText: string): Projection {
  return { text: sourceText, sourceIndexOf: Array.from({ length: sourceText.length }, (_c, i) => i) }
}

/**
 * Phase 2A — builds one transform's output from its input while tracking, for every input
 * character, where (if anywhere) it landed in the output. `build()` then re-indexes the input's
 * synthetic ranges through that map: a range survives only when all of its characters were
 * copied, in order and contiguously (a transform that cuts into a range drops it, and its
 * characters become pure synthetic — never silently misattributed).
 */
export class ProjectionBuilder {
  text = ''
  readonly sourceIndexOf: (number | null)[] = []
  private readonly outputIndexOf: number[]
  private readonly addedRanges: SyntheticRunSourceRange[] = []
  private readonly addedRemoved: RemovedSourceRange[] = []
  private readonly input: Projection

  constructor(input: Projection) {
    this.input = input
    this.outputIndexOf = new Array<number>(input.text.length).fill(-1)
  }

  copy(from: number, to: number): void {
    for (let i = from; i < to; i++) {
      this.outputIndexOf[i] = this.text.length
      this.text += this.input.text[i]
      this.sourceIndexOf.push(this.input.sourceIndexOf[i] ?? null)
    }
  }

  /** Appends pure synthetic text; returns its [start, end) in the output. */
  synthetic(value: string): { start: number; end: number } {
    const start = this.text.length
    this.text += value
    for (let i = 0; i < value.length; i++) this.sourceIndexOf.push(null)
    return { start, end: this.text.length }
  }

  /** Appends synthetic text standing in for source range [sourceStart, sourceEnd). */
  syntheticForSource(value: string, sourceStart: number, sourceEnd: number, kind: SyntheticRunKind): void {
    const { start, end } = this.synthetic(value)
    if (value.length > 0 && sourceEnd > sourceStart) this.addedRanges.push({ analysisStart: start, analysisEnd: end, sourceStart, sourceEnd, kind })
  }

  /** Records the source characters of input[from, to) as deliberately removed. */
  recordRemoved(from: number, to: number, kind: RemovedSourceKind): void {
    let runStart: number | null = null
    let runEnd = -1
    const flush = () => {
      if (runStart !== null) this.addedRemoved.push({ sourceStart: runStart, sourceEnd: runEnd, kind })
      runStart = null
    }
    for (let i = from; i < to; i++) {
      const idx = this.input.sourceIndexOf[i]
      if (idx === null || idx === undefined) { flush(); continue }
      if (runStart !== null && idx === runEnd) runEnd = idx + 1
      else { flush(); runStart = idx; runEnd = idx + 1 }
    }
    flush()
    for (const r of this.input.syntheticRunSourceRanges ?? []) {
      if (r.analysisStart >= from && r.analysisEnd <= to) this.addedRemoved.push({ sourceStart: r.sourceStart, sourceEnd: r.sourceEnd, kind })
    }
  }

  build(): Projection {
    const carried: SyntheticRunSourceRange[] = []
    for (const r of this.input.syntheticRunSourceRanges ?? []) {
      const start = this.outputIndexOf[r.analysisStart]
      const last = this.outputIndexOf[r.analysisEnd - 1]
      if (start === undefined || last === undefined || start < 0 || last < 0) continue
      if (last - start !== r.analysisEnd - 1 - r.analysisStart) continue
      let contiguous = true
      for (let i = r.analysisStart; i < r.analysisEnd; i++) {
        if (this.outputIndexOf[i] !== start + (i - r.analysisStart)) { contiguous = false; break }
      }
      if (contiguous) carried.push({ ...r, analysisStart: start, analysisEnd: last + 1 })
    }
    const ranges = [...carried, ...this.addedRanges].sort((a, b) => a.analysisStart - b.analysisStart)
    const removed = [...(this.input.removedSourceRanges ?? []), ...this.addedRemoved].sort((a, b) => a.sourceStart - b.sourceStart)
    const out: Projection = { text: this.text, sourceIndexOf: this.sourceIndexOf }
    if (ranges.length > 0 || this.input.syntheticRunSourceRanges !== undefined) out.syntheticRunSourceRanges = ranges
    if (removed.length > 0 || this.input.removedSourceRanges !== undefined) out.removedSourceRanges = removed
    return out
  }
}

/** Source range covered by input[from, to) when every character there is source-backed and
 * the source indices are contiguous; null otherwise. */
function contiguousSourceRange(input: Projection, from: number, to: number): { start: number; end: number } | null {
  if (to <= from) return null
  const first = input.sourceIndexOf[from]
  if (first === null || first === undefined) return null
  for (let i = from; i < to; i++) {
    if (input.sourceIndexOf[i] !== first + (i - from)) return null
  }
  return { start: first, end: first + (to - from) }
}

function forEachMatch(input: Projection, pattern: RegExp, onMatch: (match: RegExpExecArray) => void): void {
  pattern.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(input.text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex++
      continue
    }
    onMatch(match)
  }
}

/**
 * Removes every match of `pattern` (which MUST have the global flag) from the projection.
 * The removed characters' source positions become source-only from this point forward —
 * never resurrected by later steps. Mirrors `String.replace(pattern, '')` exactly, but keeps
 * `sourceIndexOf` in lockstep with the surviving characters. When `removedKind` is given, the
 * removed source characters are recorded in `removedSourceRanges`.
 */
export function removeMatches(input: Projection, pattern: RegExp, removedKind?: RemovedSourceKind): Projection {
  if (!pattern.global) throw new Error('removeMatches requires a global regex')
  const b = new ProjectionBuilder(input)
  let cursor = 0
  forEachMatch(input, pattern, (match) => {
    b.copy(cursor, match.index)
    if (removedKind) b.recordRemoved(match.index, match.index + match[0].length, removedKind)
    cursor = match.index + match[0].length
  })
  b.copy(cursor, input.text.length)
  return b.build()
}

/**
 * Replaces every match of `pattern` (global) with a literal `replacement` string. The
 * replacement's own characters are synthetic (no source origin) regardless of what they
 * happen to spell.
 */
export function replaceMatchesWithSynthetic(input: Projection, pattern: RegExp, replacement: string): Projection {
  return replaceMatchesWithComputed(input, pattern, () => replacement)
}

/**
 * Like `replaceMatchesWithSynthetic`, but the replacement text is computed per-match (e.g.
 * "[式 (5)]" -> "[EQUATION_5]", where the digits carry through) rather than a single fixed
 * string. The computed replacement's characters are still always synthetic (no source
 * origin) -- even when a computed replacement happens to reuse digits that also appear in
 * the source, they are a NEW literal token, not a copy of that specific source occurrence.
 *
 * Phase 2A: with `recordAs`, each replacement also records a `SyntheticRunSourceRange` of that
 * kind, mapping the replacement to the match's own source range (known at this step) — only
 * when the matched characters are one contiguous source range; otherwise nothing is recorded.
 */
export function replaceMatchesWithComputed(
  input: Projection,
  pattern: RegExp,
  computeReplacement: (match: RegExpExecArray) => string,
  recordAs?: SyntheticRunKind,
): Projection {
  if (!pattern.global) throw new Error('replaceMatchesWithComputed requires a global regex')
  const b = new ProjectionBuilder(input)
  let cursor = 0
  forEachMatch(input, pattern, (match) => {
    b.copy(cursor, match.index)
    const end = match.index + match[0].length
    const replacement = computeReplacement(match)
    const source = recordAs ? contiguousSourceRange(input, match.index, end) : null
    if (source && recordAs) b.syntheticForSource(replacement, source.start, source.end, recordAs)
    else b.synthetic(replacement)
    cursor = end
  })
  b.copy(cursor, input.text.length)
  return b.build()
}

/** Truncates the projection to its first `end` characters (used when a downstream policy
 * decides the analysis text ends before the source text does — e.g. a display-equation
 * sentence boundary). With `removedKind`, the cut-off source characters are recorded. */
export function truncateProjection(input: Projection, end: number, removedKind?: RemovedSourceKind): Projection {
  const bounded = Math.max(0, Math.min(end, input.text.length))
  const b = new ProjectionBuilder(input)
  b.copy(0, bounded)
  if (removedKind) b.recordRemoved(bounded, input.text.length, removedKind)
  return b.build()
}

/** Appends synthetic (source-less) text to the end of the projection -- e.g. a closing
 * period scientificTextShielding.ts adds to a truncated sentence. */
export function appendSynthetic(input: Projection, text: string): Projection {
  const b = new ProjectionBuilder(input)
  b.copy(0, input.text.length)
  b.synthetic(text)
  return b.build()
}

/** Removes leading/trailing whitespace, keeping `sourceIndexOf` aligned -- the projection
 * equivalent of `String.prototype.trim()`. */
export function trimProjection(input: Projection): Projection {
  const b = new ProjectionBuilder(input)
  const start = input.text.search(/\S/)
  if (start !== -1) {
    let end = input.text.length
    while (end > start && /\s/.test(input.text[end - 1])) end--
    b.copy(start, end)
  }
  return b.build()
}

/** Collapses every run of `[ \t]{2,}` to a single space, keeping `sourceIndexOf` aligned
 * (the surviving space keeps the FIRST character's own source index in the collapsed run,
 * matching how a human would expect "the nearest source position" to resolve). */
export function collapseInternalSpaces(input: Projection): Projection {
  const b = new ProjectionBuilder(input)
  let i = 0
  while (i < input.text.length) {
    const c = input.text[i]
    if (c === ' ' || c === '\t') {
      let j = i
      while (j < input.text.length && (input.text[j] === ' ' || input.text[j] === '\t')) j++
      if (input.text[i] === ' ') b.copy(i, i + 1)
      else {
        // a collapsed run starting with a tab becomes one space carrying the tab's source index
        b.copy(i, i + 1)
        b.text = b.text.slice(0, -1) + ' '
      }
      i = j
      continue
    }
    b.copy(i, i + 1)
    i++
  }
  return b.build()
}

/**
 * Prototype 2.6G2.8M2 — replaces the analysis-text range that currently maps back to source
 * range [sourceStart, sourceEnd) with a synthetic `replacement` string, and records a
 * `SyntheticRunSourceRange` so the WHOLE original range stays highlightable (see that type's
 * own doc comment). `sourceStart`/`sourceEnd` are source-text indices (not positions in
 * `input.text`) — the matching analysis-text span is located by scanning `sourceIndexOf` for
 * it, so this primitive works correctly regardless of what earlier steps already ran
 * (never assumes `input` is still the identity projection). Abstains (returns `input`
 * unchanged) if the source range can no longer be found intact in `input.sourceIndexOf` —
 * e.g. an earlier step already removed part of it — rather than guessing.
 *
 * Phase 2A: ranges recorded by earlier steps are carried over and re-indexed (previously a
 * later range kept stale analysis offsets when the replacement changed the text length).
 */
export function replaceRangeWithSynthetic(
  input: Projection,
  sourceStart: number,
  sourceEnd: number,
  replacement: string,
  kind: SyntheticRunKind = 'math-run',
): Projection {
  const analysisStart = input.sourceIndexOf.findIndex((idx) => idx === sourceStart)
  if (analysisStart === -1) return input
  let analysisEnd = analysisStart
  let expected = sourceStart
  while (analysisEnd < input.sourceIndexOf.length && input.sourceIndexOf[analysisEnd] === expected && expected < sourceEnd) {
    analysisEnd++
    expected++
  }
  if (expected !== sourceEnd) return input // the source range isn't intact/contiguous here -- abstain

  const b = new ProjectionBuilder(input)
  b.copy(0, analysisStart)
  b.syntheticForSource(replacement, sourceStart, sourceEnd, kind)
  b.copy(analysisEnd, input.text.length)
  return b.build()
}

/** Phase 2A — the recorded synthetic range containing analysis index `i`, if any. */
export function syntheticRangeAt(projection: Projection, i: number): SyntheticRunSourceRange | null {
  return (projection.syntheticRunSourceRanges ?? []).find((r) => i >= r.analysisStart && i < r.analysisEnd) ?? null
}

/** Phase 2A — how analysis range [start, end) relates to the recorded synthetic ranges:
 *  - 'none': it touches no synthetic range;
 *  - 'inside': it lies entirely inside one synthetic range (it IS — or is part of — a placeholder);
 *  - 'contains': every synthetic range it touches lies entirely inside it;
 *  - 'partial': it cuts through a synthetic range (cannot be mapped back to the source). */
export function syntheticRangeRelation(projection: Projection, start: number, end: number): 'none' | 'inside' | 'contains' | 'partial' {
  let relation: 'none' | 'contains' = 'none'
  for (const r of projection.syntheticRunSourceRanges ?? []) {
    if (r.analysisEnd <= start || r.analysisStart >= end) continue
    if (start >= r.analysisStart && end <= r.analysisEnd) return 'inside'
    if (r.analysisStart >= start && r.analysisEnd <= end) relation = 'contains'
    else return 'partial'
  }
  return relation
}

/**
 * Phase 2A — renders analysis range [start, end) as the SOURCE text it stands for, by position
 * only (never by searching for a placeholder spelling):
 *  - a character copied from the source is emitted as is;
 *  - a recorded synthetic range lying inside [start, end) is emitted as its whole source range
 *    (e.g. "the formula" -> "[式 (7)]", "MATH_EXPR" -> "λ = 0.1");
 *  - a pure synthetic character (no source origin) is dropped, except that a synthetic space
 *    keeps words apart;
 * then runs of spaces are collapsed. A source sentence that itself contains "the formula" or
 * "MATH_EXPR" is therefore shown unchanged. Returns null when the range cuts through a
 * synthetic range (no faithful source rendering exists) or is out of bounds.
 */
export function renderAnalysisRangeAsSource(projection: Projection, sourceText: string, start: number, end: number): string | null {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > projection.text.length || start > end) return null
  if (syntheticRangeRelation(projection, start, end) === 'partial') return null
  const ranges = projection.syntheticRunSourceRanges ?? []
  let out = ''
  let i = start
  while (i < end) {
    const range = ranges.find((r) => i >= r.analysisStart && i < r.analysisEnd)
    if (range) {
      if (range.analysisStart < start || range.analysisEnd > end) {
        // [start, end) lies inside this one range: the source range is the whole rendering
        return sourceText.slice(range.sourceStart, range.sourceEnd)
      }
      out += sourceText.slice(range.sourceStart, range.sourceEnd)
      i = range.analysisEnd
      continue
    }
    const sourceIndex = projection.sourceIndexOf[i]
    if (sourceIndex !== null && sourceIndex !== undefined) out += projection.text[i] // a copied source character
    else if (/\s/.test(projection.text[i]!)) out += ' '
    i++
  }
  return out.replace(/ {2,}/g, ' ')
}
