# Phase 2A vs Phase 1 (latest main) — comparison

Gold: provisional AI annotation (not human-verified). 96-sentence parity is change detection, not accuracy.

## overall

| metric | Phase 1 | Phase 2A |
|---|---|---|
| cases | 146 | 146 |
| display states | {"skeleton":122,"no-main-predicate":15,"validation-failed":1,"core-failure":8} | {"skeleton":125,"no-main-predicate":13,"validation-failed":1,"core-failure":7} |
| fabricated displayed elements (by problem) | 2 {"placeholder-leak":2,"word-absent-from-source:formula":2} | 1 {"word-absent-from-source:formula":1,"not-source-rendering":1} |
| wrong-role elements (gold) | 17 | 17 |
| elements rejected by invariants | 1 | 1 |
| correct display (gold) | 123/146 (84.3%) | 127/146 (87.0%) |
| undetermined | 24/146 (16.4%) | 21/146 (14.4%) |
| false rejection | 0/126 (0.0%) | 0/126 (0.0%) |
| non-clausal shown as complete | 3/20 (15.0%) | 3/20 (15.0%) |
| complete-sentence skeleton all slots | 110/126 (87.3%) | 114/126 (90.5%) |
|   slot subject | 114/119 (95.8%) | 118/122 (96.7%) |
|   slot verb | 117/119 (98.3%) | 120/122 (98.4%) |
|   slot object | 114/119 (95.8%) | 117/122 (95.9%) |
|   slot complement | 118/119 (99.2%) | 121/122 (99.2%) |
|   slot pattern | 116/119 (97.5%) | 119/122 (97.5%) |
| equation representation (Phase 2A selection) | {} | {} |
| cases with unintended source loss | 2 | 0 |
| lost source by kind | {"citation":10,"unintended":2,"equation-only":2} | {"citation":10} |
| highlight mismatches / checked | 2 / 988 | 0 / 1009 |
| surface leaks (vocabulary/expressions) | 1 {"vocabulary":1} | 0 {} |
| displayed vocabulary words absent from the source | 2 | 0 |
| LLM free-text mentions of internal spellings | {"readingGuide.steps":1} | {} |
| vocabulary shown | 138/146 (94.5%) | 139/146 (95.2%) |
| expressions succeeded | 138/146 (94.5%) | 139/146 (95.2%) |
| translation present | 144/146 (98.6%) | 144/146 (98.6%) |
| tree shown | 122/146 (83.6%) | 125/146 (85.6%) |
| LLM calls (per case) | 429 (2.94) | 437 (2.99) |
| total ms p50 / p95 | 9206 / 14305 | 9085 / 14621 |
| Stanza HTTP ms p50 / p95 | 202 / 279 | 199 / 272 |

## corpus96

| metric | Phase 1 | Phase 2A |
|---|---|---|
| cases | 96 | 96 |
| display states | {"skeleton":94,"no-main-predicate":2} | {"skeleton":96} |
| fabricated displayed elements (by problem) | 2 {"placeholder-leak":2,"word-absent-from-source:formula":2} | 0 {} |
| wrong-role elements (gold) | 9 | 9 |
| elements rejected by invariants | 0 | 0 |
| correct display (gold) | 87/96 (90.6%) | 90/96 (93.8%) |
| undetermined | 2/96 (2.1%) | 0/96 (0.0%) |
| false rejection | 0/96 (0.0%) | 0/96 (0.0%) |
| non-clausal shown as complete | n/a | n/a |
| complete-sentence skeleton all slots | 87/96 (90.6%) | 90/96 (93.8%) |
|   slot subject | 91/94 (96.8%) | 94/96 (97.9%) |
|   slot verb | 92/94 (97.9%) | 94/96 (97.9%) |
|   slot object | 89/94 (94.7%) | 91/96 (94.8%) |
|   slot complement | 93/94 (98.9%) | 95/96 (99.0%) |
|   slot pattern | 92/94 (97.9%) | 94/96 (97.9%) |
| equation representation (Phase 2A selection) | {} | {} |
| cases with unintended source loss | 2 | 0 |
| lost source by kind | {"citation":7,"unintended":2,"equation-only":1} | {"citation":7} |
| highlight mismatches / checked | 2 / 813 | 0 / 828 |
| surface leaks (vocabulary/expressions) | 1 {"vocabulary":1} | 0 {} |
| displayed vocabulary words absent from the source | 2 | 0 |
| LLM free-text mentions of internal spellings | {"readingGuide.steps":1} | {} |
| vocabulary shown | 96/96 (100.0%) | 96/96 (100.0%) |
| expressions succeeded | 96/96 (100.0%) | 96/96 (100.0%) |
| translation present | 94/96 (97.9%) | 94/96 (97.9%) |
| tree shown | 94/96 (97.9%) | 96/96 (100.0%) |
| LLM calls (per case) | 303 (3.16) | 309 (3.22) |
| total ms p50 / p95 | 9909 / 16848 | 9655 / 17984 |
| Stanza HTTP ms p50 / p95 | 202 / 444 | 201 / 471 |

