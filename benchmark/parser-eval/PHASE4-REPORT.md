# Phase 4 report — syntax parser comparison (Stanza default vs default_accurate, dependency + constituency)

Evaluation assets on `phase4/eval` (from develop `e76b414`); product worktree `phase4/parser-comparison`
(from main `df3a938`, = Phase 3 adopted) is unchanged. Nothing committed. Criteria and the provisional
gold of the new sentences were fixed before the first comparison run (`CRITERIA.md`, `FIXED.txt`).
**Provisional gold = AI annotation, not human; UAS / LAS are reported only against human UD treebanks.**

## 1. Configurations (Stanza 1.14.0, torch 2.13.0+cu130, transformers 5.26.0, product stanza image)

Read from the installed `resources.json` (Stanza 1.14.0) and `stanza/resources/default_packages.py`:
`default` = tokenize combined_nocharlm, mwt combined, lemma combined_nocharlm, pos combined_charlm,
depparse combined_charlm, constituency ptb3-revised_charlm (+ ner, sentiment); `default_accurate` =
tokenize combined_charlm, lemma combined_charlm, pos / depparse / constituency `*_electra-large`
(+ ner, sentiment, coref). Transformer: `google/electra-large-discriminator` (HuggingFace, downloaded
separately; needs the `transformers` extra). Only the processors below were loaded (no package-level
loading, no mwt / ner / sentiment / coref), `tokenize_no_ssplit=True` as in production.

| Id | tokenize | pos | lemma | depparse | constituency | model files |
|---|---|---|---|---|---|---|
| A (production) | combined_nocharlm | combined_charlm | combined_nocharlm | combined_charlm | — | 321 MiB |
| B (default_accurate) | combined_charlm | combined_electra-large | combined_charlm | combined_electra-large | — | 1681 MiB |
| C | = A | | | | ptb3-revised_charlm | 428 MiB |
| D | = B | | | | ptb3-revised_electra-large | 1804 MiB |
| Bt (supplementary) | combined_nocharlm | combined_electra-large | combined_nocharlm | combined_electra-large | — | 1632 MiB |

All charlm / electra models also load pretrain conll17 (102 MB) + forward / backward 1billion charlm
(2 x 22 MB). electra-large weights 1.34 GB (`model.safetensors`; the HF cache holds 3.0 GB because both
`pytorch_model.bin` and `model.safetensors` were fetched). `transformers` package 269 MB. CPU and GPU
both work (the image's torch is a CUDA build). Offline: `download_method=None`, `HF_HUB_OFFLINE=1`,
`TRANSFORMERS_OFFLINE=1` — every run here was offline. Licences: Stanza code Apache 2.0; Stanza
language packs ODC-By 1.0 "to the extent Stanford has rights", UD-derived model licence "unclear"
(Stanza performance page); training data of the combined package includes UD English GUM, whose
LICENSE is CC BY-NC-SA 4.0 (read here) and EWT (licence not checked here); the constituency model is
trained on Penn Treebank 3 (LDC). The licence of google/electra-large-discriminator was not checked.
Redistributing these models inside a product image therefore needs a licence review (not done).

**A = production:** A's `/analyze` output equals the running production service on all 293 distinct
inputs apart from `xpos` (the production container still runs the pre-Phase-3 image).

## 2. Data

| Set | cases | distinct analysis texts |
|---|---|---|
| existing (corpus96 96, candidates 50, phase2a 30, phase2b 32 = the 208-case syntax set) + phase3 24 | 232 | 232 |
| new held-out (57; 17 categories) + known issues (5; k5 = `p3-pp-under`) | 62 | 61 new |
| total | 294 | 293 |

Human gold: UD English GUM test (1464 sentences; academic genre 2 documents / 90 sentences) and EWT
test (2077), parsed with gold words (`/pretok`). Not stored in the repository (licence).

## 3. Raw dependency parsing

| | A | B | Bt |
|---|---|---|---|
| GUM test LAS / UAS / UPOS | 90.17 / 92.20 / 97.82 | **93.78** / 95.34 / 98.38 | 93.77 / 95.34 / 98.38 |
| GUM academic LAS / UAS | 89.86 / 92.01 | **92.83** / 94.47 | 92.83 / 94.47 |
| EWT test LAS / UAS / UPOS | 90.04 / 92.20 / 96.77 | **93.65** / 95.44 / 97.81 | 93.65 / 95.45 / 97.81 |
| tokenizer word F1 GUM all / academic | 99.73 / 99.13 | 99.72 / 98.95 | (= A) |
| new set root (provisional) | 62/62 | 62/62 | 62/62 |
| new set dependency checks (head + base relation) | 205/211 (97.2%) | 209/211 (99.1%) | 209/211 |
| sentence count of multi-sentence inputs (/ssplit) | 3/3 | 2/3 | 3/3 |

LAS improves in every GUM genre (+1.75 .. +6.10). A's failures on the new set (n05 xcomp → amod,
n53 nested ccomp, n54 "combine X with Y", k1 "prevent overfitting" as VERB/xcomp) are all fixed by B.
Shared by all: "n." (a variable at sentence end) is one token (n49); "how"-clause attached as
advcl:relcl to "how" (n53; probably a newer UD convention — gold erratum candidate). B's charlm
tokenizer adds errors that A's does not: "its" → "it s", "L(θ)" → "L( θ )", "et al ." splits a
sentence (n57); hence Bt. Existing 232 inputs, B vs A: 4 tokenizations, 5 roots, 58 inputs with any
head / relation change (108 heads, 82 relations, 34 UPOS). Adding constituency never changes the
dependency output (A = C and B = D on 293/293).

