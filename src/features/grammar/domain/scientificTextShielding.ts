/**
 * Prototype 2.6G2.8A/8B — display-equation shielding for the Stanza-facing analysis text.
 *
 * Audit finding (2.8A): a display-equation placeholder ("[EQUATION_5]", produced only from a
 * genuinely block-level display equation -- see equationPlaceholder.ts /
 * services/pymupdf_layout/main.py's `_equation_display_token`, never inferred from ambiguous
 * inline text) survived, UNCHANGED, all the way into the raw string handed to the local
 * Stanza service. Live-verified against the running Stanza service: "[EQUATION_5]" tokenizes
 * as an ordinary PROPN and attaches as a normal `dep` child of the sentence's root verb -- an
 * ordinary grammatical constituent, exactly the corrupted Tree the user reported.
 *
 * 2.8B correction: 2.8A's first fix treated EVERY display equation as an automatic sentence
 * boundary (drop everything after the first one). A second live case proved this wrong -- a
 * display equation frequently sits INSIDE one continuing sentence ("...offset (a) [式 (8)]
 * and is introduced ... as an additive term [式 (9)]"), and dropping "and is introduced..."
 * lost real, intended content. A display equation is non-voting (it never becomes a normal
 * grammatical constituent) but is NOT inherently a sentence terminator.
 *
 * This module now handles EVERY equation placeholder occurrence, in order, and for each one
 * independently decides:
 *
 *  1. Whether the clause immediately preceding it needs a grammatical placeholder at all.
 *     Most of the time it does not -- the display equation is dropped entirely and the
 *     surrounding prose is joined directly ("...offset (a) and is introduced...", never
 *     "...offset (a) the formula and is introduced..."). The one exception (item 12/16):
 *     the equation is the object of a closed-class preposition with nothing else to govern
 *     ("...as [EQUATION_5]" with nothing else in the clause) -- there, and ONLY there, a
 *     neutral surrogate ("the formula", live-verified against Stanza to parse as a plain,
 *     inert oblique NP) replaces it so the clause stays grammatical. This surrogate is
 *     INTERNAL to the analysis text only -- App.tsx never shows it in the user-facing "英文"
 *     panel (see sourceSentenceHighlight.ts's source-text-based highlighting), satisfying
 *     item 16's "must remain INTERNAL" requirement.
 *  2. Whether the sentence continues past this equation, or the equation is this sentence's
 *     own true end. Per item 14/15, provenance is preferred but the current PDF-selection API
 *     does not yet expose the layout service's own internal PROSE/DISPLAY_EQUATION/PROSE
 *     segment boundaries (audited in 2.8A -- the segments exist server-side but are flattened
 *     before the response leaves the service; extending that API is a larger, separately
 *     justified change, not made here to avoid destabilizing the already-extensively-tuned
 *     reconstruction service without live testing against a real fixture). Absent that
 *     provenance, this module uses one minimal, GENERAL (never a literal-phrase/keyword)
 *     linguistic signal: capitalization of the first letter immediately following the
 *     equation. A lowercase start (an ordinary running clause -- "and is introduced...")
 *     continues the sentence; an uppercase start (a fresh sentence-initial capital -- "In the
 *     case of...") or no following text at all is treated, conservatively, as this sentence's
 *     own end (item 15: abstain toward separation rather than risk fabricating one giant
 *     merged sentence). This single rule, driven purely by the general grammatical fact that
 *     English sentences begin with a capital letter, correctly discriminates both live cases
 *     without matching any specific word or sentence.
 *
 * Phase 2A — revised policy, superseding the drop rule of item 1 and the non-letter abstention
 * of item 2 above (evidence: benchmark/safety-eval/math-representation-probe.ts on
 * the develop branch; 20 role templates × 6 representations against the running Stanza service):
 *
 *  A. EVERY display equation becomes one analysis-only noun phrase ("the formula"), wherever it
 *     sits -- subject, object, complement, object of a preposition, apposition. Dropping it
 *     (the former behaviour outside the dangling-preposition case) deleted real arguments: a
 *     sentence-initial equation subject ("[式 (3)] gives ...") reached Stanza as a subjectless
 *     "gives ...", and a sentence-final complement ("... is [式 (3)].") lost the root. Measured:
 *     "the formula" kept the control parse's role in 19/19 argument templates and agreed with
 *     the control on 185/188 surrounding tokens; dropping kept 163/188 and no roles. Adjacent
 *     equations separated only by whitespace form ONE surrogate (one display block).
 *  B. The surrogate records an 'equation-surrogate' SyntheticRunSourceRange covering the
 *     equation's own source range (carried from the 'equation-placeholder' range that
 *     equationPlaceholder.ts recorded), so Basic Skeleton / Structure Tree / source highlight
 *     restore and highlight "[式 (N)]" by POSITION. Nothing anywhere searches for the
 *     surrogate's spelling, so a source sentence that itself says "the formula" is untouched.
 *  C. Sentence continuation after an equation: a following ",", ";" or ":" (after optional
 *     closing brackets) always continues the sentence -- these marks never end an English
 *     sentence. Previously the capitalization check gave up on any non-letter, so
 *     "The score, defined by [式 (3)], approaches unity." lost its whole main clause. Otherwise
 *     the capitalization signal is unchanged (lowercase letter = continuation; anything else =
 *     this sentence's end). At a boundary, a terminal ".", "!" or "?" directly after the
 *     equation is kept from the source, and the cut-off rest is recorded in
 *     `removedSourceRanges` ('after-sentence-boundary').
 */