## candidates

| metric | Phase 1 | Phase 2A |
|---|---|---|
| cases | 50 | 50 |
| display states | {"no-main-predicate":13,"validation-failed":1,"skeleton":28,"core-failure":8} | {"no-main-predicate":13,"validation-failed":1,"skeleton":29,"core-failure":7} |
| fabricated displayed elements (by problem) | 0 {} | 1 {"word-absent-from-source:formula":1,"not-source-rendering":1} |
| wrong-role elements (gold) | 8 | 8 |
| elements rejected by invariants | 1 | 1 |
| correct display (gold) | 36/50 (72.0%) | 37/50 (74.0%) |
| undetermined | 22/50 (44.0%) | 21/50 (42.0%) |
| false rejection | 0/30 (0.0%) | 0/30 (0.0%) |
| non-clausal shown as complete | 3/20 (15.0%) | 3/20 (15.0%) |
| complete-sentence skeleton all slots | 23/30 (76.7%) | 24/30 (80.0%) |
|   slot subject | 23/25 (92.0%) | 24/26 (92.3%) |
|   slot verb | 25/25 (100.0%) | 26/26 (100.0%) |
|   slot object | 25/25 (100.0%) | 26/26 (100.0%) |
|   slot complement | 25/25 (100.0%) | 26/26 (100.0%) |
|   slot pattern | 24/25 (96.0%) | 25/26 (96.2%) |
| equation representation (Phase 2A selection) | {} | {} |
| cases with unintended source loss | 0 | 0 |
| lost source by kind | {"equation-only":1,"citation":3} | {"citation":3} |
| highlight mismatches / checked | 0 / 175 | 0 / 181 |
| surface leaks (vocabulary/expressions) | 0 {} | 0 {} |
| displayed vocabulary words absent from the source | 0 | 0 |
| LLM free-text mentions of internal spellings | {} | {} |
| vocabulary shown | 42/50 (84.0%) | 43/50 (86.0%) |
| expressions succeeded | 42/50 (84.0%) | 43/50 (86.0%) |
| translation present | 50/50 (100.0%) | 50/50 (100.0%) |
| tree shown | 28/50 (56.0%) | 29/50 (58.0%) |
| LLM calls (per case) | 126 (2.52) | 128 (2.56) |
| total ms p50 / p95 | 8620 / 11563 | 8115 / 11564 |
| Stanza HTTP ms p50 / p95 | 197 / 249 | 194 / 260 |

## phase2aSet

| metric | Phase 1 | Phase 2A |
|---|---|---|
| cases | 30 | 30 |
| display states | {"core-failure":3,"syntax-unavailable":1,"skeleton":24,"no-main-predicate":2} | {"skeleton":30} |
| fabricated displayed elements (by problem) | 13 {"placeholder-leak":9,"word-absent-from-source:formula":8,"subword-or-misaligned":4,"word-absent-from-source:denote":2,"word-absent-from-source:networ":2} | 3 {"word-absent-from-source:formula":3,"not-source-rendering":3} |
| wrong-role elements (gold) | 6 | 10 |
| elements rejected by invariants | 0 | 0 |
| correct display (gold) | 12/30 (40.0%) | 23/30 (76.7%) |
| undetermined | 6/30 (20.0%) | 0/30 (0.0%) |
| false rejection | 0/30 (0.0%) | 0/30 (0.0%) |
| non-clausal shown as complete | n/a | n/a |
| complete-sentence skeleton all slots | 12/30 (40.0%) | 23/30 (76.7%) |
|   slot subject | 18/24 (75.0%) | 26/30 (86.7%) |
|   slot verb | 23/24 (95.8%) | 29/30 (96.7%) |
|   slot object | 18/24 (75.0%) | 26/30 (86.7%) |
|   slot complement | 22/24 (91.7%) | 29/30 (96.7%) |
|   slot pattern | 19/24 (79.2%) | 29/30 (96.7%) |
| equation representation (Phase 2A selection) | {} | {} |
| cases with unintended source loss | 7 | 0 |
| lost source by kind | {"equation-only":16,"unintended":7,"next-sentence":1,"citation":3} | {"next-sentence":1,"citation":3} |
| highlight mismatches / checked | 9 / 134 | 0 / 184 |
| surface leaks (vocabulary/expressions) | 1 {"expressions":1} | 0 {} |
| displayed vocabulary words absent from the source | 6 | 0 |
| LLM free-text mentions of internal spellings | {"readingGuide.steps":5,"referenceTranslation":1} | {"readingGuide.steps":1,"referenceTranslation":1} |
| vocabulary shown | 27/30 (90.0%) | 30/30 (100.0%) |
| expressions succeeded | 27/30 (90.0%) | 30/30 (100.0%) |
| translation present | 30/30 (100.0%) | 30/30 (100.0%) |
| tree shown | 24/30 (80.0%) | 30/30 (100.0%) |
| LLM calls (per case) | 83 (2.77) | 93 (3.1) |
| total ms p50 / p95 | 7668 / 10387 | 8523 / 11111 |
| Stanza HTTP ms p50 / p95 | 171 / 202 | 187 / 226 |

