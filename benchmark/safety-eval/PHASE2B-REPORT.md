# Phase 2B report — Canonical Syntax Representation and non-complete inputs

Product branch `phase2b/csr` (from main `2af3495`, the adopted Phase 2A code); evaluation assets
on `phase2b/eval` (from develop `d689a75`). Nothing committed. Every Phase 2B gold label is a
provisional AI annotation (`provisional-ai-single`, `humanVerified: false`); the 96-sentence
corpus keeps the existing repository gold. The 96-sentence parity is change detection, not
accuracy.

## 1. Design

**CSR** (`src/features/grammar/domain/syntax/canonicalSyntax.ts`, schema version 1):
`{ status, parser: { engines: ['stanza-dependency'], authorityVersion }, text, tokens[], units[] }`.

- `tokens`: every Stanza token with UTF-16 offsets and an `origin`
  (`source` / `equation-surrogate` / `math-run` / `synthetic`, from the Projection).
- `units`: sentence units, each with `kind`, `traits`, `clauses`, `phrase`, `uncertainties`, and
  `reliability`. Parse status (`status`), input kind (`kind`) and reliability are independent.
- `kind`: `clause | subordinateClauseOnly | nonFinitePhrase | nounPhrase | prepPhrase | otherPhrase
  | fragment | undetermined`.
- `traits`: `imperative`, `multipleSentences`, `startsMidConstituent`, `endsMidConstituent`,
  `relativeClauseOnly`, `containsEquation`, `citationRemoved`, `labelPrefix`.
- Elements are source spans (`tokenIds`, `start`, `end`, `text`, `headTokenId`).
- An argument is one of three things:
  - `overt`;
  - `implied` (imperative *you*, with **no position by construction**);
  - `uncertain` (a parsed subject that starts with a preposition), with a reason.
- `PredicateNode`: verb, finiteness, mood, S / O / IO / C, connector, and `fivePattern`.
  `fivePattern` is either `applicable` with a pattern, or `not applicable` with a reason
  (`impliedSubject`, `noMainClause`, `nonFinite`, `uncertainSubject`, ...) and an optional
  reference pattern.
- `PhraseNode`: head span, head word, preposition, and dependents (modifier / postmodifier /
  relativeClause / appositive / coordinate with connector / label / other).
- Constituency output can later be added as another engine and as phrase boundaries on the same
  units, without changing the element model. It is not introduced in this phase.

**Reuse.**
- Clauses are built with the existing `buildSentenceCoreSetFromStanzaTokens` (top clause) and
  with `buildPredicateFrame` / `convertPredicateFrame` / `groundConstituentSpan` / `verbSpanFor`
  (inner clauses).
- The legacy projection `projectCanonicalSyntaxToCoreSet` gives the `SentenceCoreSet` that the
  existing grounding validation, Qwen-repair and display code consume. It is identical to the
  former converter output for 206 of the 208 recorded parses (all three sets, final code). The 2 intended differences:
  - `partial-of`: uncertain subject → null;
  - `d23-whereas`: inconsistent parse → undetermined.
- The existing `buildStanzaHierarchicalTree` stays the clause Tree. A new `buildPhraseTree`
  (role `phraseHead`, 中心語) builds the Tree for phrase inputs from the same CSR elements.
- `checkSkeletonTreeConsistency` verifies that every Basic Skeleton element has a same-span,
  same-role Tree node. `relabelUncertainSubjects` keeps an uncertain subject from being labelled
  主語 in the Tree.
- Phase 1 grounding validation and the Phase 2A Projection are unchanged.

**Flow.**
- Before: Stanza → converter → `SentenceCoreSet` → (validation) → skeleton / Tree. The input was
  either `ok` or `no-main-predicate` (notice only). An incomplete core stopped the display and the
  reading support (「文の骨格を確定できませんでした」).
- After: Stanza → **CSR** (kind / units / clauses / phrase / uncertainty) → legacy projection →
  the same validation → `buildSyntaxView` (Basic Skeleton) and `buildDisplayedStructureTree`
  (phrase Tree, or clause Tree + consistency check).
