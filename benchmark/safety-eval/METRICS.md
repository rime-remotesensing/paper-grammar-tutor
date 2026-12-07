# Metric audit (Phase 0 / Phase 1 safety evaluation)

Every number produced by `score.ts` belongs to exactly ONE of the families below. Do not
combine them, and never present a family as something it is not.

| Family | What it compares against | Is it linguistic accuracy? |
|---|---|---|
| **G — gold agreement** | hand-written gold (`cases.ts`, provisional AI-only; 96-sentence repo gold, not re-audited) | provisional only |
| **I — implementation agreement** | another implementation (96-sentence parity, corpus "hard gates", existing Tree flags that are structural) | **no** |
| **N — grounding invariants** | the source text / parser tokens only (no gold) | **no** (well-formedness, not correctness) |
| **P — parser accuracy** | gold dependency/constituency trees | **not measured** (no gold trees exist) |
| **C — converter accuracy** | gold trees fed to the converter | **not measured** (no gold trees exist) |
| **R — runtime** | wall clock, call counts, resource samples | n/a |

## Metric definitions

| Metric | Family | Unit / numerator | Denominator | Exclusions / caveats |
|---|---|---|---|---|
| fabricated / ungrounded displayed elements | N | displayed skeleton slots + Structure Tree nodes (non-empty text) failing: offsets out of range (`ungrounded-offsets`), text≠slice (skeleton only), end not on a token boundary (`subword-or-misaligned`), or internal token shown (`placeholder-leak`: `MATH_EXPR`, `[EQUATION`, `the formula` when absent from the source) | count of elements (no denominator) | Tree text-mismatch is not counted (Tree text may be a presentation form). Only what is DISPLAYED is checked. |
| wrong-role elements | G | displayed, grounded slot ≠ gold slot (citation-insensitive text comparison); for non-clausal gold, every displayed slot | count | depends on provisional gold |
| correct display | G | clause gold: skeleton shown and S, V, IO, O, C, pattern all match; non-clausal gold: state `no-main-predicate` | all cases with gold (= all scored cases) | `core-failure` / `validation-failed` on a clause gold count as NOT correct |
| undetermined | R/G-free | skeleton not shown (any notice state), excluding `analysis-error` | all cases | — |
| false rejection | G | clause gold, skeleton withheld (`validation-failed` or `no-main-predicate`) although the parser-derived core matches the gold | clause-gold cases | **depends on the gold judgement**: if the gold is wrong, a "false rejection" may be a correct rejection and vice versa |
| non-clausal shown as complete | G | candidate gold has no main finite predicate (or non-clausal kind) and a skeleton with a verb is shown | candidates with such gold (20) | provisional gold |
| complete-sentence skeleton (slot rates) | G | slot match | clause-gold cases where a skeleton was shown (slot rates) / all clause-gold cases (item rate) | slot denominators shrink when skeletons are withheld — read together with undetermined |
| existing Tree flags (`evaluateTree`) | mixed G/I | flags per case | corpus96 cases whose analysis text equals the raw text and whose Tree is shown | cases altered by normalization (citations, equations) are excluded because gold offsets are on the raw text |
| reading support (vocabulary / expressions / translation / Tree shown) | R | cases where shown / succeeded | all cases | expression *quality* is not judged |
| parity (96 sentences) | I | converter output == frozen adapter output on regenerated parses | 96 | change detection only |
| LLM calls, timings, resources | R | — | — | runs are sequential; GPU numbers are whole-GPU |

### Phase 2A additions