## existing Tree metrics (corpus96, comparable cases)

```
Phase 1:  {"comparable":86,"excludedNormalizedText":10,"treeNotShown":0,"flags":{"unattachedMeaningfulSpan":28,"bogusPredicate":23,"wrongRole":12,"parentChildVisibleOverlap":4}}
Phase 2A: {"comparable":86,"excludedNormalizedText":10,"treeNotShown":0,"flags":{"unattachedMeaningfulSpan":28,"bogusPredicate":23,"wrongRole":12,"parentChildVisibleOverlap":4}}
```

## per-case display changes

improved 15, regressed 0, other changes 9 (gold-based tags; provisional gold)

| case | tag | Phase 1 | Phase 2A |
|---|---|---|---|
| d31-equation-adjacent | IMPROVED | «no-main-predicate» | S=The normalized score / V=approaches / O=unity [SVO] |
| h16-equation | IMPROVED | S=The weighting term in the formula / V=controls / O=the contribution of spatial neighbors [SVO] | S=The weighting term in [式 (7)] / V=controls / O=the contribution of spatial neighbors [SVO] |
| bh20-equation-adjacent | IMPROVED | «no-main-predicate» | S=The adjusted throughput / V=exceeds / O=the baseline capacity [SVO] |
| math-display-subject | IMPROVED | «core-failure» | S=[式 (3)] / V=gives / O=the posterior distribution of the regression coefficients [SVO] |
| p2a-eq-subject | IMPROVED | «core-failure» | S=[式 (2)] / V=defines / O=the loss function used for training [SVO] |
| p2a-eq-subject-passive | IMPROVED | «core-failure» | S=[式 (5)] / V=is minimized [SV] |
| p2a-eq-subject-comma | IMPROVED | «syntax-unavailable» | S=[式 (3)] / V=gives / O=the posterior [SVO] |
| p2a-eq-object | changed | S=We / V=minimize [SV] | S=We / V=minimize / O=[式 (4)] with respect to the network weights [SVO] |
| p2a-eq-object-2 | IMPROVED | S=The proposed solver / V=evaluates [SV] | S=The proposed solver / V=evaluates / O=[式 (6)] [SVO] |
| p2a-eq-complement-final | IMPROVED | S=The resulting estimator / V=is [SV] | S=The resulting estimator / V=is / C=[式 (5)] [SVC] |
| p2a-eq-complement-mid | changed | S=The objective function / V=becomes [SV] | S=The objective function / V=becomes / C=[式 (9)] after normalization [SVC] |
| p2a-eq-pobj-final | changed | S=The posterior probability / V=is given [SV] | S=The posterior probability / V=is given [SV] |
| p2a-eq-pobj-in-subject | IMPROVED | S=The variance of the formula / V=decreases [SV] | S=The variance of [式 (2)] / V=decreases [SV] |
| p2a-eq-comma-participle | IMPROVED | «no-main-predicate» | S=The corrected reflectance / V=increases [SV] |
| p2a-eq-comma-where | changed | S=The loss / V=is computed [SV] | S=The loss / V=is computed [SV] |
| p2a-eq-two | IMPROVED | «core-failure» | S=Combining [式 (2)] and [式 (3)] / V=yields / O=a closed-form estimator [SVO] |
| p2a-eq-same-twice | IMPROVED | S=We / V=apply [SV] | S=We / V=apply / O=[式 (2)] [SVO] |
| p2a-eq-then-new-sentence | changed | S=The estimate / V=is given [SV] | S=The estimate / V=is given [SV] |
| p2a-eq-unnumbered | changed | S=The penalty / V=is defined [SV] | S=The penalty / V=is defined [SV] |
| p2a-eq-appositive-2 | changed | S=The update rule / V=converges [SV] | S=The update / V=rule / O=[式 (6)] converges for small step sizes [SVO] |
| p2a-eq-citation | IMPROVED | S=The smoothing term in the formula / V=stabilizes / O=the estimate [SVO] | S=The smoothing term in [式 (8)] / V=stabilizes / O=the estimate [SVO] |
| p2a-eq-unicode | IMPROVED | «no-main-predicate» | S=The near-infrared reflectance ρ_NIR / V=exceeds / O=the red-edge threshold [SVO] |
| p2a-astral-symbol | changed | S=The variable / V= denote / O= the input vector of the networ [SVO] | S=The variable / V=denotes / O=the input vector of the network [SVO] |
| p2a-literal-formula-with-eq | changed | S=We / V=rewrite / O=the formula [SVO] | S=We / V=rewrite / O=the formula [SVO] |

