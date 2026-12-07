# Phase 2A report — Projection extension and display-equation handling

Product branch `phase2a/projection-math` (from main `8000b87`); evaluation assets on
`phase2a/eval` (from develop `2e97864`). Nothing committed. Gold = provisional AI annotation
(not human-verified); the 96-sentence parity is change detection, not accuracy.

## 1. Root causes (Phase 1 code)

| | symptom | cause |
|---|---|---|
| H1 | h16: S = "The weighting term in **the formula**" | the surrogate replacing `[EQUATION_7]` had no recorded source range (Projection transforms dropped ranges; `replaceMatchesWithComputed` never recorded one), and display restoration only recognised the literal `MATH_EXPR` |
| H2 | d31 / bh20: no-main-predicate notice | `looksLikeSentenceContinuation` abstained on any non-letter after the equation; a `,` therefore ended the analysis text ("The normalized score, defined by the formula.") |
| H3 (subject) | `[式 (3)] gives …`: core-failure | outside the "dangling preposition" rule the display equation was deleted; Stanza saw a subjectless "gives …" |
| extra | astral characters (e.g. `𝑥`) | (a) `projectionFromSource` iterated by code point → the last characters lost their source index; (b) Stanza (Python) offsets are code points, TypeScript slices UTF-16 → every token after `𝑥` was shifted ("denotes" → " denote") |

Before/after traces: `../baselines/phase2a-2026-12-06/{before,after}/projection-trace-*.json`.

## 2. Design

Projection = `{ text, sourceIndexOf, syntheticRunSourceRanges[kind], removedSourceRanges[kind] }`.

- Five categories: copied source text (`sourceIndexOf`), equation placeholder
  (`equation-placeholder` range), analysis surrogate (`equation-surrogate` range), inline math token
  (`math-run`), pure synthetic characters (null index, no range), intentionally removed source
  (`removedSourceRanges`: `citation`, `after-sentence-boundary`, `equation-not-analyzed`).
- `ProjectionBuilder` re-indexes every recorded range through each transform (copy / synthetic /
  truncate / trim / collapse); a range survives only if copied contiguously, so a range is never
  silently misattributed. Many-to-one (several adjacent equations → one surrogate) is one range
  covering the source span.
- Display restoration is positional (`renderAnalysisRangeAsSource`): a span containing a range shows
  the source slice; a span inside a range shows the whole source range; partial overlap → null
  (rejected by grounding as `partial-synthetic-run`). No search for "the formula" / "MATH_EXPR"
  anywhere, so a source that says "the formula" is untouched.
- Continuation after an equation: closing brackets skipped; `, ; :` or a lowercase letter
  continues; otherwise boundary (terminal `.!?` kept from the source, rest recorded as removed).
- Stanza offsets converted code point → UTF-16 by position in `stanzaSyntaxClient.ts`.

## 3. Equation representation

`math-representation-probe.ts` (20 role templates × 6 representations, Stanza only;
`../baselines/phase2a-2026-12-06/math-representation-probe.json`):

| representation | slot role = control | surrounding tokens = control |
|---|---|---|
| `the formula` | 19/19 | 185/188 |
| `MATH_EXPR` | 18/19 | 184/188 |
| `[EQUATION_7]` | 14/19 | — |
| raw `[式 (7)]` | 5/19 | — |
| drop | 0/19 | 163/188 |