- Reading support runs for every state. ReadingGuide gets the Tree targets. The legacy structure
  LLM calls run only where they ran before (`usesLegacyStructureCalls`: an `ok` core with S and V).

**Kind detection** (`inputKind.ts`). The rules use only UD POS, features (VerbForm / Mood /
PronType), dependency labels, token order, punctuation and case. No word lists.
1. The root is not predicate-like:
   - nominal root → `prepPhrase` when a `case` precedes it, else `nounPhrase`;
   - ADJ / ADV root → `otherPhrase`;
   - anything else → undetermined.
2. Only non-finite forms on the head and its aux / cop → `nonFinitePhrase`.
3. The unit is `subordinateClauseOnly` (relative words add the `relativeClauseOnly` trait) when
   any of these hold:
   - a SCONJ `mark` comes before the root;
   - a PronType=Rel dependent comes before the root;
   - an **embedded wh-clause**: the first word is PronType=Int, belongs to the root clause, is
     outside the subject, the subject comes before the finite verb, and there is no "?".
4. Mood=Imp with no subject → `clause` + `imperative`.
5. Otherwise `clause`. A clause becomes `fragment` on partial-selection evidence, judged only from
   the first and last source tokens: a lowercase function word or verb at the start; at the end, a
   comma or conjunction, or a preposition that governs nothing.
6. A subject attached to a non-clausal token (a self-contradictory parse) → `undetermined`.

**Titles and headings** are not claimed from grammar. A phrase input gets the notice 「論文タイトル・見出し・図表の説明などの可能性」.

**Multiple sentences.**
- The service parses the whole selection as one sentence (`tokenize_no_ssplit`).
- The CSR splits units at `.!?` followed by a capitalised token, and only where every crossing
  dependency is `parataxis` or `punct`. A single-unit input is never altered.
- Text cut off by the Projection after a display equation (`after-sentence-boundary`) also sets
  `multipleSentences`.
- The UI shows unit 1 with a notice. The full per-unit UI is staged for Phase 2C (see the handoff).

## 2. Results (all cases: 146 + Phase 2A 30 + Phase 2B 32 = 208)

Runs:
- `../baselines/phase2b-2026-12-07/phase2a-final` (Phase 2A final code = main);
- `phase2b`: the full run;
- `phase2b-final`: `phase2b` with 5 records rerun after the post-run fix (wh-clause and
  trailing-sentence detection). The 5 are 2 changed cases, 2 controls (`d25-when`, `h19-long-50`,
  kind unchanged) and `d20` (see §4).

Reports:
- `COMPARISON.md`: Phase 2A vs the full `phase2b` run;
- `COMPARISON-final.md`: Phase 2A vs `phase2b-final`.

| metric (score-phase2b, all 208) | Phase 2A | Phase 2B |
|---|---|---|
| kind exact (CSR) | n/a | 205/208 |
| main clause vs not (coarse) | 182/208 | 205/208 |
| **non-clause shown as a main clause** | 8/39 | **0/39** |
| undetermined | 18 | 2 |
| structure shown / Tree shown | 168 / 168 | 206 / 206 |
| phrase head word | 0/21 | 18/21 |
| internal S/V/O/C all correct | 147/184 | 164/184 |
| five-pattern applicability | 192/202 | 200/202 |
| imperative implied subject | 0/7 | 7/7 |
| multiple sentences detected | 0/5 | 5/5 |
| ideal display (kind+head+internal+pattern) | 143/208 | 185/208 |
| expressions succeeded | 191/208 | 208/208 |
| Reading Guide targets available | 0/40 | 206/208 |
| Basic Skeleton / Tree mismatch | 0 | 0 |
| fabricated displayed elements / highlight mismatches / surface leaks | 0 / 0 of 1009 / 0 | 0 / 0 of 1097 / 0 |
| LLM calls mean | 2.90 | 2.97 |

**Non-complete inputs (56):**

| | Phase 2A | Phase 2B |
|---|---|---|
| ideal display | 8 | 50 |
| undetermined | 17 | 0 |
| structure / Tree shown | 17 | 56 |

By gold kind (ideal display):