| Metric | Family | Unit / numerator | Denominator | Exclusions / caveats |
|---|---|---|---|---|
| placeholder leak (revised) | N | a displayed slot / Tree node contains `MATH_EXPR`, `[EQUATION` or `the formula` MORE often than the faithful source rendering of the same analysis range (re-derived in the scorer from the RECORDED projection, by position) | count | replaces the Phase 1 rule "marker present and absent from the whole source", which could not judge a source that itself says "the formula"; on all Phase 1 records both rules give the same count |
| unintended source loss | N | a run of source characters with no counterpart in the analysis text (neither copied nor covered by a recorded synthetic range), classified as citation / equation-only / next-sentence (after a display equation, starting with a capital) / **unintended** | cases with ≥1 unintended run | classification is pattern-based; whitespace runs ignored |
| highlight consistency | N | a displayed Basic Skeleton slot or Tree node whose source highlight (`projectAnalysisSpanToSourceHighlight` of the variant, recorded by the adapter) spells a different text (citations and whitespace ignored) | displayed elements checked | records before Phase 2A have no highlight data (0 checked) |
| surface leaks | N | vocabulary items (positional reference) and expression examples (source reference) as DISPLAYED (variant's own `groundVocabularyForDisplay` / `prepareExpressionsForDisplay`) containing an internal spelling | count | — |
| LLM free-text mentions | — | reference translation / ReadingGuide step text containing an internal spelling more often than the source | cases per surface | LLM wording, not a span; reported, not counted as a displayed-element leak |
| normalization changes / raw Stanza changes | I | cases whose analysis text differs between variants; cases with identical analysis text but different raw Stanza output (must be 0) | all cases | change detection |
| equation representation | I | per case, the representation the Phase 2A pipeline chose (`none` = no display equation, `surrogate`, `without-equation`), recorded by `adapters/phase2a.ts` | cases | descriptive |
| alignment check vs recorded tokens | N | the subword/misalignment check converts the RECORDED (raw, Python code-point) Stanza offsets to UTF-16 by position before comparing with displayed spans | — | scorer fix found in Phase 2A: without it an astral character before a span was reported as misalignment of a correct span; Phase 1/0 counts are unchanged except the astral case `p2a-astral-symbol`, which Phase 1 really mis-sliced |
| word absent from source | N | a displayed word (skeleton slot incl. subject head and V, Tree node, expression example) that occurs nowhere in the source sentence (case-insensitive; punctuation-trimmed; a hyphen part of a source compound counts as present) — reported as `word-absent-from-source:<word>` | count (within fabricated / surface leaks) | added after the browser-reported head leak "（formula）", which the phrase markers did not catch |
| head / V positional rendering | N | displayed subject head or V differs from the positional source rendering of its span (`not-source-rendering`); an omitted head is not checked | count | — |
| surrogate representation probe (`math-representation-probe.ts`) | I | role of the slot head vs a control noun phrase; surrounding tokens' (upos, deprel, head) agreement with the control parse | templates × representations | control-based: where the control itself is an unnatural reading (appositive template) the "match" is not a correctness judgement |

### Phase 2B additions (`score-phase2b.ts`, `compare-phase2b.ts`)

Gold: `cases-phase2b.ts` (`PHASE2B_CASES`, 32 added cases; `PHASE2B_EXTRA_GOLD`, input-kind /
head / internal-element gold for 30 existing candidates). Every Phase 2B gold label is a
provisional AI annotation (`provisional-ai-single`, `humanVerified: false`); complete sentences of
the 96-sentence corpus keep the existing repository gold (kind = clause). Each row records its
gold provenance.

| Metric | Family | Unit / numerator | Denominator | Exclusions / caveats |
|---|---|---|---|---|
| input kind (exact) | N | displayed CSR kind (`display.csr.units[0].kind`) == gold kind; an imperative is gold kind `clause` + imperative flag | cases with a CSR | Phase 2A has no kind: n/a |
| input kind (coarse) | N | main clause vs not: a main-clause display for gold clause/fragment, any non-main display (phrase / subordinate-only / non-finite / no-main-predicate) for the other kinds | all cases | Phase 2A display states mapped coarsely (skeleton → main clause, no-main-predicate → non-clausal, core-failure → undetermined) |
| non-clause shown as a main clause | N | gold kind phrase / subordinate-only / non-finite and the display is a main-clause skeleton | those cases | the Phase 2B acceptance metric for "従属節を主節として表示しない" |
| undetermined | N | display state undetermined / core-failure / validation-failed / analysis-error | all cases | — |
| structure shown / Tree shown | N | a Basic Skeleton structure (clause or phrase) / a non-empty Structure Tree is displayed | all cases | — |
| phrase head word | N | displayed phrase head word == gold head word (case-insensitive) | gold phrase cases with a head word | — |
| internal elements | N | per slot (subject, verb, object, complement), displayed == gold or gold alternative; subject gold `implied`/`none` matched by an implied / absent display | cases with internal gold | for non-finite / subordinate inputs "internal" = the inner clause |
| five-pattern applicability | N | the displayed pattern is applicable exactly when gold says so (`patternApplicable`); an imperative reference pattern counts as NOT applicable | cases with that gold | — |
| imperative implied subject | N | subject shown as implied (`（主語 you の省略）`), with no source span | gold imperatives | — |
| multiple sentences detected | N | CSR trait `multipleSentences` | gold multi-sentence inputs | — |
| ideal display | N | kind + head word + internal elements + pattern applicability all correct (each where gold exists) | all cases | strict conjunction |
| Reading Guide targets available | N | ReadingGuide received ≥1 Tree target | all cases | Phase 2A gave targets only through the legacy path: n/a for non-clausal displays |
| Basic Skeleton / Tree mismatch | N | cases where `checkSkeletonTreeConsistency` reported a skeleton element without a same-span, same-role Tree node | all cases | must be 0 |
| reliability low | I | CSR unit reliability `low` (partial selection, multiple sentences, uncertain subject, ...) | all cases | descriptive: a correct low-reliability display is intended |
| LLM calls / timing | R | per-case means / p50 / p95 | all cases | sequential runs; see the interleaved comparison for speed |

Deterministic checks (`rebuild-syntax-display.ts`, no gold, no LLM):

| Check | Family | Unit | Notes |
|---|---|---|---|
| head structure | N | per phrase unit: `headWord` is ONE token inside `headPhrase`; `headPhrase` contains neither the `preposition` nor a `case` marker of the head; each element reproduces the analysis text at its offsets | added after the post-adoption audit found the preposition inside the span labelled 中心語 |
| rebuild change set | I | cases whose CSR / core set / skeleton view / Tree / Tree rejections / Skeleton–Tree mismatches differ between two code versions on the same recorded parses | change detection only |
| rebuild fidelity | I | rebuilt view and Tree == the display recorded by the run | 208/208 with the code that produced the records |

The phrase head word metric (`score-phase2b.ts`) compares the head WORD only; the central
nominal expression (`headPhrase`) has no gold and is covered by the head-structure check.

The existing `score.ts` metrics also accept the Phase 2B display states: `phrase`,
`subordinate-only` and `non-finite` are checked for fabricated elements (every displayed element
must be a source span) and count as correct non-main displays for non-clausal gold; `undetermined`
is a withheld display (not a false rejection).

### Phase 2C additions (timing and failure isolation)

| Metric | Family | Unit | Notes |
|---|---|---|---|
| data-ready times (`timeline-run.ts`) | R | ms from the analysis start until: Stanza HTTP done; projections chosen; Basic Skeleton + Tree data built; vocabulary + translation data (grammar track / combined result); ReadingGuide data; all done (incl. legacy structure calls) | no rendering; each variant's own functions; cold = all in-memory caches reset, warm = second run in the same process |
| CSR build + validation | R | buildCanonicalSyntax + legacy projection + grounding validation on the parse, ms | measured separately on the same parse |
| rendered times (`browser-timeline.ts`) | R | ms from the click on the analyze button until the first DOM commit showing each area's result (MutationObserver) and until the next frame (two requestAnimationFrame callbacks) | headless Chrome; tree = interactive Tree buttons present; warm = same tab after クリア |
| LLM calls | R | provider calls (data timeline) / Ollama /api/chat requests seen by the browser | — |
| median / p95 / paired difference | R | per variant × cache × group (complete / non-complete, provisional AI gold) | p95 over 12–30 cases is indicative only |
| failure isolation (`browser-faults.ts`) | N | per scenario, pass when every area shows the expected final state | faults injected at the network boundary; no service is stopped |
| Qwen influence probe (`REBUILD_FORCE_UNCERTAIN=1`) | I | skeleton views that change when Qwen's complement verification returns 'uncertain' for every case | Phase 2B vs Phase 2C code on the same parses |

### Phase 3 additions (`score-phase3.ts`, `llm-inventory.ts`, `summarize-learning-timing.ts`)

- **Learning-support success**: the learning-support area is ready (not an error); schema-invalid
  results; reference translation present; Reading Guide ready; repair calls.
- **Internal-notation leaks**: "MATH_EXPR", "[EQUATION_n]" or the surrogate "the formula" (when the
  source does not say it) in any LLM free-text field shown to the reader.
- **Mathematics kept**: every relational / assignment math run of the source (its symbol and number
  tokens) and every display-equation placeholder ("[式 (n)]") appears in the reference translation.
- **Language**: a shown field containing simplified-Chinese-only characters or Chinese words
  (短語, 整体, 被動態, 植被, 和 between Latin words); a shown field (> 20 chars) with no Japanese.
- **Part of speech vs the provisional annotation** (`cases-phase3.ts` `pos`; AI, NOT human gold), per
  shown vocabulary item whose word equals an annotated span: *specific* (the exact category, e.g.
  presentParticiple, verbPreposition), *compatible* (coarser, not contradicting: nounPhrase for a
  compound noun, verb for a participle), *contradiction* (incompatible), *abstained* (the variant
  reported it as undetermined / uncertain). Phase 2C / 3A labels are the LLM's own coarse labels.
- **Multiword compound kept whole**: annotated multiword compound nouns shown as one vocabulary item.
- **Whole-prepositional-phrase target**: for a prepositional-phrase input, a Reading Guide target
  whose text is the whole phrase, and a note for it.
- **LLM cost**: calls, prompt / output tokens (Ollama prompt_eval_count / eval_count), wall time per
  call (includes queueing behind earlier calls; Ollama runs one request at a time here).
- **Timings**: ms from the analysis start to the syntax display data, the vocabulary / translation
  data, the Reading Guide, all done; cold (caches reset) and warm; median, p95, paired difference.

## Triage labels

`score.ts` attaches a heuristic `triage` label to gold mismatches (pipeline fallback / parser
suspect / converter: marked or non-finite root / unresolved). It is a pointer for inspection,
not a measurement of parser vs converter error — that needs gold trees (families P and C).
