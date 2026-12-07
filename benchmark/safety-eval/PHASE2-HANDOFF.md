# Phase 2 handoff — issues found while closing Phase 1

> **Phase 2A status (2026-12-06, branch `phase2a/projection-math`, not merged):** H1 and H2 are
> resolved and the H3 item "display equation as the subject" is resolved; see
> `PHASE2A-REPORT.md`. The sections below are the original Phase 1 analysis, kept unchanged.
> Open items handed to Phase 2B are listed at the end of this file.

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

## Phase 2B handoff (from Phase 2A)

- **Prepositional attachment inside the surrogate NP.** "We minimize [式 (4)] with respect to the
  network weights" → O = "[式 (4)] with respect to the network weights"; "becomes [式 (9)] after
  normalization" → C includes "after normalization". Stanza attaches the following PP to the
  surrogate noun. Extent error (role correct); Phase 1 showed no object/complement at all.
- **Equation after a noun (apposition).** Handled by the parse-based representation selection
  (`equationRepresentationSelection.ts`): the equation is left out when the surrogate changes a
  source word's part of speech and the rest is a complete clause (1 case in the evaluated scope:
  `p2a-eq-appositive-2`). The appositive equation then is not part of the subject (gold, which
  includes it, still counts the subject as wrong). `p2a-eq-appositive-1` keeps the surrogate
  (Stanza parses it as `appos`; display = "The loss function", equation not shown in S).
- **MATH_EXPR reaches Qwen.** Inline relational math is shown to Qwen as `MATH_EXPR` in the
  grammar-analysis prompt (pre-existing, unchanged by Phase 2A); the reference translation
  occasionally copies it (`p2a-inline-complement`, `math-relational-appositive`; LLM-dependent).
  Candidate: give Qwen the source-faithful text and map back by projection.
- **LLM free text.** ReadingGuide steps / translation are not span-grounded; Phase 2A measured 0
  surrogate mentions in steps but this is not guaranteed.
- **Stanza offsets.** Converted from code points to UTF-16 in `stanzaSyntaxClient.ts`; any other
  Python service that returns offsets must do the same (none found).
- **Selection cost.** A sentence with a display equation is parsed twice by Stanza (≈ +0.2 s);
  sentences without display equations are unaffected.
- Remaining H3 items above (subordinate-only, imperative/infinitive, Qwen error fails the whole
  analysis, complement verification, unused LLM calls on the Stanza path) are unchanged.
- **Vocabulary / translation quality** (browser verification): "approaches unity" — "unity"
  translated as 「年一」. Not a grounding issue; for the later vocabulary/translation phase.
- **Tree node from a hyphenated compound**: bh24 shows a coordination member "to-reverse" (part of
  "hard-to-reverse"); pre-existing in Phase 1, unrelated to equations.

## Phase 2C handoff (from Phase 2B)

Phase 2B added the Canonical Syntax Representation (CSR, `src/features/grammar/domain/syntax/`)
and drives the Basic Skeleton / Structure Tree from it. Open items, by priority:

- **Legacy structure LLM calls are still made** when the CSR's legacy projection has S and V
  (`usesLegacyStructureCalls`: complete sentences, subordinate-only clauses, multi-sentence
  inputs). Their output is not used for the Basic Skeleton or the Tree. Phrase / non-finite /
  imperative / fragment inputs already run ReadingGuide alone with the Tree targets. Phase 2C:
  drop the remaining legacy calls once ReadingGuide alone is verified for complete sentences.
- **A Qwen failure still fails the whole analysis.** `d20-internal-np-coordination` timed out
  three times in a row in Phase 2B (Ollama did not answer the first grammar-analysis call within
  120 s; the request body was byte-identical to Phase 2A's, which answered in ~8 s; 13 later runs
  of both variants and 13 direct curl replays all answered in 6–10 s). The Stanza parse and the
  CSR were available but nothing was shown. Phase 2C (LLM independence): show the CSR structure
  when the LLM call fails or times out.
- **Multiple sentences — detection vs complete analysis.** Detection is done (5/5 gold inputs;
  unit count correct after the post-adoption `conj` fix). Complete per-sentence analysis and
  display is NOT: the Stanza service parses the whole selection as one sentence
  (`tokenize_no_ssplit=True`). The CSR splits units afterwards: only at `.!?` followed by a
  capitalised token where every crossing dependency is `parataxis`/`punct` or a `conj` (with
  or without a conjunction; commas/semicolons are never boundaries), re-rooting each unit (units 2+ are fragments of one parse: reliability low).
  The UI shows unit 1 with a notice; the Tree still covers the whole input. Text cut by the
  projection after a display equation (`after-sentence-boundary`) is recorded as
  `multipleSentences` too. Staged plan:
  1. the service returns per-sentence parses (ssplit on) with offsets (needs a container rebuild);
  2. CSR units come from the service sentences instead of post-hoc splitting;
  3. UI: per-unit selector for the Basic Skeleton and a per-unit Tree;
  4. vocabulary / ReadingGuide per unit (or per selection, with unit-aware targets).
  Partial selections: only edge evidence is used (first/last source token); a selection that ends
  at a grammatically complete point inside a longer sentence cannot be detected.