| gold kind | Phase 2B |
|---|---|
| noun phrase | 13/16 |
| prepositional phrase | 5/5 |
| non-finite | 9/10 |
| subordinate-only | 7/8 |
| imperative | 6/7 |
| fragment | 5/5 |
| multi-sentence | 5/5 |

**Complete sentences (152):**
- ideal display: 135 in both versions;
- internal elements: 132/149 in both versions;
- corpus96 correct display: 90/96 in both versions; wrong-role elements: 9 → 6.

### Changed cases

- **Regressed: none** in `phase2b-final`.
- **Changed, and judged better:** `d23-whereas`, shown as undetermined. Phase 2A showed the wrong
  reading V=saturated, O="radar coherence preserved sensitivity". The parse attaches the main
  subject to a non-clausal token.
- **Remaining non-ideal non-complete cases:**
  - `title-gerund`: Stanza tags the gerund as a noun compound, so the case is shown as a noun
    phrase.
  - `caption-np-table` and `p2b-caption-fig`: the label is the root and the description is an
    `appos`, so 中心語 = "Table 2" / "Figure 4".
  - `p2b-title-and`: the parser's coordination scope.
  - `imp-let`: the `xcomp` is not shown as C.
  - `p2b-sub-when`: V="are imbalanced" (passive participle). The provisional gold reads SVC; both
    readings are defensible.
- **Unchanged known misses:** `title-question` fails grounding validation in both versions.

## 3. Grounding and consistency

`grounding-false-rejection-check.ts --with-phase2a --with-phase2b` was run on the final code over
the 208 cases. CSR projection rejections:
- 1 case, `title-question`, the same case as in Phase 2A.

Zero results:
- displayed-Tree rejections: 0 of 207 shown Trees;
- Skeleton–Tree mismatches: 0;
- CSR element position errors: 0 (every overt element reproduces the analysis text at its
  offsets).

Implied subjects have no position. Uncertain subjects are withheld from the skeleton and are not
labelled 主語 in the Tree.

## 4. Timing and LLM calls

Interleaved runs (`interleave/summary.json`, 30 cases, alternating order, fresh process each):

| | Phase 2A total p50 / p95 | Phase 2B total p50 / p95 | median paired difference |
|---|---|---|---|
| all 30 cases | 7992 / 11032 ms | 8470 / 11274 ms | +655 ms |
| 15 complete | 8220 / 11032 ms | 8578 / 11274 ms | +157 ms |
| 15 non-complete | 7459 / 8857 ms | 7953 / 9716 ms | +859 ms |

- The non-complete increase is the reading support Phase 2B now provides: ReadingGuide plus
  vocabulary and expressions, where Phase 2A stopped. LLM calls rose from 2.2 to 2.53 on these 15
  cases; imperatives went from 1.29 to 2.29.
- Stanza HTTP p50 is about 190–205 ms in both versions. Building the CSR takes milliseconds.
- **d20 timeout:** in the full run, `d20-internal-np-coordination` failed with an Ollama timeout
  (120 s) and failed again in 2 immediate reruns. The Qwen request body was byte-identical to
  Phase 2A's, which succeeded. After that, 5 Phase 2B runs, 5 Phase 2A runs and 13 direct curl
  replays of the same body all answered in 6–10 s. The records are kept in `d20-reruns/`.
- This is treated as a transient Ollama non-response, not a code change. It does show that a Qwen
  failure still hides an available CSR (Phase 2C handoff).

## 5. Phase 2A leftovers (section 8)

None of the leftovers is resolved by the CSR, and none was changed in this phase:
- equation apposition;
- PP extent after the surrogate;
- the "Equation (4)" subject extent;
- `MATH_EXPR` reaching Qwen;
- the double Stanza parse (about +0.2 s, display-equation sentences only).

Each needs a change to the Projection, the representation selection or the LLM input. See
`PHASE2-HANDOFF.md`.

## 6. Tests and builds (product worktree)

- `vitest run`: 1736 passed, 1 skipped. Without the gitignored Stanza artifacts: 1718 passed,
  19 skipped (153 files passed, 7 skipped).
- `tsc -b`: 0 errors. `oxlint`: 0 warnings and errors.
- `vite build`: OK. The chunk-size warning also appears when building the Phase 2A code.

