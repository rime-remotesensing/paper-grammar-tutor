# Phase 3 report — learning support on the parse, fewer LLM calls, cancellation

Product branch `phase3/llm-responsibility` (from main `83294a1`, the adopted Phase 2C code);
evaluation assets on `phase3/eval` (from develop `6e22ef9`). Nothing committed. Baseline = Phase 2C
final (`pgt-wt-phase2c`, src identical to main). Model qwen2.5:7b-instruct (Ollama 0.32.9, context
4096), Stanza 1.14.0 default package — both unchanged.

Stage snapshots: after each stage the Phase 3 `src` was copied to a scratch directory outside the
repository (`p3a`, `p3b`, `p3c`, `p3c2`, `p3c3`, `p3c4`, `p3final`); every stage run below was made
from its snapshot (`srcId` in the records). Quality set: 48 cases (`cases-phase3.ts`, 24 new
constructed sentences + 24 existing); one cold run per case and stage. **All part-of-speech /
prepositional-phrase annotations and the Reading Guide review are provisional AI judgements, not
human gold.**

## 1. LLM calls in Phase 2C (inventory)

Counts over the 208 recorded cases (`learning/inventory-phase2b-final-208.json`; Phase 2C kept the
Phase 2B chain unchanged) and tokens / times on the 48-case set (`learning/inventory-phase2c.json`).

| Call (label) | Caller | Output | Used for display? | 208-case calls | tokens in / out (median) | Phase 3 |
|---|---|---|---|---|---|---|
| grammar-analysis | grammarTrack → GrammarAnalyzer | sentenceCoreSet, modifiers, clauses, phrases, confidence, uncertainties, needsMoreContext, vocabulary, referenceTranslation | vocabulary + translation only; the rest debug-only | 208 | 2201 / 557 | replaced by learning-support (vocabulary + translation) |
| focused-subject-verb-repair (+repair) | autoRecovery, gate on Qwen core | S/V | no (debug) | 5 (+1) | — | removed |
| focused-copular / passive-core-repair (+repair) | complement chain, gates on Qwen core | S/V/C | no | 1 (+1) / 1 | — | removed |
| focused-complement-verifier | comma-ing gate | OBJECT_COMPLEMENT / SUPPLEMENTARY_ING | no (2B: turned the pattern 未確定) | 0 | — | removed |
| forced-core | (removed in Phase 1; module kept) | — | — | 0 | — | module removed |
| predicate-structure (+repair) | panel, after Reading Guide | predicates / dependents | no (Stanza Tree) | 166 (+11) | 1057 / 99 | removed |
| focused-where-clause-repair (+repair) | after predicate-structure | relocation | no | 1 (+1) | — | removed |
| focused-relative-link | prefilter (that/which/who) | antecedent links | no | 14 | — | removed |
| reading-guide (+repair) | panel, after the parse | readingSteps (per Tree target) + expressions | yes (表現・語法, 読み方) | 208 | 2447 / 133 | kept, now with parse facts |

Repairs: one schema repair per call (`MAX_REPAIR_ATTEMPTS = 1`). Caches: grammar track (version +
prompt + model + temperature + analysis text), Reading Guide (text + model + core + targets), the
structure services (each its own map); the where-clause repair was uncached (warm p95 1.3 s).

## 2. What changed (stages)

- **3A** — the GrammarAnalysis chain and the legacy structure calls are gone from the product
  (49 modules, 28 test files). One learning-support call returns vocabulary + translation
  (`learningSupportPrompt.ts`, same vocabulary / Japanese / technical-term rules). Debug view keeps
  schemaValid / regenerated / elapsed / parseError. A schema-invalid result is not cached.
- **3B** — vocabulary part of speech from the parse (`vocabularyGrammar.ts`): word class, verb form
  (定形 / 原形 / to不定詞 / 現在分詞 / 過去分詞 / 動名詞 / undecided -ing) and what it does (名詞を前から /
  後ろから修飾, 受動態, 分詞構文, 主語 ...), role in the sentence, multiword kind from the internal
  dependency structure (複合名詞, 名詞句, 前置詞句, 群前置詞, 分詞句, 動名詞句, 動詞＋前置詞, 句動詞), token
  ids, and explicit uncertainty (span not on token boundaries, not one unit, -ing after a
  subordinator, unknown tag). The LLM no longer gives a part of speech, only `kind`
  (専門用語 / 熟語 / general). XPOS: the existing model produces it (verified in the container); the
  service code forwards it (`serviceVersion phase3b-xpos-1`) but the container was not rebuilt, so
  the app uses it only when present.