## 4. Raw constituency parsing

Leaves map 1:1 to the dependency tokens and hence to source offsets on 293/293 inputs (C and D).

| new set + known (118 gold spans, provisional) | C | D |
|---|---|---|
| constituent span recall, labelled / any label | 98.3% / 99.2% | 99.2% / 99.2% |
| dependency subtree yield of the same span (raw) | 82.4% (A) | 82.4% (B) |
| dependency-derived span with one generic trim rule per phrase type (**post hoc**) | 97.5% (A) | 96.6% (B) |

The raw yield misses NP-without-preposition, VP-without-subject, predicate NP without copula — UD
attaches function words to the content head; trimming them recovers almost everything. Remaining
constituency-only wins: inner nominal grouping (`[NML burned area] mapping`, n41 "Burned Area Mapping")
and attachment cases. On all 293 inputs (maximal projections), dependency/constituency attachment
conflicts (a phrase whose words have more than one dependency head): C vs A — NP 30, PP 17, S 8, SBAR
3; D vs B — NP 9, PP 5, S 7. Mathematics: MATH_EXPR is always a single NNP/NN leaf inside an NP (9/9).
The product's displayed object / complement is exactly one constituent in 147/157 (A + C) and 155/159
(B + D) cases; the A mismatches are A parse errors (h10, h20, bh05, bh24).

## 5. Through the unchanged Phase 3 product code (projection → CSR → skeleton → tree → vocabulary)

A through this harness reproduces the Phase 3 recorded views on 207/208 (the one difference,
`p2a-eq-appositive-2`, is the recorded analysis text of an older projection, not the parser).

| changed vs A (existing 232 / new + known 62) | B | Bt |
|---|---|---|
| any facet | 52 / 15 | 51 / 14 |
| input kind / state | 4 / 0 ; 2 / 0 | same |
| Basic Skeleton / five pattern / S / V / O / C | 27 / 6 / 9 / 6 / 15 / 2 (existing) | same |
| Structure Tree / modifiers / highlight spans | 36 / 28 / 34 (existing) | same |
| vocabulary part of speech | 30 / 7 | 29 / 6 |
| AI judgement, existing: better / worse / neutral | 22 / 14 / 16 | 22 / 13 / 16 |
| AI judgement, new + known: better / worse / neutral | 9 / 2 / 4 | 9 / 1 / 4 |
| S / O / C vs provisional gold (new + known) | A 69/73, B 70/73 | 70/73 |
| new hard failure | `d34-long-80` → validation-failed | same |

