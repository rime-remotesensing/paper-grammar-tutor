# Phase 5 report — CSR / Structure Tree rework, and adoption of the Bt parser

Product branch `phase5/csr-tree` (from main `df3a938`, uncommitted); evaluation branch `phase5/eval`
(from develop `965816d`, uncommitted). Judgements marked "AI" are provisional and need a human review.

## 1. What was wrong in the conversion (main `df3a938`)

- **The same syntax was derived several times.** `analyzeSyntaxAuthority` built the core set from the
  parse; `buildCanonicalSyntax` built it again (same converter) for the CSR; the Structure Tree
  (`stanzaStructureTree.ts`, 2 920 lines) re-derived clauses and constituents from the raw tokens with
  its own copies of the constituent rules (`contiguousIslandContaining`, stop sets, citation pruning) plus
  some forty single-purpose passes (enumeration recovery from surface text, drift trimming, ownership
  audits, deep-nesting fallbacks); `skeletonTreeConsistency` existed only to detect the disagreement.
  Vocabulary roles (`vocabularyGrammar.roleOf`) and Reading Guide facts (`readingTargetSyntax`) each read
  the raw relations again with their own role tables.
- **Dead code of the removed LLM structure analysis** stayed in the product: `structureTree.ts`
  (Hybrid / core-only Tree builders), `hybridPredicateMerger`, `relativeLinkGrounding`,
  `relativeClausePresentation`, `coordinationListParser`, `clauseDisplayLabel`, the PredicateStructure
  and FocusedRelativeLink schemas, the regex coordination detector of `coordinationGroupPresentation`.