- **3C** — Reading Guide targets carry parse facts (unit, role, head + UPOS, verb form, attachment,
  coordination, uncertainty; Japanese terms) plus a word/UPOS line; a 前置詞 + 中心の名詞句 pair is ONE
  target covering the whole prepositional phrase and found from either Tree node; expressions made
  of function words only are dropped by UPOS. Mathematics: every LLM call now receives
  `llmInputProjection.ts` text (source math as printed; display equations as `[EQUATION_n]`, never
  "MATH_EXPR" or the "the formula" surrogate); free text restores `[式 (n)]`; a translation that drops a
  placeholder is repaired once. Cache keys include prompt version, exact LLM text, candidates,
  parse facts and the word line.
- **3C revisions found by the evaluation** — (a) without the structure analysis Qwen swapped
  "word"/"contextualMeaning" or listed sentences word by word: multiword compounds kept whole fell
  from 15/25 (2C) to 4–6/25. Fixed by candidate units from the parse (`vocabularyCandidates.ts`: noun
  chunks, verbs + particle, content words); the learning call waits for the parse (≤ 1.5 s; never
  blocked by a failed / slow parse) → 16–17/25. (b) English facts made the model write 短語 / English
  labels → facts in Japanese, no 短語. (c) Long sentences exceed the 4096 context (already in 2C) →
  compact prompt + budget. (d) Notes lost to repeated notes for one target → identical repeats = one
  note; an unfinished repeat yields to a finished one; different finished notes still dropped.
  (e) English-only notes dropped (like Chinese ones).
- **3D** — option B implemented evaluation-only (`adapters/phase3-combined.ts`). Not adopted (§5).
- **3E** — AbortSignal through the provider; `llm/abortableCache.ts` (reference-counted shared calls,
  0.5 s grace); App aborts the previous request on every invalidation (new analysis, clear, new
  selection, other PDF, OCR candidate); the panel aborts its Reading Guide run on a new syntax
  result, retry and unmount.

Flow after Phase 3: projections → syntax track (Stanza → CSR) → Skeleton / Tree (~0.2 s) → learning
call (vocabulary + translation, with parse candidates) and Reading Guide call (Tree targets + parse
facts), each shown when ready; vocabulary part of speech computed from the parse.

## 3. Stage results (48-case quality set; `learning/score-all.json`)

| | 2C | 3A | 3B | 3C | 3C+cand. | 3D-B | final |
|---|---|---|---|---|---|---|---|
| LLM calls (48 cases) | 135 | 96 | 96 | 96 | 96 | 48 | 98 |
| prompt / output tokens | 264295 / 37669 | 159059 / 17380 | 161459 / 16073 | 194813 / 16240 | 208550 / 13536 | 102305 / 18156 | 210965 / 15208 |
| LLM wall s (sum) | 793 | 288 | 272 | 273 | 231 | 213 | 276 |
| repair calls | 5 | 0 | 0 | 0 | 0 | 0 | 2 |
| vocab+translation p50 / p95 ms | 7140 / 9689 | 2373 / 3502 | 2074 / 3439 | 1982 / 4013 | 1913 / 3871 | 4623 / 7623 | 1945 / 5191 |
| Reading Guide p50 / p95 ms | 8275 / 11093 | 3677 / 5710 | 3634 / 5190 | 3493 / 5658 | 3003 / 4486 | 4623 / 7623 | 3282 / 4805 |
| all done p50 / p95 ms | 9433 / 13216 | 3677 / 5710 | 3634 / 5190 | 3642 / 5658 | 3273 / 4601 | 4623 / 7623 | 3598 / 5191 |
| translation present % | 100 | 100 | 100 | 100 | 100 | 22.9 | 100 |
| Reading Guide ready % | 100 | 100 | 100 | 100 | 100 | 100 | 100 |
| internal-notation leak cases | 2 | 1 | 0 | 0 | 0 | 0 | 0 |
| math kept in translation | 0/15 | 0/15 | 0/15 | 15/15 | 14/15 | 0/14 | 15/15 |
| Chinese-word cases | 4 | 2 | 2 | 3 | 5 | 6 | 3 |
| non-Japanese field cases | 0 | 2 | 1 | 1 | 1 | 11 | 1 |
| vocab items / multiword | 154 / 56 | 228 / 13 | 207 / 15 | 193 / 23 | 194 / 62 | 270 / 7 | 190 / 61 |
| POS judged / specific / compatible / contradiction / abstained | 67 / 39 / 26 / 2 / 0 | 61 / 41 / 17 / 3 / 0 | 56 / 50 / 3 / 2 / 1 | 52 / 46 / 3 / 2 / 1 | 75 / 71 / 1 / 1 / 2 | 65 / 58 / 3 / 2 / 2 | 73 / 69 / 1 / 1 / 2 |
| PP whole-phrase target / explained | 0/4 / 0 | 0/4 / 0 | 0/4 / 0 | 4/4 / 4 | 4/4 / 4 | 4/4 / 4 | 4/4 / 4 |
| reading notes / expressions | 109 / 20 | 108 / 26 | 107 / 18 | 82 / 26 | 83 / 22 | 94 / 18 | 91 / 36 |