Better (examples): h10 "ingests observations, updates forecasts" (A: object "observations, updates
forecasts"); bh05 SVOO; h19 / h20 / bh23 / bh24 long coordinations and participle constructions;
title-gerund (A: noun phrase "Mapping wildfire severity"); d23 (A: undetermined); k1 (object
"overfitting" + "during model training" now in the Tree); p2a-eq-object / complement-mid (PP to the
verb); POS fixes (interacting, current, estimates, flags, variable). Worse: d34 (rejected), d28 /
bh22 (semicolon clauses vanish from the Tree), caption-clause ("Figure 5. The model was trained ..."
becomes a noun phrase), caption-np-derived ("Fig. 3" as head), h24 / n07 (PP to the noun),
p2a-eq-colon-final (formula vanishes), p2a-eq-unicode (ρ_NIR left out of the subject),
p3-math-inline ("T" as determiner), p3-compound-long ("split" as verb), p2b-np-relationship, bh20.

## 6. Model vs conversion

- **Model (A) fixed by B / Bt:** coordination of finite predicates in long sentences, VERB/NOUN tagging
  of -ing / plural verbs, PP attachment to verbs, SVOO, gerund titles, k1, k4 (`burned → area`).
- **Model, remaining in every condition:** sentence-final variable tokenisation (n49), attachment
  ambiguities, captions with a "Figure N." label under no-ssplit.
- **Model, introduced by B / Bt:** caption root choice, some PP-to-noun attachments, "split" / "T" POS.
- **Conversion (product), independent of the parser:** k3 — the subordinate predicate "increases" is
  shown with the vocabulary role 「動詞・文を修飾（副詞的）」 (raw advcl is correct everywhere); k1 —
  with A's xcomp parse the Tree drops the xcomp and its PP inside the to-infinitive; k4 — vocabulary
  units split "burned / area mapping"; k5 — the raw parse and the CSR separate 前置詞 / 中心の名詞句
  correctly in every condition (not reproduced at this layer); k2 — every dependency parse gives acl
  (noun modifier) while constituency gives a sentence-level participial S: two valid readings.
- **Conversion exposed by B's (often better) parses:** d34 — B attaches the third conjunct to the second
  (nested conj) and the core-set validation rejects "predicateCores.3.verb is not in source order";
  d28 / bh22 — clausal `appos` members are not rendered; p2a-eq-colon-final — `parataxis` formula not
  rendered; p2a-eq-unicode — the subject span excludes an `appos`. About 5 of B's 13-14 regressions
  are of this kind.

## 7. Time and resources (client HTTP latency, all distinct inputs x2 after warm-up; RTX 5070 12 GB, Core Ultra 7 265K, 20 threads)

| | cold start → ready | init | RSS after load / peak | CPU mean / max | normal median / p95 | long (≥50 tok) median / p95 | 50 back-to-back | VRAM (torch reserved) |
|---|---|---|---|---|---|---|---|---|
| A cpu | 11.8 s | 4.3 s | 1.11 / 1.37 GB | 308 / 390% | 140 / 194 ms | 510 / 899 ms | 8.1 s | — |
| C cpu | 12.2 s | 4.7 s | 1.25 / 1.56 GB | 349 / 440% | 272 / 391 ms | 1261 / 1779 ms | 15.9 s | — |
| Bt cpu | 26.9 s | 19.3 s | 2.46 / 2.72 GB | 430 / 543% | 302 / 370 ms | 792 / 1261 ms | 16.7 s | — |
| B cpu | 31.2 s | 23.5 s | 2.88 / 3.16 GB | 444 / 564% | 316 / 406 ms | 920 / 1226 ms | 17.5 s | — |
| D cpu | 32.2 s | 24.7 s | 3.00 / 3.32 GB | 456 / 544% | 530 / 687 ms | 1812 / 2321 ms | 30.1 s | — |
| A cuda | 13.0 s | 4.8 s | 1.06 GB | 75% | 58 / 76 ms | 152 / 261 ms | 3.1 s | 0.65 GB |
| B cuda | 31.4 s | 23.3 s | 2.60 GB | 72% | 80 / 105 ms | 219 / 281 ms | 4.2 s | 2.0 GB |
| D cuda | 31.3 s | 23.5 s | 2.55 GB | 80% | 124 / 170 ms | 414 / 561 ms | 7.6 s | 2.3 GB |

Basic Skeleton start = parser latency + product code: Bt on CPU adds ~160 ms (median) / ~180 ms (p95)
for a normal sentence and ~280 / ~360 ms for a long one (derived from the parser latency; not measured
in the browser). Co-existence (`coexist/`): Qwen alone 107 tok/s, OCR 189 ms (warm). CPU parser under
continuous load: Qwen 104-105 tok/s, OCR unaffected. GPU parser loaded: no Ollama CPU offload, no OOM,
OCR OK, in both load orders; VRAM peak 11.1-11.4 GB of 12.2 GB (~0.8 GB headroom); simultaneous GPU
parsing slows Qwen to 80 (B) / 75-88 (D) tok/s. No service failure or restart occurred.

## 8. Decision (rules of CRITERIA.md)

| Rule | B | Bt | C / D constituency |
|---|---|---|---|
| 1 LAS GUM-academic ≥ +1.0 and new-set checks not lower | ✓ +2.97, 99.1% | ✓ +2.97, 99.1% | — |
| 2 better > worse and no new hard failure | 22 > 14, **✗ d34** | 22 > 13, **✗ d34** | — |
| 3 CPU p95 ≤ 1.0 s / long ≤ 3.0 s / RAM ≤ 4 GB | ✓ | ✓ (0.37 / 1.26 s / 2.7 GB) | C ✓, D ✓ |
| 4 GPU fits without offload / failure | fits, 0.8 GB headroom, Qwen −25% when concurrent | same | — |
| constituency ≥ +5 pt span recall over dependency-derived spans | | | ✗ +0.8 (C), +2.6 (D) |

Not adopted as is: rule 2 fails on a new hard failure, caused by the product's validation of nested
coordination. **Adoption candidate for Phase 5: Bt** (default tokenizer + lemma, electra-large pos +
depparse, CPU) — the accuracy of default_accurate without its tokenizer regressions, lower RAM / init
than B; to be adopted once the conversion issues of §6 are fixed and the 294 inputs re-evaluated.
GPU is not recommended as the default (headroom and Qwen slowdown). Constituency parsing is not
introduced: no clear span gain, +130 ms (C) / +210 ms (D) per sentence; useful only as an optional
cross-check (attachment conflicts, inner nominal groupings) — revisit after Phase 5.

## 9. Phase 5 (proposed)

1. Collect conj chains transitively and sort predicate cores by source position before validation (d34).
2. Render clausal `appos` / `parataxis` dependents (semicolon lists, "as follows: formula").
3. Include `appos` in subject / object spans (ρ_NIR) — a display rule, not a parser rule.
4. Vocabulary role of a subordinate predicate (advcl / ccomp head) = 従属節の述語 (k3); keep xcomp
   under non-finite clauses in the Tree (k1); keep multiword technical terms as one vocabulary unit
   when the parse groups them (k4).
5. Caption / label prefixes ("Figure 5.", "Fig. 3") before parsing; sentence-final variables ("n.").
6. Service: explicit processor dict for Bt, `transformers` in the image, electra-large weights baked
   in for offline use (+~1.6 GB image, +1.3 GB RAM, ~20 s longer start; health check start_period),
   licence review of the model files; keep A as a fallback configuration.
7. Re-run this evaluation (raw + CSR + resources) on Bt after 1-5; judge regressions with a human.

## 10. Errata of the provisional gold (found after the runs; not applied)

- n07: the span gold lists only "from three monitoring stations"; the dependency gold already accepts
  "in 2019" on "stations", so the PP "from three monitoring stations in 2019" should be an alternative.
- n53: "how ... influences" — current UD English may annotate the wh-clause as `advcl:relcl` of "how"
  (both models agree); the gold `ccomp` may follow an older convention.
- The dependency-derived trimmed span metric (§4) was defined after the first raw result (post hoc).

## 11. Reproduction

See `README.md` (same directory). Records: `../baselines/phase4-2026-12-08/` — `inputs.json`, `raw/`,
`score-raw.json`, `ud/`, `csr.json`, `csr-diff-{B,Bt}.json`, `const-analysis.json`, `measure/`,
`coexist/`.