- **Parser limits seen in Phase 2B (dependency parse only; constituency is Phase 4/5):**
  - `title-gerund` ("Mapping …"): Stanza tags the gerund as a noun compound → shown as a noun
    phrase (head "severity"), not as a gerund phrase;
  - captions "Table 2. …" / "Figure 4. …": the label is the root and the description an `appos`
    → 中心語 = the label, the description shown as 同格・補足 (the earlier "Fig. 3. Comparison …"
    parse attaches the label as a dependent and is displayed as intended). A candidate rule
    (label root with a numeral + appos after punctuation → the appos is the head) was not added
    in Phase 2B to avoid a parser-shape special case; needs more caption data;
  - coordination scope ("Uncertainty and sensitivity analysis of …"): shown as the parser
    attached it; not forced;
  - `imp-let` ("Let x denote …"): V=Let / O=x; the `xcomp` "denote the input vector" is not shown
    as C (the reference pattern says SVO, gold SVOC);
  - `d23-whereas`: the parse attaches a subject to a non-clausal token → undetermined (Phase 2A
    showed a wrong O). Shown honestly as undetermined; a better parse is needed.
- **Questions.** Interrogatives are not a separate kind; an inverted question is a clause (the
  title-question case fails Phase 1 grounding validation as before). An interrogative-led clause
  without inversion and without "?" is an embedded wh-clause (subordinate-only), added in Phase 2B.
- **Phase 2A leftovers (all still open; the CSR does not change them):** PP attachment to the
  equation surrogate (O/C extent), appositive equations (`p2a-eq-appositive-1/2`, subject without
  the equation), "Equation (4)"-type subject extent (`p2a-eqref-subject`), `MATH_EXPR` reaching
  Qwen and occasionally its translation, and the double Stanza parse for display-equation
  sentences (≈ +0.2 s; Stanza p50 426 ms vs ≈ 200 ms for the other sets). Each needs a change of
  the projection / representation selection or of the LLM input, not of the syntax model.
- **Vocabulary variance.** The vocabulary list comes from the Qwen grammar-analysis call; between
  runs Qwen sometimes returns phrase-like entries that the source-grounding filter drops
  (e.g. `bh03-copula-svc`, `d47-citation-passive`: 2–9 items in Phase 2A, 0 shown in Phase 2B
  with a different raw model output for the same prompt). Not caused by the CSR.
- **Phrase head (post-adoption).** CSR v2 keeps `headWord` (中心語, one token), `headPhrase`
  (中心の名詞句: head word + premodifiers, never the preposition) and `preposition` apart. Open:
  a section number parsed as `nummod` stays inside the head phrase ("2.2 Related Work" →
  中心の名詞句 = "2.2 Related Work"; "2.3 …" parsed as a separate label is shown as 番号・ラベル);
  fixed prepositional expressions ("In contrast", "In addition") now give the Tree target
  "contrast" / "addition" rather than the whole expression — ReadingGuide for these 5 PP cases was
  not re-run after the change.
- **Gold.** All Phase 2B input-kind / head / internal-element gold is a single provisional AI
  annotation (humanVerified false). Human adjudication is needed before any number is read as
  accuracy; disputed readings (e.g. `p2b-sub-when` SVC vs passive) are not code errors by default.
- **ReadingGuide for prepositional phrases.** After separating 前置詞 from 中心の名詞句, the
  preposition is not a ReadingGuide target (one-word node without children), so "In contrast to" /
  "In addition to" / "Under …" are no longer explained as expressions (re-run of the 5 PP cases,
  `../baselines/phase2b-2026-12-07/pp-readingguide-rerun/`). Options: make the 前置詞 node a target,
  or give the whole prepositional phrase (preposition + 中心の名詞句) a target while keeping the
  separated display. LLM wording errors were also seen ("contrast" called a verb).

## Reading Guide policy for prepositional phrases (decided in Phase 2C; implementation: Phase 3)