Multiword compound nouns kept as one item (25 annotated): 2C 15, 3A 5, 3B 4, 3C 6, 3C+cand. 17,
final 16. Reading Guide note coverage (notes / 141 targets; cases with targets but no note):
2C 77.3 % / 0, 3C 58.2 % / 1, final 64.5 % / 5 (a re-run of those 5 gave notes for 4; the 5th was an
English-only answer, now dropped). "final" = `p3final3.jsonl`.

Phase 2C leaks: "MATH_EXPR" in two translations; "λ = 0.01" translated as 「数学式」. Final POS
contradiction: "high-resolution" shown as 名詞句 (annotation: adjective; Stanza parses it as
ADJ + NOUN compound) — a disputable annotation. Abstentions: "Using" (participle or gerund) and one
span not on token boundaries.

Reading Guide review (provisional AI, 16 sentences: PP, participle / gerund, verb + preposition,
mathematics; `learning/score-all.json` perCase): clear grammatical errors 2C 3 (「offering … という補語」,
features attached to improves, to → 「に至る」), final 2 minor (a PP component called a modifier of a
noun). Whole-phrase PP explanations 0/4 → 4/4 (e.g. 「過去の研究と対比して」「〜に対する」). Worse: label-only
notes (「…は主語として読みます」), occasional Chinese words (整体, 被動態, 和), lower note coverage.

## 4. Syntax regression

Deterministic rebuild of the 208 recorded cases with the final code
(`rebuild/phase3-code.json`, `REBUILD-phase2c-vs-phase3.md`, same records as the Phase 2C rebuild):
CSR, core set, Basic Skeleton view (kind, five-pattern), Structure Tree, status, rejected
elements, skeleton/tree mismatches — **0 differences** in all 208. Rendered skeleton text in headless
Chrome identical 12/12. Source highlight code unchanged.

## 5. Call design (3D)

| | A (two calls, adopted) | B (one call) |
|---|---|---|
| first learning result p50 | 1945 ms (vocabulary + translation) | 4623 ms (everything at once) |
| all done p50 | 3598 ms | 4623 ms |
| translation present | 100 % | 22.9 % |
| math kept | 15/15 | 0/14 |
| multiword vocabulary | 61 | 7 |
| prompt truncated by Ollama | 0/96 calls | 46/48 calls (`truncating input prompt … new=2050`) |
| partial failure | each area fails alone | one bad JSON part loses that part only (validated per part), but a truncated prompt degrades all |
| cache | vocabulary reused when only the Tree targets change | one key for everything |

B's prompt (~4200 tokens) exceeds the 4096 context; Ollama keeps the last 2050 tokens and the rules
are lost. Not adopted. **C (streaming)** not implemented: from the Ollama timings of the final run
(prompt eval ~50 ms thanks to prefix caching, ~9.5 ms / output token) the first vocabulary item could
appear ~0.4 s after the call starts instead of ~1.7 s; total time unchanged; needs incremental JSON.