## normalization (analysis text) and raw Stanza output changes

cases with identical analysis text: 158; of those, raw Stanza output differs: 0 (must be 0 — same input, same model)
cases whose analysis text changed: 18

### d31-equation-adjacent

- source: `The normalized score, defined by [式 (3)], approaches unity under ideal conditions.`
- Phase 1 analysis text: `The normalized score, defined by the formula.`
- Phase 2A analysis text: `The normalized score, defined by the formula, approaches unity under ideal conditions.`
- Phase 1 Stanza: `The/DET/det>3 normalized/VERB/amod>3 score/NOUN/root>0 ,/PUNCT/punct>5 defined/VERB/acl>3 by/ADP/case>8 the/DET/det>8 formula/NOUN/obl:agent>5 ./PUNCT/punct>3`
- Phase 2A Stanza: `The/DET/det>3 normalized/VERB/amod>3 score/NOUN/nsubj>10 ,/PUNCT/punct>5 defined/VERB/acl>3 by/ADP/case>8 the/DET/det>8 formula/NOUN/obl:agent>5 ,/PUNCT/punct>3 approaches/VERB/root>0 unity/NOUN/obj>10 under/ADP/case>14 ideal/ADJ/amod>14 conditions/NOUN/obl>10 ./PUNCT/punct>10`

### bh20-equation-adjacent

- source: `The adjusted throughput, given by [式 (2)], exceeds the baseline capacity.`
- Phase 1 analysis text: `The adjusted throughput, given by the formula.`
- Phase 2A analysis text: `The adjusted throughput, given by the formula, exceeds the baseline capacity.`
- Phase 1 Stanza: `The/DET/det>3 adjusted/VERB/amod>3 throughput/NOUN/root>0 ,/PUNCT/punct>5 given/VERB/acl>3 by/ADP/case>8 the/DET/det>8 formula/NOUN/obl:agent>5 ./PUNCT/punct>3`
- Phase 2A Stanza: `The/DET/det>3 adjusted/VERB/amod>3 throughput/NOUN/nsubj>10 ,/PUNCT/punct>5 given/VERB/acl>3 by/ADP/case>8 the/DET/det>8 formula/NOUN/obl:agent>5 ,/PUNCT/punct>3 exceeds/VERB/root>0 the/DET/det>13 baseline/NOUN/compound>13 capacity/NOUN/obj>10 ./PUNCT/punct>10`

### math-display-subject

- source: `[式 (3)] gives the posterior distribution of the regression coefficients.`
- Phase 1 analysis text: `gives the posterior distribution of the regression coefficients.`
- Phase 2A analysis text: `the formula gives the posterior distribution of the regression coefficients.`
- Phase 1 Stanza: `gives/VERB/root>0 the/DET/det>4 posterior/ADJ/amod>4 distribution/NOUN/obj>1 of/ADP/case>8 the/DET/det>8 regression/NOUN/compound>8 coefficients/NOUN/nmod>4 ./PUNCT/punct>1`
- Phase 2A Stanza: `the/DET/det>2 formula/NOUN/nsubj>3 gives/VERB/root>0 the/DET/det>6 posterior/ADJ/amod>6 distribution/NOUN/obj>3 of/ADP/case>10 the/DET/det>10 regression/NOUN/compound>10 coefficients/NOUN/nmod>6 ./PUNCT/punct>3`

### p2a-eq-subject

- source: `[式 (2)] defines the loss function used for training.`
- Phase 1 analysis text: `defines the loss function used for training.`
- Phase 2A analysis text: `the formula defines the loss function used for training.`
- Phase 1 Stanza: `defines/VERB/root>0 the/DET/det>4 loss/NOUN/compound>4 function/NOUN/obj>1 used/VERB/acl>4 for/ADP/case>7 training/NOUN/obl>5 ./PUNCT/punct>1`
- Phase 2A Stanza: `the/DET/det>2 formula/NOUN/nsubj>3 defines/VERB/root>0 the/DET/det>6 loss/NOUN/compound>6 function/NOUN/obj>3 used/VERB/acl>6 for/ADP/case>9 training/NOUN/obl>7 ./PUNCT/punct>3`