Status (Phase 3): implemented -- `treeReadingTargets.ts` gives a 前置詞 + 中心の名詞句 sibling pair one
Reading Guide target covering the whole phrase (and the head's modifiers), found from either Tree
node; measured on 4/4 prepositional-phrase inputs (`../baselines/phase3-2026-12-07/learning/`).

Decision: the Structure Tree keeps the preposition and the central nominal expression APART
(前置詞 node + 中心の名詞句 node, Phase 2B CSR v2), while the Reading Guide explains the WHOLE
prepositional phrase (preposition + 中心の名詞句 + its modifiers, e.g. "In contrast to previous
approaches …", "Under clear-sky conditions over …") as one unit of meaning. Fixed prepositional
expressions ("In contrast to", "In addition to") are explained as expressions, not as their head
noun alone.

- Display and explanation units are deliberately different: the Tree shows grammatical
  structure; the Reading Guide explains meaning. A Reading Guide target for the whole phrase must
  still be a source span grounded in the CSR (the phrase unit's span), never free text.
- Phase 2C changes nothing here (no target or prompt change). Phase 3 designs the Reading Guide
  targets (a phrase-level target for prepositional-phrase inputs and for PP dependents) together
  with the prompt revision, and re-measures the 5 PP cases of
  `../baselines/phase2b-2026-12-07/pp-readingguide-rerun/`.

## Phase 3 handoff (from Phase 2C)

- **Remove the legacy structure LLM calls** (PredicateStructure, where-clause repair,
  relative-link). Since Phase 2C they run after ReadingGuide and nothing they return is
  displayed; they still cost about 1–2 LLM calls per complete sentence and occupy the Ollama queue
  (about 1.3 s p95 of extra "all done" even when warm, because the where-clause repair is uncached).
- **Qwen's own syntax** (sentenceCoreSet, S/V repair, copular / passive / complement checks) is
  debug-only since Phase 2C. The grammar prompt can drop it and keep vocabulary + translation
  (fewer tokens, so earlier vocabulary / translation).
- **Ollama is serial** (one request at a time in this setup). Total completion barely changes
  with parallel dispatch; only the order matters. Consider one combined learning-support call, or
  streaming.
- **Cancellation.** Superseded requests are discarded, not aborted: Ollama keeps generating for an
  abandoned sentence. An AbortSignal on the provider plus reference-counted cache entries would
  free the queue.
- **ReadingGuide target design for prepositional phrases**: see the policy section above.
- **Floating Analysis**: verify manually (BROWSER-VERIFICATION.md C7). The panel remounts on
  toggle (as before); the note now survives because it lives in the session.
- **Vocabulary part of speech and the CSR** are still separate (vocabulary comes from Qwen).

## Phase 4 handoff (from Phase 3)

- **Context length (4096 tokens).** Ollama silently truncates a longer prompt (its beginning, i.e.
  the rules). Phase 2C already exceeded it for the three 80-word cases (Reading Guide ~4150
  tokens; 74 truncations in the Ollama log over earlier evaluation runs). Phase 3 bounds the Reading
  Guide prompt (`READING_GUIDE_PROMPT_CHAR_BUDGET`: compact targets, then fewer details, then the
  first targets only) -- for the longest sentences notes for later targets are now missing. Options:
  a larger `num_ctx` (VRAM / time cost; a model reload), a shorter system prompt, or splitting
  the Reading Guide per clause. The one-call option (3D B) is not viable at 4096 (its prompt was
  truncated in 46/48 cases).
- **Streaming (3D option C)**: not implemented. Option A already shows the vocabulary /
  translation after one short call (~2 s) and the Reading Guide after the second; streaming could
  show the first vocabulary items earlier (estimate in PHASE3-REPORT.md) but needs incremental JSON
  parsing and changes the failure model of a half-received result.
- **Reading Guide language quality** is the main remaining LLM issue: label-only notes (「…は主語と
  して読みます」), occasional Chinese words (整体, 被動態, 和) and English-only notes (now dropped),
  meanings of fixed prepositional frames. A validation + one repair for Chinese words, or a
  different model, belongs to the next phase (no word list was added in Phase 3).
- **Vocabulary candidates** come from the parse (noun chunks, verbs + particle, content words). A
  verb + preposition unit (relies on, depends on) is not offered as one candidate (left to the
  expressions); fixed multiword prepositions are not vocabulary candidates either.
- **XPOS**: the service code forwards the Penn tag (serviceVersion phase3b-xpos-1); verified in a
  throw-away container (tests 12/12, XPOS returned, parses identical, vocabulary classes unchanged).
  Activate with `docker compose build stanza-syntax && docker compose up -d stanza-syntax`.
- **Reading Guide after the final check**: useful coverage equals 2C, but notes still misuse grammar
  terms (preposition called 接続詞 / 形容詞句) and long sentences lose later targets to the prompt
  budget; a larger context did not help (the model skips targets). Next: a shorter system prompt,
  per-clause Reading Guide for long sentences, or a stronger model.
- **Floating Analysis**: verify manually (BROWSER-VERIFICATION.md D12); cancellation keeps a shared
  call alive for 0.5 s so a remount takes it over.
- Residual LLM-era schema types (`predicateStructure.schema.ts`, `focusedRelativeLink.schema.ts`,
  the span / core types in `grammarAnalysis.schema.ts`) are still used by the Stanza Tree code as
  plain types; their zod LLM-output schemas are unused and can be removed with that code.