## 7. Post-adoption verification (conditional adoption, 2026-12-07)

No LLM re-inference. Tools:
- `rebuild-syntax-display.ts` rebuilds CSR, legacy core set, Basic Skeleton view, Structure Tree,
  Tree rejections and Skeleton–Tree mismatches for all 208 records from the RECORDED Stanza
  output, using a fetch stub with the variant's own client and builders;
- `compare-syntax-rebuild.ts` compares two rebuilds per case, and a rebuild against the displays
  recorded in the run.

Outputs are in `../baselines/phase2b-2026-12-07/rebuild/`.

The recorded effective core equals the rebuilt core in 208/208 cases (no Qwen change to any core).
A rebuild with the code that produced each record reproduces the recorded skeleton view and Tree
in 208/208 cases.

### 7.1 Wh-clause rule and trailing-sentence detection (added after the evaluation)

The pre-fix code is the final code with the three post-evaluation edits reversed.

| | pre-fix → post-fix |
|---|---|
| cases changed | 2 of 208 (`REBUILD-prefix-vs-final.md`) |
| `p2b-sub-when` | clause → subordinateClauseOnly; 型 SV → 該当なし（主節がないため） |
| `p2a-eq-then-new-sentence` | trait `multipleSentences` + notice |

For both cases the Tree, legacy core set, Tree rejections and Skeleton–Tree mismatches are
unchanged. The control cases `d25-when` and `h19-long-50` (wh-word in a preposed adverbial clause)
are unchanged, and no other case changed on any surface.

### 7.2 Head word vs central nominal expression (new problem found, fixed)

**Finding.** The CSR kept `headWord` (one token) apart from a span named `head`, but:
- `head` was the head word with its premodifiers, and for a prepositional phrase it also contained
  the preposition ("Toward robust uncertainty quantification", "In contrast");
- the Basic Skeleton and the Tree labelled that span 中心語, which means the head word, with the
  real head word only in parentheses;
- the evaluation scored only the head word, so the mix-up was not measured.

**Fix.** CSR schema version 2, pipeline version `phase2b-csr-2`. `PhraseNode` now has three
separate fields:

| field | meaning | example |
|---|---|---|
| `headWord` | the grammatical head, one token | quantification |
| `headPhrase` | the central nominal expression: head word plus its own premodifiers, never the preposition | robust uncertainty quantification |
| `preposition` | the preposition, or null | Toward |

Display:
- the Basic Skeleton shows the rows 前置詞 / 中心の名詞句 / 中心語 (中心の名詞句 is omitted when it
  is one word);
- the Tree shows a 前置詞 node (role `phrasePreposition`) and a 中心の名詞句 node (role
  `phraseHead`) that carries the dependents.

**Check.**
- The rebuild changed exactly the 22 phrase cases (`REBUILD-csr1-vs-csr2.md`):
  - 17 noun phrases: field rename only, with identical text and Tree;
  - 5 prepositional phrases: the preposition was separated, and only these Trees changed.
- A new deterministic check (`headStructureProblems`, no gold needed) found 0 problems in 208
  cases. It requires that the head word is one token inside the head phrase, that the head phrase
  holds no preposition or `case` marker, and that every element is a source span.
- A re-render of the phrase records without the LLM (`rerender-phrase-display.ts` →
  `phase2b-final-csr2`) found 0 fabricated elements, 0 leaks and 0 highlight mismatches in 1116
  checked highlights (1097 before; the head word and preposition are now separate elements). The
  gold-based scores are unchanged (head word 18/21).
- For the 5 prepositional phrases the Tree reading targets changed ("In contrast" → "contrast",
  …). Their recorded ReadingGuide output was generated for the old targets and was not re-run.

### 7.3 Multiple sentences: detection vs complete analysis (reported separately)

**Detection** (the input is known to contain more than one sentence): 5/5 gold multi-sentence
inputs.
- 4 by CSR units;
- 1 by the Projection's `after-sentence-boundary` removal.

The unit count is now also correct for all 5. A new problem was found and fixed: in "The data
were filtered. Outliers were removed. The remaining samples were normalized." Stanza attaches
sentence 2 to sentence 1 as `conj`, with no conjunction. Before the fix this produced:
- 2 units;
- the notice 「2つの文」;
- "were removed" from sentence 2 in sentence 1's skeleton core as a coordinated predicate.