### p2a-eq-subject-passive

- source: `[式 (5)] is minimized with respect to the network weights.`
- Phase 1 analysis text: `is minimized with respect to the network weights.`
- Phase 2A analysis text: `the formula is minimized with respect to the network weights.`
- Phase 1 Stanza: `is/AUX/aux:pass>2 minimized/VERB/root>0 with/ADP/case>4 respect/NOUN/obl>2 to/ADP/case>8 the/DET/det>8 network/NOUN/compound>8 weights/NOUN/nmod>4 ./PUNCT/punct>2`
- Phase 2A Stanza: `the/DET/det>2 formula/NOUN/nsubj:pass>4 is/AUX/aux:pass>4 minimized/VERB/root>0 with/ADP/case>6 respect/NOUN/obl>4 to/ADP/case>10 the/DET/det>10 network/NOUN/compound>10 weights/NOUN/nmod>6 ./PUNCT/punct>4`

### p2a-eq-subject-comma

- source: `[式 (3)], which follows from Bayes rule, gives the posterior.`
- Phase 1 analysis text: ``
- Phase 2A analysis text: `the formula, which follows from Bayes rule, gives the posterior.`
- Phase 1 Stanza: ``
- Phase 2A Stanza: `the/DET/det>2 formula/NOUN/nsubj>10 ,/PUNCT/punct>5 which/PRON/nsubj>5 follows/VERB/acl:relcl>2 from/ADP/case>8 Bayes/PROPN/compound>8 rule/NOUN/obl>5 ,/PUNCT/punct>2 gives/VERB/root>0 the/DET/det>12 posterior/NOUN/obj>10 ./PUNCT/punct>10`

### p2a-eq-object

- source: `We minimize [式 (4)] with respect to the network weights.`
- Phase 1 analysis text: `We minimize with respect to the network weights.`
- Phase 2A analysis text: `We minimize the formula with respect to the network weights.`
- Phase 1 Stanza: `We/PRON/nsubj>2 minimize/VERB/root>0 with/ADP/case>4 respect/NOUN/obl>2 to/ADP/case>8 the/DET/det>8 network/NOUN/compound>8 weights/NOUN/nmod>4 ./PUNCT/punct>2`
- Phase 2A Stanza: `We/PRON/nsubj>2 minimize/VERB/root>0 the/DET/det>4 formula/NOUN/obj>2 with/ADP/case>6 respect/NOUN/nmod>4 to/ADP/case>10 the/DET/det>10 network/NOUN/compound>10 weights/NOUN/nmod>6 ./PUNCT/punct>2`

### p2a-eq-object-2

- source: `The proposed solver evaluates [式 (6)] at every grid point.`
- Phase 1 analysis text: `The proposed solver evaluates at every grid point.`
- Phase 2A analysis text: `The proposed solver evaluates the formula at every grid point.`
- Phase 1 Stanza: `The/DET/det>3 proposed/VERB/amod>3 solver/NOUN/nsubj>4 evaluates/VERB/root>0 at/ADP/case>8 every/DET/det>8 grid/NOUN/compound>8 point/NOUN/obl>4 ./PUNCT/punct>4`
- Phase 2A Stanza: `The/DET/det>3 proposed/VERB/amod>3 solver/NOUN/nsubj>4 evaluates/VERB/root>0 the/DET/det>6 formula/NOUN/obj>4 at/ADP/case>10 every/DET/det>10 grid/NOUN/compound>10 point/NOUN/obl>4 ./PUNCT/punct>4`

### p2a-eq-complement-final

- source: `The resulting estimator is [式 (5)].`
- Phase 1 analysis text: `The resulting estimator is.`
- Phase 2A analysis text: `The resulting estimator is the formula.`
- Phase 1 Stanza: `The/DET/det>3 resulting/VERB/amod>3 estimator/NOUN/nsubj>4 is/AUX/root>0 ./PUNCT/punct>4`
- Phase 2A Stanza: `The/DET/det>3 resulting/VERB/amod>3 estimator/NOUN/nsubj>6 is/AUX/cop>6 the/DET/det>6 formula/NOUN/root>0 ./PUNCT/punct>6`

### p2a-eq-complement-mid

