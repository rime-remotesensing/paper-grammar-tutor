# Phase 2 handoff — issues found while closing Phase 1

## H1. Display-equation surrogate shown as text (h16) — cause B + D, not LLM

Trace (`h16-equation`, final Phase 1 code):

| stage | value |
|---|---|
| source | `The weighting term in [式 (7)] controls the contribution of spatial neighbors.` |
| equationPlaceholder (`normalizeEquationPlaceholdersInProjection`) | `[式 (7)]` → `[EQUATION_7]`; replacement chars get `sourceIndexOf = null`, **no source range recorded** (`replaceMatchesWithComputed`) |
| scientificTextShielding (`shieldDisplayEquationsInProjection`) | equation follows the dangling preposition "in" → replaced by surrogate `the formula` (`appendSyntheticText`, null indices, no range) |
| trim / collapse (`trimProjection`, `collapseInternalSpaces`) | return `{text, sourceIndexOf}` only — any `syntheticRunSourceRanges` would be dropped here |
| Stanza input | `The weighting term in the formula controls the contribution of spatial neighbors.` |
| Stanza | `controls/VERB/root`, `term/nsubj`, `formula/nmod>term` — correct parse |
| CoreSet / Basic Skeleton / Tree | S = `The weighting term in the formula` [0,33] (token-aligned, correct structure), V=controls, O=… |
| display | the surrogate wording is shown as if it were source text |

- A (LLM fabrication): no — Stanza path, no LLM involved.
- B (normalization surrogate not restorable): **yes** — the surrogate's source range is never recorded.
- C (converter offset error): no — offsets are correct in analysis coordinates.
- D (UI leaks internal representation): **yes** — Skeleton/Tree only restore `MATH_EXPR` runs.

Why not fixed in Phase 1: a guaranteed restoration needs the source range to survive
`replaceMatchesWithComputed` → shielding → `trimProjection` / `collapseInternalSpaces` →
`shieldRelationalMathRuns`, plus a restoration helper that is not keyed on the literal
`MATH_EXPR` token — at least five functions across the normalization layer (a broad Projection
change). Heuristics (neighbour source indices, string search for the surrogate) cannot guarantee
the mapping (e.g. an adjacent removed citation falls into the same gap) and were rejected.

Proposed design:
1. `SyntheticRunSourceRange` gains `kind: 'math-run' | 'equation-placeholder' | 'equation-surrogate' | 'pure-synthetic'`.
2. `replaceMatchesWithComputed` / `replaceMatchesWithSynthetic` accept an option to record a range per match (source range = the match's own source indices, which are still known at that step).
3. Every Projection transform (`trimProjection`, `collapseInternalSpaces`, `truncateProjection`, `appendSynthetic`, shielding) remaps existing ranges instead of dropping them; property test: for every range, `text.slice(analysisStart, analysisEnd)` equals the synthetic string and the source slice equals the original.
4. Shielding converts the placeholder's range into the surrogate's range (`equation-surrogate`), and records the appended period as `pure-synthetic`.
5. One display restoration function replaces each recorded range by `source.slice(sourceStart, sourceEnd)` positionally (applied to Skeleton and Tree alike); the grounding invariant then treats `pure-synthetic`-only elements as rejectable and the others as source-backed.

## H2. Display-equation shielding can truncate the main clause (d31, bh20) — cause B

`The normalized score, defined by [式 (3)], approaches unity under ideal conditions.` →
analysis text `The normalized score, defined by the formula.`: `looksLikeSentenceContinuation`
abstains when the first non-space character after the equation is not a letter (here `,`), so
everything after the equation is dropped. Stanza then correctly finds no main predicate, and
Phase 1 shows the no-main-predicate notice ("…タイトル・見出し…の可能性") for a complete sentence.
Before Phase 1 the same case showed a wrong Qwen-fallback skeleton (S=score, V=defined).

Proposal: skip leading closing punctuation (`,;:)]`) before the capitalization check, and,
independently, make "analysis text dropped non-citation source content" an explicit projection
signal so the UI says "解析対象が途中で切れたため未確定" instead of the no-main-predicate notice.
Needs its own regression set (display equations mid-sentence, at clause end, sentence end).

## H3. Other open items (unchanged by Phase 1)

- Subordinate-only input shown as a main clause (3/3 candidates): parser marks it (`mark` on the
  root); the converter ignores it.
- Imperative / infinitive / participle phrases: `core-incomplete` ("選び直して") with no
  vocabulary/expressions; implied subject not modelled.
- Display equation as the subject (`[式 (3)] gives …`): the equation is removed before Stanza,
  so no subject exists to show.
- A thrown Qwen error still fails the whole analysis (Stanza result discarded).
- Qwen complement verification `uncertain` can still hide a Stanza complement.
- On the Stanza path PredicateStructure / RelativeLink / WhereClause calls still run, unused;
  forced-core code remains (unused).