`MATH_EXPR` was rejected because the same text goes to Qwen and the translation copied it (5/6
probe sentences). Weak spot of every noun surrogate: an equation directly after a noun ("The update
rule [式 (6)] converges") makes Stanza re-tag the noun as a verb. Fixing that needs POS, so the
choice is made by the parser (`equationRepresentationSelection.ts`): with a display equation, parse
with the surrogate and without the equation; use "without" only if the surrogate changed a source
word's UPOS **and** the rest is a complete finite clause with a subject. On the 30 Phase 2A cases
+ 26 probe templates this switched exactly the two "update rule" sentences; nothing else.

A first run without this selection (`phase2a-surrogate-only/`, `COMPARISON-surrogate-only.md`)
showed `S=The update / V=rule` for `p2a-eq-appositive-2`.

## 4. Results (`COMPARISON.md`; Phase 1 = latest main code, same environment)

| scope | metric | Phase 1 | Phase 2A |
|---|---|---|---|
| 146 | correct display (gold) | 123 (84.3%) | 127 (87.0%) |
| 146 | undetermined | 24 | 21 |
| 146 | false rejection | 0/126 | 0/126 |
| 146 | fabricated displayed elements | 2 (placeholder leak) | 0 |
| 146 | unintended source loss (cases) | 2 | 0 |
| 146 | highlight mismatches / checked | 2 / 988 | 0 / 1009 |
| 96 | correct display / undetermined | 87 / 2 | 90 / 0 |
| 30 added | correct display | 12 | 23 |
| 30 added | fabricated elements | 13 (9 leak, 4 misaligned) | 0 |
| 30 added | undetermined | 6 | 0 |
| 30 added | highlight mismatches | 9 / 134 | 0 / 183 |
| all | displayed vocabulary absent from source | 8 | 0 |
| all | wrong-role elements | 23 | 25 (+2: PP attached inside the surrogate NP) |

Per case (gold-tagged): improved 15, regressed 0. Raw Stanza output identical for all 159 cases
whose analysis text is unchanged; analysis text changed in 17 cases, all containing a display
equation (2 in the 96-sentence corpus: d31, bh20). Existing Tree metrics on the 96-sentence corpus
unchanged. Grounding false-rejection probe: unchanged (1 known `title-question`).

Remaining incorrect among the 30 added cases: object/complement extent includes a following PP
(`p2a-eq-object`, `p2a-eq-complement-mid`); appositive equation not part of S (`appositive-1/2`);
`p2a-astral-symbol` S = "The variable" (𝑥 attached elsewhere, as in Phase 1);
`p2a-eqref-subject` S = "Equation" (as in Phase 1); `p2a-literal-formula-with-eq` O = "the
formula" (source words; PP "in [式 (3)]" shown as a Tree modifier).

## 5. Timing (interleaved, 38 cases, fresh process per run; `interleave/summary.json`)

total p50 8944 → 9298 ms (paired median +180 ms); analysis p50 6547 → 6565 ms. Non-equation cases:
paired median +79 ms (noise). Display-equation cases (8): two Stanza parses, +305 ms Stanza median;
total +3.5 s median because the analysis now succeeds and reading support runs (LLM calls 103 → 116).

## 5a. Follow-up after browser verification: subject head

Browser check of "[式 (3)] gives the estimated probability." showed S = "[式 (3)]（formula）": the
Basic Skeleton's subject head ("（…）") and V were displayed as RAW analysis text
(`core.subjectHead.text`), the only displayed span text not restored by position (the Structure
Tree already restores every text field). The head token of an equation subject is the surrogate's
noun "formula".

Fix: `getSubjectHeadDisplayText` / `getVerbDisplayText` (basicSkeletonPresentation.ts) render the
head and V from their analysis spans by position; the head is omitted when its rendering equals the
displayed subject (the equation is itself the head). A source "The formula …" keeps "（formula）";
for "[式 (2)] and [式 (3)] define …" the head shows "[式 (2)]".

Why the evaluation missed it: the head WAS checked, but only against phrase markers
("the formula"), not the bare noun. New scorer checks: (1) head and V must equal the positional
source rendering of their span (`not-source-rendering`); (2) every displayed word of skeleton slots,
Tree nodes and expression examples must occur in the source (`word-absent-from-source`). On the
recorded Phase 2A run these flag exactly the 4 equation-subject cases.

Re-verification of all 176 cases without LLM re-inference: `rerender-skeleton-display.ts`
recomputes head and V of every recorded case from its recorded spans and projection with the fixed
code (`phase2a-head-fix/`, 208 records incl. repeats): 8 records changed (math-display-subject ×5,
p2a-eq-subject, -passive, -comma: head "formula" → omitted), nothing else. Scored
(`COMPARISON.md`): fabricated displayed elements 0 in every scope, highlight mismatches 0/1009 +
0/183, surface leaks 0; `COMPARISON-before-head-fix.md` shows the 4 flagged elements. The grounding
probe over the 176 sentences (current code, Stanza) is unchanged.

## 6. Open items

See `PHASE2-HANDOFF.md` → "Phase 2B handoff". Browser verification was not performed
(`BROWSER-VERIFICATION.md`, Phase 2A expectations).