- source: `The objective function becomes [式 (9)] after normalization.`
- Phase 1 analysis text: `The objective function becomes after normalization.`
- Phase 2A analysis text: `The objective function becomes the formula after normalization.`
- Phase 1 Stanza: `The/DET/det>3 objective/ADJ/amod>3 function/NOUN/nsubj>4 becomes/VERB/root>0 after/ADP/case>6 normalization/NOUN/obl>4 ./PUNCT/punct>4`
- Phase 2A Stanza: `The/DET/det>3 objective/ADJ/amod>3 function/NOUN/nsubj>4 becomes/VERB/root>0 the/DET/det>6 formula/NOUN/xcomp>4 after/ADP/case>8 normalization/NOUN/nmod>6 ./PUNCT/punct>4`

### p2a-eq-comma-participle

- source: `The corrected reflectance, obtained from [式 (4)], increases with solar elevation.`
- Phase 1 analysis text: `The corrected reflectance, obtained from the formula.`
- Phase 2A analysis text: `The corrected reflectance, obtained from the formula, increases with solar elevation.`
- Phase 1 Stanza: `The/DET/det>3 corrected/VERB/amod>3 reflectance/NOUN/root>0 ,/PUNCT/punct>5 obtained/VERB/acl>3 from/ADP/case>8 the/DET/det>8 formula/NOUN/obl>5 ./PUNCT/punct>3`
- Phase 2A Stanza: `The/DET/det>3 corrected/VERB/amod>3 reflectance/NOUN/nsubj>10 ,/PUNCT/punct>5 obtained/VERB/acl>3 from/ADP/case>8 the/DET/det>8 formula/NOUN/obl>5 ,/PUNCT/punct>3 increases/VERB/root>0 with/ADP/case>13 solar/ADJ/amod>13 elevation/NOUN/obl>10 ./PUNCT/punct>10`

### p2a-eq-comma-where

- source: `The loss is computed as [式 (1)], where n denotes the number of samples.`
- Phase 1 analysis text: `The loss is computed as the formula.`
- Phase 2A analysis text: `The loss is computed as the formula, where n denotes the number of samples.`
- Phase 1 Stanza: `The/DET/det>2 loss/NOUN/nsubj:pass>4 is/AUX/aux:pass>4 computed/VERB/root>0 as/ADP/case>7 the/DET/det>7 formula/NOUN/obl>4 ./PUNCT/punct>4`
- Phase 2A Stanza: `The/DET/det>2 loss/NOUN/nsubj:pass>4 is/AUX/aux:pass>4 computed/VERB/root>0 as/ADP/case>7 the/DET/det>7 formula/NOUN/obl>4 ,/PUNCT/punct>11 where/ADV/advmod>11 n/CCONJ/cc>11 denotes/VERB/acl:relcl>7 the/DET/det>13 number/NOUN/obj>11 of/ADP/case>15 samples/NOUN/nmod>13 ./PUNCT/punct>4`

### p2a-eq-colon-final

- source: `The update rule is written as follows: [式 (7)]`
- Phase 1 analysis text: `The update rule is written as follows:.`
- Phase 2A analysis text: `The update rule is written as follows: the formula.`
- Phase 1 Stanza: `The/DET/det>3 update/NOUN/compound>3 rule/NOUN/nsubj:pass>5 is/AUX/aux:pass>5 written/VERB/root>0 as/SCONJ/mark>7 follows/VERB/advcl>5 :./SYM/discourse>5`
- Phase 2A Stanza: `The/DET/det>3 update/NOUN/compound>3 rule/NOUN/nsubj:pass>5 is/AUX/aux:pass>5 written/VERB/root>0 as/SCONJ/mark>7 follows/VERB/advcl>5 :/PUNCT/punct>10 the/DET/det>10 formula/NOUN/obj>7 ./PUNCT/punct>5`

### p2a-eq-two

- source: `Combining [式 (2)] and [式 (3)] yields a closed-form estimator.`
- Phase 1 analysis text: `Combining and yields a closed-form estimator.`
- Phase 2A analysis text: `Combining the formula and the formula yields a closed-form estimator.`
- Phase 1 Stanza: `Combining/VERB/root>0 and/CCONJ/cc>3 yields/VERB/conj>1 a/DET/det>8 closed/VERB/amod>7 -/PUNCT/punct>5 form/NOUN/compound>8 estimator/NOUN/obj>1 ./PUNCT/punct>1`
- Phase 2A Stanza: `Combining/VERB/csubj>7 the/DET/det>3 formula/NOUN/obj>1 and/CCONJ/cc>6 the/DET/det>6 formula/NOUN/conj>1 yields/VERB/root>0 a/DET/det>12 closed/VERB/amod>11 -/PUNCT/punct>9 form/NOUN/compound>12 estimator/NOUN/obj>7 ./PUNCT/punct>7`