- **Valid analyses rejected:** the conj chain of a clause was collected depth-first, so a nested
  coordination ("A, B and C" with C attached to B) came out of order and `validateGroundedSentenceCoreSet`
  rejected the sentence (`d34`, Phase 4's new hard failure with Bt).
- **Content lost:** clausal `appos` / `parataxis` (semicolon lists after a colon, "as follows: [formula]"),
  verb-headed `xcomp` (the to-infinitive of k1), material excluded by a constituent rule and not
  rendered elsewhere. A0 hid 62 content words in 18 of the 294 development inputs (B0: 61 / 21).
- **Spans:** a copular complement reached across a semicolon into the next clause ("adequate; staffing
  was insufficient; …"); a tight appositive symbol was cut from the subject ("reflectance ρ_NIR"); a
  phrasal-verb particle was left out of the verb.
- **Parent / child:** subordinate clauses after the main verb hung at the top level instead of under the
  verb they modify; a clause marker was shown as a row "Although (節)" with the clause content below it.
- **Roles mixed up:** the predicate of a subordinate clause was labelled 「動詞・文を修飾（副詞的）」 in the
  vocabulary (93 such items on the development set) — the clause modifies the verb, its predicate does not.
- **Labels:** with Bt, "Figure 5. The model was trained …" was split into a noun phrase and a second
  sentence; "Fig. 3" became the head of a caption.

## 2. Design after Phase 5

- **One parse → one CSR → every display.** `analyzeSyntaxAuthority` only fetches and caches tokens.
  `syntaxTrack.resolveSyntax` builds the CSR once and decides every status from it (no-main-predicate,
  validation-failed, ok). The Basic Skeleton is the CSR's primary unit; the Structure Tree is built per
  CSR unit from the CSR's normalised tokens with the same constituent functions as the skeleton
  (`syntax/clauseTree.ts`, ~640 lines, replacing 2 920); vocabulary roles and Reading Guide facts read the
  same normalised tokens and the same clause classification (`syntax/clauseForm.ts`).
- **CSR additions:** `primaryUnitIndex` (a leading label unit is not the skeleton's sentence),
  `demoteLeadingLabel` (a leading "Noun Number." label root is re-attached as `discourse` of the content),
  schema v3.
- **Tree builder:** one recursive walk; every dependent is decided once (inline / own node), so nothing is
  shown twice and no cycle can arise; a final coverage pass attaches any content subtree nobody shows to
  the node that shows its head. Clause-level nodes carry `clauseType` + `clauseLabel` (主節, 副詞節（従属節）,
  関係節, 名詞節（目的語）, to不定詞句（副詞的）, 分詞構文（副詞的）, 現在分詞句（名詞を修飾）, 並置された節,
  列挙された節 …) and their marker; the CSR / display separation is the StructureTreeNode model with
  `presentationSpan` (head part shown on the row) and header rows for clauses.
- **View:** a clause row shows marker + clause label (its content below); every node with children has a
  ▸/▾ toggle (noun-modifying clauses start collapsed, showing their text as before); coordination boxes
  use only the coordination the builder recorded; a modifier row names what it modifies (tooltip / aria);
  the vocabulary card shows 「節の働き」 for a clause predicate; long part-of-speech labels wrap (CSS).

## 3. Rules removed, merged, added

- Removed: `stanzaStructureTree.ts` and its passes; Hybrid / core-only Tree builders; the LLM-era helper
  modules and schemas listed in §1; the regex coordination detection and text coordination parsing of the
  view; the single-child complement prefix derivation; the duplicated core-set derivation in
  `analyzeSyntaxAuthority`; the legacy display-state helpers of `syntaxDisplay.ts`.
- Merged: constituent spans of every Tree argument = the skeleton's (`groundConstituentSpan`); clause
  boundaries (`clauseBoundaryIds`) shared by skeleton and Tree; one clause classification for Tree labels,
  vocabulary roles and Reading Guide facts; coordinated-predicate chain (`coordinatedPredicateChain`).
- Added / changed (general, structural): transitive conj chain in source order; conjuncts outside the
  chain are boundaries; tight appositive kept in a constituent; adjacent `compound:prt` in the verb;
  leading-label demotion + primary unit; marker = first mark (+ adjacent marks / `fixed`); parenthetical
  citations (bracketed groups whose content is a citation) left out of node spans, narrative citations
  shown; participle `amod` in vocabulary noun chunks; vocabulary role = role inside its clause (+ the clause
  named) and, for a clause predicate, the clause's function and attachment.
- Parser service: `PGT_STANZA_MODEL` (`default` | `accurate-dep`), explicit processor models, offline
  (`download_method=None`, `HF_HUB_OFFLINE`), `parser.model` in every response; the app rejects a parse of
  another model (`STANZA_SYNTAX_MODEL`, part of every cache key). Image build arg `STANZA_MODELS` (Bt not
  baked in by default), `requirements-accurate.txt` pinned, health-check start period 60 s.

## 4. A0 / B0 / A1 / B1 (development: 294 Phase 4 inputs; held-out: 40 new sentences)

| | A0 | B0 | A1 | B1 |
|---|---|---|---|---|
| validation-failed / undetermined (dev) | 1 / 1 | 2 / 0 | 1 / 1 | 1 / 0 |
| Tree withheld (dev / held-out) | 0 / 0 | 1 / 1 | 0 / 0 | 0 / 0 |
| content words not shown (dev, cases) | 62 (18) | 61 (21) | 0 | 0 |
| content words not shown (held-out) | 25 | 29 | 0 | 0 |
| shown twice / sibling order / skeleton–Tree mismatch / grounding | 0 / 3 / 0 / 0 | 0 / 1 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| clause-level nodes (dev) | 0 | 0 | 171 | 176 |
| S/O/C vs provisional gold, Phase 4 new + known (dev now) | 69/73 | 70/73 | 69/73 | 70/73 |
| held-out S / V / O / C | 33/34 · 34/35 · 15/18 · 1/3 | 31/34 · 34/35 · 17/18 · 1/3 | 33/34 · 34/35 · 15/18 · 1/3 | 34/34 · 35/35 · 17/18 · 1/3 |
| held-out kind / clauses / coordinations / visible / roles | 38/40 · 10/23 · 6/8 · 48/59 · 0/5 | 37/40 · 11/23 · 7/8 · 45/59 · 0/5 | 38/40 · 21/23 · 6/8 · 59/59 · 5/5 | 38/40 · 22/23 · 7/8 · 59/59 · 5/5 |
| predicate shown as a modifier word in the vocabulary (dev) | 93 | 91 | 0 | 0 |
| Reading Guide targets (dev) | 1082 | — | 1320 | 1363 |

Model effect: B0−A0 and B1−A1; conversion effect: A1−A0 and B1−B0. Conversion removed every lost word,
the d34 rejection and the role confusion with either parser and changed 7 (A) / 15 (B) skeletons, all
judged better (figure labels, tight appositives, phrasal verb, d34). The model adds S/V/O precision on
top (held-out S 34/34, V 35/35, O 17/18 with Bt). Held-out run 1 (blind, before the last fix) and run 2
(after one development-driven fix: the conjunction of a coordinated clause, seen in `d28`) score the same.

Held-out failures of B1: h5-19 (expletive "It … unclear whether …": subject empty → fragment; the
whether-clause stays inside the complement — conversion), h5-40 (second "that"-clause: scorer counts the
coordinated subject branches as not one group; display correct after run 2), h5-14 ("allows users to
estimate": Bt `iobj`+`xcomp` → pattern not classifiable — model), h5-04 / h5-36 (gold errata: the whole
coordinated complement is a correct C; a relative-only input is subordinateClauseOnly by design).

## 5. Phase 4 changes re-checked (AI)

`../baselines/phase5-2026-12-08/judgement-phase4-changed.json`: the 65 cases whose display changed with Bt
in Phase 4, now B1 vs A1: better 35, worse 3, neutral 9, identical 18 (existing 51: 25 / 3 / 6 / 17).
d34: fixed (validation passes, four predicates). Phase 4 regressions now: d28 / bh22 (list items shown),
p2a-eq-colon-final (formula shown), p2a-eq-unicode (ρ_NIR in subject), caption-clause / caption-np-derived
(label), p3-math-inline / p2b-np-relationship / bh20 (identical to A1) — resolved; h24 / n07 (PP inside the
noun phrase) — still a model attachment choice (h24 worse, n07 ambiguous). Remaining B1-worse: h24, d33
(shared "from three sensors" shown as an aside of the first member), math-in-adjunct (minus sign tagged as
a conjunction). A0→A1 sample (25 of 137 changed Trees): better 15, neutral 10, worse 0
(`judgement-a0-a1-sample.json`).

## 6. Time and resources

- Product code per sentence (CSR + skeleton + Tree + view, Node): median 0.22 ms, p95 0.6 ms, max 19 ms
  (first call); long ≥ 40 words: median 0.7–0.9 ms. Unchanged by Phase 5.
- Browser (headless Chrome, cold, 10 sentences incl. 4 of 40–86 words, A1 vs B1 on the product service
  code in comparison containers): Basic Skeleton painted at median 248 ms (A1) / 452 ms (B1) for normal
  sentences, 868 / 1148 ms for long ones; Tree interactive at the same time as the skeleton; Reading Guide
  final median 7.8 s / 7.1 s; translation 4.9 s / 3.7 s (LLM dominated); no timeout.
- Failure / race tests in headless Chrome (`safety-eval/browser/browser-faults.ts`: Qwen delay / timeout /
  HTTP 500, Stanza failure, Reading Guide failure, stale late completion, rapid consecutive analyses,
  cancel on new analysis / clear, mode switch, retry after timeout keeps the syntax and the Tree pin, pin
  and note kept during progressive results, PDF progressive / new selection / other PDF during the LLM,
  Floating Analysis availability): A1 19/19, B1 19/19. Two scenarios first failed on A1 / B1 only because
  the harness clicked the first button of the Tree, now the ▸/▾ toggle; the selector was changed to the
  node button (`.structure-tree-node`, present in old and new UI) and A0 / A1 / B1 then pass. The three PDF
  scenarios need a PDF containing the scenario sentences (regenerated with make-test-pdf.ts); A0 failed them
  the same way before. Floating Analysis itself needs a manual check (no Document PiP in headless Chrome).
- Parser (Phase 4, unchanged): Bt CPU normal p95 0.37 s, long p95 1.26 s, RSS 2.7 GB peak; container RSS
  idle 2.37 GiB (A 1.12 GiB). Co-existence: CPU Bt costs Qwen ~2–3 % (Phase 4); the browser runs above
  ran Qwen with the Bt container up without failure.

## 7. Service, reproducibility, licences

- Product service code with `PGT_STANZA_MODEL=default` / `accurate-dep` reproduces the Phase 4 records on
  293/293 inputs each (tokens, heads, relations, features, Penn tags); service pytest 14/14 for each.
- `UNEXPECTED` at start-up (`discriminator_predictions.*`, `electra.embeddings_project.*`): weights of the
  ELECTRA pre-training head and of an embedding projection that ElectraModel does not create when
  `embedding_size == hidden_size` (1024 = 1024); no MISSING key, so the encoder is fully loaded and the
  warning has no effect on the parse (UD LAS of Phase 4 obtained with the same loading).
- Pinned: Stanza 1.14.0; transformers 5.26.0, tokenizers 0.23.3, safetensors 0.8.0, huggingface_hub 2.6.0.
  Models (resources.json md5 / file sha256): pos combined_electra-large cfd9661c… / bbfee569…, depparse
  combined_electra-large 19fd52ba… / 93ded24e…, tokenize combined_nocharlm 249f1bb1… / 0b67d0cc…, lemma
  combined_nocharlm cc8fd881… / 775d4296…, pretrain conll17 c3395804… / edde4c19…. electra-large: commit
  c13c3df7efadc2162f42588bd28eb4e187d602a5 of the main branch, pytorch_model.bin sha256 070894f0… — the file
  every offline run of Phase 4 / 5 actually loaded (verified by tracing the loader; the safetensors file of the
  conversion branch refs/pr/2 had been downloaded during setup but is never read offline; corrected in §10).
  Pinned in §10.
- Licences (primary sources, 2026-12-08): Stanza code Apache-2.0 (GitHub LICENSE); stanfordnlp/stanza-en
  model card "apache-2.0"; the English combined models are trained on UD EWT (CC BY-SA 4.0), GUM
  (CC BY-NC-SA 4.0), GUMReddit (CC BY 4.0, not verified verbatim), PUD (CC BY-SA 3.0), Pronouns
  (CC BY-SA 4.0), lemma dictionary with SPECIALIST Lexicon terms; google/electra-large-discriminator
  "apache-2.0". The model licence (Apache-2.0) and the training-data licences are different things; whether
  the NC term of GUM restricts redistribution of models trained on it is a legal question not resolved
  here. It applies equally to the current model A (same training data). The model cards of the Stanza English models
  and of ELECTRA-large state Apache-2.0; that is the licence of the models, the GUM term is the licence of
  their training data. Distribution of an image containing the trained models to third parties is recorded
  as an open question (§10).

## 8. Decision (CRITERIA.md)

| rule | result |
|---|---|
| 1 no new display failure of B1 vs A1 | ✓ (B1: 1 validation-failed = A1's `title-question`, 0 undetermined, 0 withheld) |
| 2 grounding unchanged | ✓ (no check relaxed; 0 rejections) |
| 3 worse ≤ better/2, no main-clause S/V/O/C loss | ✓ (3 vs 35; the 3 are inner attachments) |
| 4 S/O/C and structure checks B1 ≥ A1 | ✓ |
| 5 missing / duplicates B1 ≤ A1 ≤ A0 | ✓ (0 / 0) |
| 6 fewer role confusions | ✓ (93 → 0) |
| 7 CPU speed / memory | ✓ (Phase 4 numbers; browser skeleton +200 ms normal, +280 ms long) |
| 8 offline start, fall-back to A | ✓ (comparison containers offline; switch by configuration) |
| 9 licences and reproducibility | reproducibility ✓ (§10: pinned commit, 16 checksums, offline parity 293/293); model licences Apache-2.0; product image build not performed here (Docker data on drive C); third-party distribution of an image with the models: open |
| 10 tests / typecheck / lint / build | ✓ |

Conversion rework: adopt (A1 is better than A0 everywhere measured). Bt: technically meets rules 1–8 and
10; formal adoption (switching `STANZA_SYNTAX_MODEL` and baking the model into the image) is held until
rule 9 is closed. The product keeps `default` until then; `accurate-dep` is available by configuration.

## 9. Not done / remaining

- Human review of the AI judgements and of the held-out gold (errata h5-04, h5-36).
- Product image builds (default / default,accurate-dep) and compose run: to be done on a machine whose Docker data is on the work drive (commands in README / final report).
- Conversion: expletive + extraposed clause (h5-19); relative adverb "where" labelled 前置き inside a
  relative clause (n22); a shared trailing PP of a coordination shown under the first member (d33).

## 10. Final check before adoption (2026-12-08)

**Bt reproducibility.** `services/stanza_syntax/provision_models.py` (build step of the Dockerfile) downloads
every model from its official source — Stanza's own download (stanza-resources `resources_1.14.0.json`,
model files of `stanfordnlp/stanza-en` at tag v1.14.0) and `google/electra-large-discriminator` at the
pinned commit `c13c3df7efadc2162f42588bd28eb4e187d602a5` (config, tokenizer, vocab, pytorch_model.bin; the
cache's `refs/main` is set to that commit, so the offline `from_pretrained` resolves to it and never to a
later commit or to refs/pr/2) — and checks all 16 files against `model-checksums.sha256` (9 default + 7 Bt);
a mismatch fails the build. Run from scratch into the work drive: 16/16 ok. Services started from that
fresh provisioning with no network at all (`--network none`) reproduce the Phase 4 records on 293/293
inputs each (default and accurate-dep); service pytest 14/14 each. Packages pinned in
`requirements-accurate.txt`; no weight is in Git.

**Model identity.** The app's expected model is now a build setting, `VITE_PGT_STANZA_MODEL` (compose passes
`PGT_STANZA_MODEL` to both the web build and the service), part of every syntax-derived cache key (syntax,
Reading Guide, learning support). The evaluation harness now keeps the model identity (`display-eval.ts
--expect-model / --record-model`; a Phase 4 record gets the model that produced it): A with `default` and
Bt with `accurate-dep` give results identical to the runs above (294 + 40 each); every response of the other
model is rejected (`model-mismatch-*.json`: 294/294, 294/294, 40/40 syntax-unavailable, reason
"Stanza syntax service runs model …, the app expects …"). Unit tests (`parserModelIdentity.test.ts`): the
configured model is in every cache key, a rejected response is not cached, and an app built for the other
model parses again instead of reusing the previous model's parse.

**Docker.** Docker Desktop's data disk is on drive C (`…\AppData\Local\Docker\wsl\disk\docker_data.vhdx`), so
no product image was built (storage location not changed). Commands for an independent check on another
machine are in the final report of this phase (and README).

**Tree attachment check** (`attachment-check.ts`): for every node that modifies / complements something, the
governor of its head must be shown by an ancestor up to the nearest clause. Dev A 609 nodes / Bt 636,
held-out A 112 / Bt 105: governor not above in 35 / 33 / 5 / 4 cases, all by design (sentence-level openers
and labels at the top level, copular complements whose head is the clause predicate, SVOC complements, the
formal subject, an uncertain subject shown as "other"); none created by the coverage pass, none to review.

**Removed tests → new tests.** Removed: tests of deleted LLM-era modules (Hybrid Tree, merger, relative-link,
schemas, text coordination parsing, clause display label) and the 35 stanzaStructureTree tests. Their Tree
requirements are covered by the recorded-parse invariants of `clauseTree.test.ts` (single owner / no
duplicate, coverage, grounding, order, skeleton agreement — over the 96-sentence corpus and all development
inputs, both parsers) and by `clauseTreeRequirements.test.ts` (span contract; expletive vs locative "there";
marker once, never fused into the subject; nested subordinate clauses; coordinated-clause connectors
but / or once; shared auxiliary; no duplicate in-verb adverb; colon explanation is not a list, a real list is;
parenthetical citation left out; relative-clause antecedent), plus the rewritten render / grouping tests.

**h5-19 and S 34/34.** The held-out gold gives no subject for h5-19 ("It remains unclear whether …": only V
and C), so the S score counts 34 sentences without it; the empty subject of h5-19 shows in the kind score
(fragment instead of clause) and the clause score (the whether-clause is not its own node). It is a
conversion limitation (expletive + extraposed clause), not hidden by the S figure.

**Existing failure.** `title-question` ("How does cloud cover affect burned area detection?") is
validation-failed (subject-verb overlap) in A0, B0, A1 and B1 alike: a pre-existing failure, not a new one.

**Known limitations** are kept in `KNOWN-LIMITATIONS.md`.