import { ProjectionBuilder, collapseInternalSpaces, appendSynthetic, projectionFromSource, trimProjection, type Projection, type SyntheticRunSourceRange } from './textProjection.ts'

const DISPLAY_EQUATION_PATTERN = /\[EQUATION(?:_\d{1,3})?\]/g

/** Live-verified (2.8A audit, re-measured in Phase 2A) against the actual Stanza service:
 * parses as a plain two-token NP (DET + NOUN) taking the role of the equation it replaces.
 * Analysis-only: never displayed (restored by position to the source equation). */
const EQUATION_SURROGATE = 'the formula'

/** Whether the sentence goes on after a display equation (see module doc, item C). Never
 * inspects specific words. */
function continuesAfterEquation(after: string): boolean {
  const rest = after.replace(/^[\s)\]}]+/u, '')
  if (rest.length === 0) return false
  if (/^[,;:]/.test(rest)) return true
  const first = rest[0]!
  return /\p{Ll}/u.test(first)
}

interface EquationGroup {
  start: number
  end: number
  members: Array<{ start: number; end: number }>
}

/** Display-equation placeholders in order; placeholders separated only by whitespace form one
 * group (one display block). */
function equationGroups(text: string): EquationGroup[] {
  const groups: EquationGroup[] = []
  DISPLAY_EQUATION_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = DISPLAY_EQUATION_PATTERN.exec(text)) !== null) {
    const member = { start: match.index, end: match.index + match[0].length }
    const last = groups[groups.length - 1]
    if (last && /^\s*$/.test(text.slice(last.end, member.start))) {
      last.end = member.end
      last.members.push(member)
    } else {
      groups.push({ start: member.start, end: member.end, members: [member] })
    }
  }
  return groups
}

/** The source range a group of placeholders stands for: from the first member's recorded
 * source start to the last member's recorded source end. Null when any member has no recorded
 * range (e.g. the string-only twin, whose input has no source mapping). */
function groupSourceRange(input: Projection, group: EquationGroup): { start: number; end: number } | null {
  const ranges = input.syntheticRunSourceRanges ?? []
  const rangeOf = (m: { start: number; end: number }): SyntheticRunSourceRange | undefined =>
    ranges.find((r) => r.analysisStart === m.start && r.analysisEnd === m.end)
  const first = rangeOf(group.members[0]!)
  const last = rangeOf(group.members[group.members.length - 1]!)
  if (!first || !last || group.members.some((m) => !rangeOf(m))) return null
  return { start: first.sourceStart, end: last.sourceEnd }
}