### p2a-eq-same-twice

- source: `We apply [式 (2)] to the first layer and [式 (2)] to the second layer.`
- Phase 1 analysis text: `We apply to the first layer and to the second layer.`
- Phase 2A analysis text: `We apply the formula to the first layer and the formula to the second layer.`
- Phase 1 Stanza: `We/PRON/nsubj>2 apply/VERB/root>0 to/ADP/case>6 the/DET/det>6 first/ADJ/amod>6 layer/NOUN/obl>2 and/CCONJ/cc>11 to/ADP/case>11 the/DET/det>11 second/ADJ/amod>11 layer/NOUN/conj>6 ./PUNCT/punct>2`
- Phase 2A Stanza: `We/PRON/nsubj>2 apply/VERB/root>0 the/DET/det>4 formula/NOUN/obj>2 to/ADP/case>8 the/DET/det>8 first/ADJ/amod>8 layer/NOUN/obl>2 and/CCONJ/cc>11 the/DET/det>11 formula/NOUN/conj>8 to/ADP/case>15 the/DET/det>15 second/ADJ/amod>15 layer/NOUN/nmod>11 ./PUNCT/punct>2`

### p2a-eq-appositive-1

- source: `The loss function [式 (3)] is minimized by gradient descent.`
- Phase 1 analysis text: `The loss function is minimized by gradient descent.`
- Phase 2A analysis text: `The loss function the formula is minimized by gradient descent.`
- Phase 1 Stanza: `The/DET/det>3 loss/NOUN/compound>3 function/NOUN/nsubj:pass>5 is/AUX/aux:pass>5 minimized/VERB/root>0 by/ADP/case>8 gradient/NOUN/compound>8 descent/NOUN/obl:agent>5 ./PUNCT/punct>5`
- Phase 2A Stanza: `The/DET/det>3 loss/NOUN/compound>3 function/NOUN/nsubj:pass>7 the/DET/det>5 formula/NOUN/appos>3 is/AUX/aux:pass>7 minimized/VERB/root>0 by/ADP/case>10 gradient/NOUN/compound>10 descent/NOUN/obl:agent>7 ./PUNCT/punct>7`

### p2a-eq-appositive-2

- source: `The update rule [式 (6)] converges for small step sizes.`
- Phase 1 analysis text: `The update rule converges for small step sizes.`
- Phase 2A analysis text: `The update rule the formula converges for small step sizes.`
- Phase 1 Stanza: `The/DET/det>3 update/NOUN/compound>3 rule/NOUN/nsubj>4 converges/VERB/root>0 for/ADP/case>8 small/ADJ/amod>8 step/NOUN/compound>8 sizes/NOUN/obl>4 ./PUNCT/punct>4`
- Phase 2A Stanza: `The/DET/det>2 update/NOUN/nsubj>3 rule/VERB/root>0 the/DET/det>5 formula/NOUN/nsubj>6 converges/VERB/ccomp>3 for/ADP/case>10 small/ADJ/amod>10 step/NOUN/compound>10 sizes/NOUN/obl>6 ./PUNCT/punct>3`

### p2a-eq-unicode

- source: `The near-infrared reflectance ρ_NIR, computed from [式 (5)], exceeds the red-edge threshold.`
- Phase 1 analysis text: `The near-infrared reflectance ρ_NIR, computed from the formula.`
- Phase 2A analysis text: `The near-infrared reflectance ρ_NIR, computed from the formula, exceeds the red-edge threshold.`
- Phase 1 Stanza: `The/DET/det>6 near/ADJ/amod>4 -/PUNCT/punct>2 infrared/ADJ/amod>6 reflectance/NOUN/compound>6 ρ_NIR/NOUN/root>0 ,/PUNCT/punct>8 computed/VERB/acl>6 from/ADP/case>11 the/DET/det>11 formula/NOUN/obl>8 ./PUNCT/punct>8`
- Phase 2A Stanza: `The/DET/det>6 near/ADJ/amod>4 -/PUNCT/punct>2 infrared/ADJ/amod>6 reflectance/NOUN/compound>6 ρ_NIR/NOUN/nsubj>13 ,/PUNCT/punct>8 computed/VERB/acl>6 from/ADP/case>11 the/DET/det>11 formula/NOUN/obl>8 ,/PUNCT/punct>6 exceeds/VERB/root>0 the/DET/det>16 red-edge/NOUN/compound>16 threshold/NOUN/obj>13 ./PUNCT/punct>13`

## Phase 1: leaks / highlight mismatches / unintended loss