## 6. Timings (alternating, 30 cases; `timing/summary.json`)

Cold (ms from the analysis start, data ready; Phase 2C → Phase 3, median paired difference):
syntax display 217 → 203 (−19); vocabulary + translation 6072 → 1699 (−4324); Reading Guide
7479 → 3078 (−4196); all done 8467 → 3079 (−4526); p95 all done 11406 → 4664. LLM calls 3 → 2,
prompt tokens 5618 → 4298, output 763 → 248, LLM wall 14557 → 4357 ms per case. Warm: every area
~1 ms; 2C all-done p95 1280 ms (uncached where-clause repair), Phase 3 1 ms.
Rendered (headless Chrome, 12 cases, painted, cold): skeleton / Tree 195 → 194; vocabulary and
translation 6008 → 1511; Reading Guide 6941 → 3102 (`browser/timeline-summary.json`).
Resources while running (`timing/resources.csv`): Ollama container ~11.7 GB RAM, CPU ~100–110 %;
GPU memory ~10.2 GB (model resident) in both; GPU utilisation p50 83 % → 66 %; Stanza ~2.7 GB.

## 7. Cancellation (3E)

- **Ollama probe** (`cancel/ollama-probe.jsonl`, 3 repetitions): a short request B sent after a long
  request A waits 5.2 s; when A is aborted at 0.8 s, B takes 131–141 ms (= B alone, 115–137 ms), GPU
  utilisation drops (55→9 %, 49→20 %, 34→20 %), and the Ollama log shows "aborting completion request
  due to client closing the connection" / "cancel task". A queued request aborted before it starts
  never runs (B waits only for A). So: the browser stops waiting, the HTTP request is closed, and
  Ollama stops the inference — all three verified.
- **Consecutive analyses** (`cancel/consecutive.jsonl`, 6 pairs, B started 1 s after A): B's
  vocabulary + translation p50 14300 ms (2C) / 4740 (Phase 3, discard only) / 1923 (Phase 3, cancel);
  all done 18749 / 6852 / 3717; A's calls aborted 0/18, 0/12, 12/12.
- **Browser**: new analysis and クリア → A's learning and Reading Guide requests are `canceled` in the
  Network log (Phase 3); Phase 2C: finished / still pending.
- Same sentence again, StrictMode remount, Floating toggle: the shared call is taken over within the
  0.5 s grace (unit-tested; Floating Analysis itself needs the manual check D12).

## 8. Failure and race tests

Headless Chrome, faults injected by the DevTools Fetch domain (`browser/faults-phase3.jsonl`):
19/19 pass — Qwen delay / timeout / HTTP 500, Stanza failure, Reading Guide only failing,
translation only missing, stale late completion, rapid consecutive analyses, cancellation on a new
analysis and on クリア, same sentence twice (note kept), clear during the LLM, mode switch during
the LLM, retry after a timeout keeps the syntax result and does not call Stanza, Tree pin and note
kept during progressive updates, PDF progressive display, new PDF selection and other PDF during the
LLM, Floating availability (headless: no Document Picture-in-Picture). Unit tests cover the
reducer / controller ordering (parse first, ≤ 1.5 s wait), stale / cleared / retried attempts,
cancellation (shared, all-cancelled, take-over within grace, HTTP abort, cancelled not cached).

## 9. Checks

vitest 1544 passed / 1 skipped (136 files); `tsc -b` 0 errors; oxlint 0; `npm run build` OK.

## 10. Open issues

Reading Guide note coverage below 2C (64.5 % vs 77.3 %) and remaining language slips (label-only
notes, Chinese words); long sentences fit the context only by sending fewer targets; XPOS needs the
stanza-syntax image rebuilt; Floating Analysis manual check; no human gold for any learning-support
metric. Phase 4 handoff: `PHASE2-HANDOFF.md`.

## 11. Final improvement and pre-adoption check (`../baselines/phase3-2026-12-07/final-check/`)

**Why notes were missing** (`rg-coverage.ts`: per target, Reading Guide only; 48 quality cases +
5 long sentences of 50–80 words; one run each):