The splitter now also accepts a cross-boundary `conj`. Crossing links
are also counted against all earlier tokens; before, only the last unit was considered, which
missed a sentence attached to an earlier one. Revised on review (§7.6): first only a `conj`
without `cc` was accepted. The rebuild changed only this 1 case (`REBUILD-split-fix.md`).

**Complete analysis and display of every sentence: NOT supported.**
- The service parses the selection as ONE sentence, so units 2+ are re-rooted fragments of that
  parse (reliability `low`, `sentenceSplitNotParsed`).
- The Basic Skeleton shows unit 1 only.
- The Structure Tree is the single whole-input tree, not one tree per sentence.
- Vocabulary, expressions and ReadingGuide treat the whole selection as one.
- Text removed after a display equation is not analysed at all.

The staged plan is in `PHASE2-HANDOFF.md`.

### 7.4 Gold-label caveat (kept for later phases)

Every Phase 2B input-kind / head / internal-element gold label is a single provisional AI
annotation (`provisional-ai-single`, `humanVerified: false`). Development continues on that basis:
- the numbers in §2 and §7 show agreement with that annotation, not verified accuracy;
- disputed readings are not counted as code errors without human adjudication (e.g. `p2b-sub-when`
  SVC vs passive, `title-gerund`, the caption heads).

### 7.5 Checks after the follow-up

| check | result |
|---|---|
| `vitest run` | 1738 passed, 1 skipped |
| `tsc -b` | 0 errors |
| `oxlint` | 0 |
| `vite build` | OK |
| grounding probe (`--with-phase2a --with-phase2b`, final code) | CSR core rejections 1 (`title-question`, as before), displayed-Tree rejections 0, Skeleton–Tree mismatches 0, CSR element position errors 0 |

### 7.6 Sentence-boundary rule review and ReadingGuide re-run for the prepositional phrases

**Boundary rule.** A boundary candidate needs all of the following:
- a source sentence-final mark (`.`, `!`, `?`) as its own PUNCT token;
- a capitalised token immediately after it;
- every dependency crossing that position is `parataxis`, `punct` or a `conj` whose conjunct
  is on the right-hand side.

Commas, semicolons and lowercase continuations are never candidates, so coordination inside a
sentence is never split, whether or not it has a conjunction. The conjunction alone decides
nothing. The first follow-up version refused a `conj` that had its own `cc`, which wrongly kept
"…. And outliers were removed." as one sentence; that condition was removed.

Live Stanza parses (also unit tests with the same parse shapes):

| input | Stanza link | units (expected) |
|---|---|---|
| We collected, processed, and analyzed the data. | conj + cc, no boundary candidate | 1 (1) |
| We collected, processed, analyzed the data. | advcl / conj, no candidate | 1 (1) |
| We collected the data; outliers were removed. | parataxis after ";", no candidate | 1 (1) |
| We collected the data. Outliers were removed. | parataxis | 2 (2) |
| We collected the data. And outliers were removed. | conj (with cc "And") | 2 (2) |

Rebuild of all 208 cases before vs after the revision: 0 cases changed (`REBUILD-conj-boundary.md`).

**ReadingGuide with the new targets.** The 5 prepositional-phrase cases were re-run with the final
code: Qwen analysis + ReadingGuide, 2 LLM calls each, records in `pp-readingguide-rerun/`.
- Every reading step (10/10) refers to an existing Tree target (`tree-1` = 中心の名詞句,
  `tree-1-0` = the modifier) and quotes that target's text. The displayed targets and the
  explanation match.
- Content observations (LLM wording, not grounding):
  - `pp-contrast` calls "contrast" a verb;
  - `p2b-pp-under` says the head expression is a 主語.
- The preposition is no longer explained. The 前置詞 node is one word without children, so it is
  not a ReadingGuide target, and the fixed expressions "In contrast (to)" / "In addition (to)"
  are not explained as units (the old targets "In contrast" / "In addition" were). This is left
  for a design decision (handoff); nothing was changed.