- d31-equation-adjacent: unintended source loss `[式 (3)], approaches unity under ideal conditions.`
- h16-equation: skeleton.subject `The weighting term in the formula` placeholder-leak:the formula,word-absent-from-source:formula
- h16-equation: tree.subject `The weighting term in the formula` placeholder-leak:the formula,word-absent-from-source:formula
- h16-equation: highlight skeleton.subject displayed `The weighting term in the formula` vs highlighted `The weighting term in `
- h16-equation: highlight tree.subject displayed `The weighting term in the formula` vs highlighted `The weighting term in `
- h16-equation: vocabulary word absent from source `formula`
- bh20-equation-adjacent: vocabulary `given by the formula` the formula
- bh20-equation-adjacent: vocabulary word absent from source `given by the formula`
- bh20-equation-adjacent: unintended source loss `[式 (2)], exceeds the baseline capacity.`
- p2a-eq-subject-comma: unintended source loss `[式 (3)], which follows from Bayes rule, gives the posterior.`
- p2a-eq-complement-final: unintended source loss ` [式 (5)].`
- p2a-eq-pobj-final: tree.modifier `by the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-pobj-final: highlight tree.modifier displayed `by the formula` vs highlighted `by `
- p2a-eq-pobj-final: unintended source loss `[式 (3)].`
- p2a-eq-pobj-in-subject: skeleton.subject `The variance of the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-pobj-in-subject: tree.subject `The variance of the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-pobj-in-subject: highlight skeleton.subject displayed `The variance of the formula` vs highlighted `The variance of `
- p2a-eq-pobj-in-subject: highlight tree.subject displayed `The variance of the formula` vs highlighted `The variance of `
- p2a-eq-pobj-in-subject: vocabulary word absent from source `formula`
- p2a-eq-comma-participle: unintended source loss `[式 (4)], increases with solar elevation.`
- p2a-eq-comma-where: tree.modifier `as the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-comma-where: highlight tree.modifier displayed `as the formula` vs highlighted `as `
- p2a-eq-comma-where: vocabulary word absent from source `formula`
- p2a-eq-comma-where: unintended source loss `[式 (1)], where n denotes the number of samples.`
- p2a-eq-then-new-sentence: tree.modifier `by the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-then-new-sentence: highlight tree.modifier displayed `by the formula` vs highlighted `by `
- p2a-eq-then-new-sentence: vocabulary word absent from source `formula`
- p2a-eq-unnumbered: tree.modifier `by the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-unnumbered: expressions `is defined by the formula` the formula,word-absent-from-source:formula
- p2a-eq-unnumbered: highlight tree.modifier displayed `by the formula` vs highlighted `by `
- p2a-eq-unnumbered: vocabulary word absent from source `formula`
- p2a-eq-citation: skeleton.subject `The smoothing term in the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-citation: tree.subject `The smoothing term in the formula` placeholder-leak:the formula,word-absent-from-source:formula
- p2a-eq-citation: highlight skeleton.subject displayed `The smoothing term in the formula` vs highlighted `The smoothing term  in `
- p2a-eq-citation: highlight tree.subject displayed `The smoothing term in the formula` vs highlighted `The smoothing term  in `
- p2a-eq-citation: vocabulary word absent from source `formula`
- p2a-eq-unicode: vocabulary word absent from source `formula`
- p2a-eq-unicode: unintended source loss `[式 (5)], exceeds the red-edge threshold.`
- p2a-astral-symbol: skeleton.verb ` denote` subword-or-misaligned,word-absent-from-source:denote
- p2a-astral-symbol: skeleton.object ` the input vector of the networ` subword-or-misaligned,word-absent-from-source:networ
- p2a-astral-symbol: tree.predicate ` denote` subword-or-misaligned,word-absent-from-source:denote
- p2a-astral-symbol: tree.object ` the input vector of the networ` subword-or-misaligned,word-absent-from-source:networ
- p2a-astral-symbol: unintended source loss `.`
- p2a-literal-formula-with-eq: tree.modifier `in the formula` placeholder-leak:the formula
- p2a-literal-formula-with-eq: highlight tree.modifier displayed `in the formula` vs highlighted `in `

## Phase 2A: leaks / highlight mismatches / unintended loss

- math-display-subject: skeleton.subjectHead `formula` word-absent-from-source:formula,not-source-rendering
- p2a-eq-subject: skeleton.subjectHead `formula` word-absent-from-source:formula,not-source-rendering
- p2a-eq-subject-passive: skeleton.subjectHead `formula` word-absent-from-source:formula,not-source-rendering
- p2a-eq-subject-comma: skeleton.subjectHead `formula` word-absent-from-source:formula,not-source-rendering