/** Collapses runs of spaces/tabs, trims, and ensures a terminal sentence-ending punctuation
 * mark -- the appended "." (when needed) is pure synthetic. */
function finalizeShieldedProjection(input: Projection): Projection {
  const collapsed = trimProjection(collapseInternalSpaces(input))
  if (collapsed.text.length === 0) return collapsed
  return /[.!?]$/.test(collapsed.text) ? collapsed : appendSynthetic(collapsed, '.')
}

/**
 * Replaces every display-equation placeholder ("[EQUATION_N]") with the analysis surrogate,
 * recording its source range, and ends the analysis text at an equation that ends the sentence
 * (see the module doc comment). A no-op apart from finalization when no placeholder is present.
 *
 * Phase 6.2: `keepFollowingSentences` -- the text is the user's own English + LaTeX (a display
 * formula written as `$$...$$`), so a sentence after the formula is the user's text, analysed as a
 * sentence of its own (like any multi-sentence input), never cut off.
 */
export function shieldDisplayEquationsInProjection(input: Projection, options: { keepFollowingSentences?: boolean } = {}): Projection {
  const b = new ProjectionBuilder(input)
  let cursor = 0
  for (const group of equationGroups(input.text)) {
    b.copy(cursor, group.start)
    const previous = b.text[b.text.length - 1]
    if (previous !== undefined && !/[\s([{"'“‘]/u.test(previous)) b.synthetic(' ')
    const source = groupSourceRange(input, group)
    if (source) b.syntheticForSource(EQUATION_SURROGATE, source.start, source.end, 'equation-surrogate')
    else b.synthetic(EQUATION_SURROGATE)
    const after = input.text.slice(group.end)
    const next = after[0]
    if (next !== undefined && !/[\s.,;:!?)\]}"'”’]/u.test(next)) b.synthetic(' ')
    cursor = group.end

    if (!options.keepFollowingSentences && !continuesAfterEquation(after)) {
      const terminal = /^[ \t]*[.!?]/.exec(after)
      if (terminal) {
        b.copy(cursor, cursor + terminal[0].length)
        cursor += terminal[0].length
      }
      b.recordRemoved(cursor, input.text.length, 'after-sentence-boundary')
      return finalizeShieldedProjection(b.build())
    }
  }
  b.copy(cursor, input.text.length)
  return finalizeShieldedProjection(b.build())
}

/**
 * Phase 2A — the alternative representation: every display-equation surrogate removed from the
 * analysis text (with one bordering space, so no double space or space-before-punctuation is
 * left), its source equation recorded as 'equation-not-analyzed'. Only used when
 * equationRepresentationSelection.ts finds that the surrogate disturbed the parse of the
 * surrounding source words. Works purely from the recorded ranges (never the spelling).
 */
export function withoutEquationSurrogates(input: Projection): Projection {
  const ranges = (input.syntheticRunSourceRanges ?? []).filter((r) => r.kind === 'equation-surrogate')
  if (ranges.length === 0) return input
  const b = new ProjectionBuilder(input)
  const text = input.text
  let cursor = 0
  for (const r of ranges) {
    let from = r.analysisStart
    let to = r.analysisEnd
    const next = text[to]
    if (from > cursor && text[from - 1] === ' ' && (next === undefined || /[\s.,;:!?)\]}]/u.test(next))) from -= 1
    else if (next === ' ') to += 1
    b.copy(cursor, from)
    // the equation itself is recorded; the bordering space is plain whitespace (not recorded)
    b.recordRemoved(r.analysisStart, r.analysisEnd, 'equation-not-analyzed')
    cursor = to
  }
  b.copy(cursor, text.length)
  return trimProjection(collapseInternalSpaces(b.build()))
}

/** String twin of `shieldDisplayEquationsInProjection` (same function, text only), so the two
 * can never drift apart. */
export function shieldDisplayEquationsForAnalysis(text: string): string {
  return shieldDisplayEquationsInProjection(projectionFromSource(text)).text
}