| | targets | shown | missing: not generated | model wrote "" | dropped by validation | prompt budget | Ollama truncation |
|---|---|---|---|---|---|---|---|
| 2C, 48 cases | 141 | 104 (73.8 %) | 31–33 | – | 4–6 (Chinese) | 0 | 0 |
| 3 before, 48 | 141 | 91–92 (64.5–65.2 %) | 36 | – | 13–14 (8 no Japanese, 4 conflicting repeats, 2 Chinese) | 0 | 0 |
| 3 final, 48 | 141 | 92 (65.2 %) | 21 | 18 | 10 (8 Chinese, 2 invented equation) | 0 | 0 |
| 2C, long 5 | 97 | 29 | 14 | – | 0 | 0 | 54 |
| 3 before, long 5 | 97 | 23 | 18 | – | 0 | 56 | 0 |
| 3 final, long 5 | 97 | 27 | 4 | 6 | 0 | 60 | 0 |

No output-length stop (done_reason "length") and no invalid JSON occurred. Denominator: Phase 3 has
the same 141 targets (the 4 PP inputs replace the head target by the whole-phrase target);
coverage on the targets common to all runs is within 1–3 points of the totals.

Heuristic usefulness of shown notes (not label-only, no Chinese word, not repeated, not too short),
48 cases: useful coverage 2C 56.7–61.0 % (two runs), Phase 3 before 53.2–54.6 %, **final 58.9 %**;
useful share of shown notes 2C 76.9–82.7 %, final 90.2 %; cases with no note 2C 1, before 5–7,
final 1. Long sentences: useful coverage 2C 16.5 %, final 25.8 %. AI review of 16 sentences (PP,
participle / gerund, verb + preposition, math): clear errors 2C 3, final 5 in 4 sentences (wrong
grammar terms — a preposition called 接続詞 / 形容詞句 — and a PP component said to modify a noun);
final notes explain the relation / meaning more often, 2C notes are mostly 「まず…を読む」.

**Changes** (no sentence- or word-specific rule): readingSteps keyed by targetId in a
request-specific schema (no repeats / invented ids; keys optional — required keys raised coverage
to 78 % but filled targets with label-only and wrong notes, not adopted); notes in Japanese only;
the equation rule only for sentences with an equation (stated always, the model invented
"[式 (0)]" in 11 notes) plus a grounding check dropping any note that cites a placeholder the
sentence does not have; only the facts' grammar terms; `contextTokens` / `readingGuideCharBudget`
for request-level context (not enabled; default 4096).

**Context length** (Phase 3 Reading Guide, before the final change): 4096 / 8192 / 16384 — model
in VRAM 4528 / 4896 / 5360 MiB, whole GPU 10.4 / 10.8 / 10.9 of 12.2 GB, no CPU offload (size =
size_vram), Ollama container RAM ~5–6 GB, reload on a context change 7–14 s. Larger contexts remove
budget cuts / truncation but the model then skips most targets of a long sentence: long-5 useful
coverage 23.7 / 20.6 / 23.7 %, median Reading Guide time 3.7 / 6.8 / 6.4 s; 48-case results equal.
**Kept 4096** (no benefit, more VRAM, reloads).

**XPOS**: service tests 12/12 pass in a throw-away container of the existing image with the modified
service mounted; a second throw-away container on 127.0.0.1:8011 returned XPOS; parses of all 232
cases identical to the running service apart from `xpos`; vocabulary part of speech of the 190
final items identical with and without XPOS (gold match 69/73 both). Rebuild (not executed):
`docker compose build stanza-syntax && docker compose up -d stanza-syntax` (recreates that one
container; `/health` then reports `serviceVersion` "phase3b-xpos-1").

**Final 48-case run** (`learning/p3final4.jsonl`): Reading Guide coverage 66.0 % (2C 77.3 % in its
run), no-note cases 1 (2C 0), translation 100 %, math kept 15/15, leaks 0, non-Japanese fields 0,
POS 69/73 specific, 1 contradiction, PP whole-phrase 4/4, all done p50 3398 ms (2C 9433).
Syntax parity: 208/208 rebuilt with the final code, 0 field differences. Checks: vitest 1547 passed
/ 1 skipped, tsc -b 0, oxlint 0, build OK, service pytest 12 passed.
