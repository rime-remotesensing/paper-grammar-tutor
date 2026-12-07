# Phase 2B vs Phase 2A (final main code) — comparison

Gold: provisional AI annotation (humanVerified=false) for every input-kind label and every non-corpus case; the 96-sentence corpus gold is the existing repository gold (clause only). The 96-sentence parity is change detection, not linguistic accuracy.

## 1. Existing metrics (score.ts)

### overall

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 146 | 146 |
| display states | {"skeleton":124,"undetermined":1,"phrase":13,"validation-failed":1,"non-finite":4,"subordinate-only":3} | {"skeleton":124,"undetermined":1,"phrase":13,"validation-failed":1,"non-finite":4,"subordinate-only":3} |
| correct display (clause gold) / non-main display (non-clausal gold) | 137/146 (93.8%) | 137/146 (93.8%) |
| undetermined | 2/146 (1.4%) | 2/146 (1.4%) |
| false rejection | 0/126 (0.0%) | 0/126 (0.0%) |
| non-clausal shown as complete | 0/20 (0.0%) | 0/20 (0.0%) |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 7 | 7 |
| highlight mismatches / checked | 0 / 1097 | 0 / 1116 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {"referenceTranslation":1} | {"referenceTranslation":1} |
| vocabulary shown | 146/146 (100.0%) | 146/146 (100.0%) |
| expressions succeeded | 146/146 (100.0%) | 146/146 (100.0%) |
| translation present | 144/146 (98.6%) | 144/146 (98.6%) |
| tree shown | 144/146 (98.6%) | 144/146 (98.6%) |
| LLM calls (per case) | 440 (3.01) | 440 (3.01) |
| total ms p50 / p95 | 9288 / 13973 | 9288 / 13973 |
| Stanza HTTP ms p50 / p95 | 195 / 507 | 195 / 507 |

### corpus96

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 96 | 96 |
| display states | {"skeleton":95,"undetermined":1} | {"skeleton":95,"undetermined":1} |
| correct display (clause gold) / non-main display (non-clausal gold) | 90/96 (93.8%) | 90/96 (93.8%) |
| undetermined | 1/96 (1.0%) | 1/96 (1.0%) |
| false rejection | 0/96 (0.0%) | 0/96 (0.0%) |
| non-clausal shown as complete | n/a | n/a |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 6 | 6 |
| highlight mismatches / checked | 0 / 821 | 0 / 821 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {} | {} |
| vocabulary shown | 96/96 (100.0%) | 96/96 (100.0%) |
| expressions succeeded | 96/96 (100.0%) | 96/96 (100.0%) |
| translation present | 94/96 (97.9%) | 94/96 (97.9%) |
| tree shown | 95/96 (99.0%) | 95/96 (99.0%) |
| LLM calls (per case) | 306 (3.19) | 306 (3.19) |
| total ms p50 / p95 | 9617 / 17424 | 9617 / 17424 |
| Stanza HTTP ms p50 / p95 | 200 / 554 | 200 / 554 |

### candidates

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 50 | 50 |
| display states | {"phrase":13,"validation-failed":1,"skeleton":29,"non-finite":4,"subordinate-only":3} | {"phrase":13,"validation-failed":1,"skeleton":29,"non-finite":4,"subordinate-only":3} |
| correct display (clause gold) / non-main display (non-clausal gold) | 47/50 (94.0%) | 47/50 (94.0%) |
| undetermined | 1/50 (2.0%) | 1/50 (2.0%) |
| false rejection | 0/30 (0.0%) | 0/30 (0.0%) |
| non-clausal shown as complete | 0/20 (0.0%) | 0/20 (0.0%) |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 1 | 1 |
| highlight mismatches / checked | 0 / 276 | 0 / 295 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {"referenceTranslation":1} | {"referenceTranslation":1} |
| vocabulary shown | 50/50 (100.0%) | 50/50 (100.0%) |
| expressions succeeded | 50/50 (100.0%) | 50/50 (100.0%) |
| translation present | 50/50 (100.0%) | 50/50 (100.0%) |
| tree shown | 49/50 (98.0%) | 49/50 (98.0%) |
| LLM calls (per case) | 134 (2.68) | 134 (2.68) |
| total ms p50 / p95 | 8550 / 11057 | 8550 / 11057 |
| Stanza HTTP ms p50 / p95 | 188 / 263 | 188 / 263 |

### phase2aSet

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 30 | 30 |
| display states | {"skeleton":30} | {"skeleton":30} |
| correct display (clause gold) / non-main display (non-clausal gold) | 23/30 (76.7%) | 23/30 (76.7%) |
| undetermined | 0/30 (0.0%) | 0/30 (0.0%) |
| false rejection | 0/30 (0.0%) | 0/30 (0.0%) |
| non-clausal shown as complete | n/a | n/a |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 8 | 8 |
| highlight mismatches / checked | 0 / 183 | 0 / 183 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {"referenceTranslation":2} | {"referenceTranslation":2} |
| vocabulary shown | 30/30 (100.0%) | 30/30 (100.0%) |
| expressions succeeded | 30/30 (100.0%) | 30/30 (100.0%) |
| translation present | 30/30 (100.0%) | 30/30 (100.0%) |
| tree shown | 30/30 (100.0%) | 30/30 (100.0%) |
| LLM calls (per case) | 94 (3.13) | 94 (3.13) |
| total ms p50 / p95 | 8897 / 10576 | 8897 / 10576 |
| Stanza HTTP ms p50 / p95 | 429 / 546 | 429 / 546 |

### phase2bSet

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 32 | 32 |
| display states | {"phrase":9,"non-finite":5,"subordinate-only":5,"skeleton":13} | {"phrase":9,"non-finite":5,"subordinate-only":5,"skeleton":13} |
| correct display (clause gold) / non-main display (non-clausal gold) | n/a | n/a |
| undetermined | 0/32 (0.0%) | 0/32 (0.0%) |
| false rejection | n/a | n/a |
| non-clausal shown as complete | n/a | n/a |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 0 | 0 |
| highlight mismatches / checked | 0 / 161 | 0 / 174 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {} | {} |
| vocabulary shown | 32/32 (100.0%) | 32/32 (100.0%) |
| expressions succeeded | 32/32 (100.0%) | 32/32 (100.0%) |
| translation present | 32/32 (100.0%) | 32/32 (100.0%) |
| tree shown | 32/32 (100.0%) | 32/32 (100.0%) |
| LLM calls (per case) | 84 (2.63) | 84 (2.63) |
| total ms p50 / p95 | 7771 / 11790 | 7771 / 11790 |
| Stanza HTTP ms p50 / p95 | 178 / 221 | 178 / 221 |

### existing Tree metrics (corpus96)

```
Phase 2A: {"comparable":85,"excludedNormalizedText":10,"treeNotShown":1,"flags":{"unattachedMeaningfulSpan":27,"bogusPredicate":22,"wrongRole":12,"parentChildVisibleOverlap":4}}
Phase 2B: {"comparable":85,"excludedNormalizedText":10,"treeNotShown":1,"flags":{"unattachedMeaningfulSpan":27,"bogusPredicate":22,"wrongRole":12,"parentChildVisibleOverlap":4}}
```

## 2. Phase 2B metrics (score-phase2b.ts)

Phase 2A has no input-kind concept: its display state is mapped coarsely (skeleton → clause(main); no-main-predicate → nonClausal(unspecified); core-failure → undetermined). Exact kind / head word are therefore n/a or 0 for Phase 2A by construction.

### nonComplete

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 56 | 56 |
| kind (exact, CSR only) | 55/56 (98.2%) | 55/56 (98.2%) |
| kind (coarse: main clause vs not) | 55/56 (98.2%) | 55/56 (98.2%) |
| non-clause shown as a main clause | 0/39 (0.0%) | 0/39 (0.0%) |
| undetermined | 0/56 (0.0%) | 0/56 (0.0%) |
| structure shown | 56/56 (100.0%) | 56/56 (100.0%) |
| Tree shown | 56/56 (100.0%) | 56/56 (100.0%) |
| phrase head word | 18/21 (85.7%) | 18/21 (85.7%) |
| internal elements (all) | 32/35 (91.4%) | 32/35 (91.4%) |
|   subject | 35/35 (100.0%) | 35/35 (100.0%) |
|   verb | 33/35 (94.3%) | 33/35 (94.3%) |
|   object | 20/21 (95.2%) | 20/21 (95.2%) |
|   complement | 2/4 (50.0%) | 2/4 (50.0%) |
| five-pattern applicability | 53/53 (100.0%) | 53/53 (100.0%) |
| imperative: implied subject shown | 7/7 (100.0%) | 7/7 (100.0%) |
| multiple sentences detected | 5/5 (100.0%) | 5/5 (100.0%) |
| ideal display (kind+head+internal+pattern) | 50/56 (89.3%) | 50/56 (89.3%) |
| vocabulary shown | 52/56 (92.9%) | 52/56 (92.9%) |
| expressions succeeded | 56/56 (100.0%) | 56/56 (100.0%) |
| translation present | 56/56 (100.0%) | 56/56 (100.0%) |
| Reading Guide targets available | 56/56 (100.0%) | 56/56 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 14/56 (25.0%) | 14/56 (25.0%) |
| LLM calls (mean) | 2.41 | 2.41 |
| total ms p50 | 7905 | 7905 |
| total ms p95 | 11057 | 11057 |

### complete

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 152 | 152 |
| kind (exact, CSR only) | 150/152 (98.7%) | 150/152 (98.7%) |
| kind (coarse: main clause vs not) | 150/152 (98.7%) | 150/152 (98.7%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 2/152 (1.3%) | 2/152 (1.3%) |
| structure shown | 150/152 (98.7%) | 150/152 (98.7%) |
| Tree shown | 150/152 (98.7%) | 150/152 (98.7%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 132/149 (88.6%) | 132/149 (88.6%) |
|   subject | 139/149 (93.3%) | 139/149 (93.3%) |
|   verb | 146/149 (98.0%) | 146/149 (98.0%) |
|   object | 138/147 (93.9%) | 138/147 (93.9%) |
|   complement | 143/145 (98.6%) | 143/145 (98.6%) |
| five-pattern applicability | 147/149 (98.7%) | 147/149 (98.7%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 135/152 (88.8%) | 135/152 (88.8%) |
| vocabulary shown | 142/152 (93.4%) | 142/152 (93.4%) |
| expressions succeeded | 152/152 (100.0%) | 152/152 (100.0%) |
| translation present | 150/152 (98.7%) | 150/152 (98.7%) |
| Reading Guide targets available | 150/152 (98.7%) | 150/152 (98.7%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 1/152 (0.7%) | 1/152 (0.7%) |
| LLM calls (mean) | 3.18 | 3.18 |
| total ms p50 | 9317 | 9317 |
| total ms p95 | 13973 | 13973 |

### allCases

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 208 | 208 |
| kind (exact, CSR only) | 205/208 (98.6%) | 205/208 (98.6%) |
| kind (coarse: main clause vs not) | 205/208 (98.6%) | 205/208 (98.6%) |
| non-clause shown as a main clause | 0/39 (0.0%) | 0/39 (0.0%) |
| undetermined | 2/208 (1.0%) | 2/208 (1.0%) |
| structure shown | 206/208 (99.0%) | 206/208 (99.0%) |
| Tree shown | 206/208 (99.0%) | 206/208 (99.0%) |
| phrase head word | 18/21 (85.7%) | 18/21 (85.7%) |
| internal elements (all) | 164/184 (89.1%) | 164/184 (89.1%) |
|   subject | 174/184 (94.6%) | 174/184 (94.6%) |
|   verb | 179/184 (97.3%) | 179/184 (97.3%) |
|   object | 158/168 (94.0%) | 158/168 (94.0%) |
|   complement | 145/149 (97.3%) | 145/149 (97.3%) |
| five-pattern applicability | 200/202 (99.0%) | 200/202 (99.0%) |
| imperative: implied subject shown | 7/7 (100.0%) | 7/7 (100.0%) |
| multiple sentences detected | 5/5 (100.0%) | 5/5 (100.0%) |
| ideal display (kind+head+internal+pattern) | 185/208 (88.9%) | 185/208 (88.9%) |
| vocabulary shown | 194/208 (93.3%) | 194/208 (93.3%) |
| expressions succeeded | 208/208 (100.0%) | 208/208 (100.0%) |
| translation present | 206/208 (99.0%) | 206/208 (99.0%) |
| Reading Guide targets available | 206/208 (99.0%) | 206/208 (99.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 15/208 (7.2%) | 15/208 (7.2%) |
| LLM calls (mean) | 2.97 | 2.97 |
| total ms p50 | 9008 | 9008 |
| total ms p95 | 13851 | 13851 |

### by gold kind

#### clause

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 152 | 152 |
| kind (exact, CSR only) | 150/152 (98.7%) | 150/152 (98.7%) |
| kind (coarse: main clause vs not) | 150/152 (98.7%) | 150/152 (98.7%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 2/152 (1.3%) | 2/152 (1.3%) |
| structure shown | 150/152 (98.7%) | 150/152 (98.7%) |
| Tree shown | 150/152 (98.7%) | 150/152 (98.7%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 132/149 (88.6%) | 132/149 (88.6%) |
|   subject | 139/149 (93.3%) | 139/149 (93.3%) |
|   verb | 146/149 (98.0%) | 146/149 (98.0%) |
|   object | 138/147 (93.9%) | 138/147 (93.9%) |
|   complement | 143/145 (98.6%) | 143/145 (98.6%) |
| five-pattern applicability | 147/149 (98.7%) | 147/149 (98.7%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 135/152 (88.8%) | 135/152 (88.8%) |
| vocabulary shown | 142/152 (93.4%) | 142/152 (93.4%) |
| expressions succeeded | 152/152 (100.0%) | 152/152 (100.0%) |
| translation present | 150/152 (98.7%) | 150/152 (98.7%) |
| Reading Guide targets available | 150/152 (98.7%) | 150/152 (98.7%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 1/152 (0.7%) | 1/152 (0.7%) |
| LLM calls (mean) | 3.18 | 3.18 |
| total ms p50 | 9317 | 9317 |
| total ms p95 | 13973 | 13973 |

#### nounPhrase

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 16 | 16 |
| kind (exact, CSR only) | 16/16 (100.0%) | 16/16 (100.0%) |
| kind (coarse: main clause vs not) | 16/16 (100.0%) | 16/16 (100.0%) |
| non-clause shown as a main clause | 0/16 (0.0%) | 0/16 (0.0%) |
| undetermined | 0/16 (0.0%) | 0/16 (0.0%) |
| structure shown | 16/16 (100.0%) | 16/16 (100.0%) |
| Tree shown | 16/16 (100.0%) | 16/16 (100.0%) |
| phrase head word | 13/16 (81.3%) | 13/16 (81.3%) |
| internal elements (all) | n/a | n/a |
|   subject | n/a | n/a |
|   verb | n/a | n/a |
|   object | n/a | n/a |
|   complement | n/a | n/a |
| five-pattern applicability | 16/16 (100.0%) | 16/16 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 13/16 (81.3%) | 13/16 (81.3%) |
| vocabulary shown | 14/16 (87.5%) | 14/16 (87.5%) |
| expressions succeeded | 16/16 (100.0%) | 16/16 (100.0%) |
| translation present | 16/16 (100.0%) | 16/16 (100.0%) |
| Reading Guide targets available | 16/16 (100.0%) | 16/16 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/16 (0.0%) | 0/16 (0.0%) |
| LLM calls (mean) | 2 | 2 |
| total ms p50 | 7262 | 7262 |
| total ms p95 | 9822 | 9822 |

#### prepPhrase

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 5 | 5 |
| kind (exact, CSR only) | 5/5 (100.0%) | 5/5 (100.0%) |
| kind (coarse: main clause vs not) | 5/5 (100.0%) | 5/5 (100.0%) |
| non-clause shown as a main clause | 0/5 (0.0%) | 0/5 (0.0%) |
| undetermined | 0/5 (0.0%) | 0/5 (0.0%) |
| structure shown | 5/5 (100.0%) | 5/5 (100.0%) |
| Tree shown | 5/5 (100.0%) | 5/5 (100.0%) |
| phrase head word | 5/5 (100.0%) | 5/5 (100.0%) |
| internal elements (all) | n/a | n/a |
|   subject | n/a | n/a |
|   verb | n/a | n/a |
|   object | n/a | n/a |
|   complement | n/a | n/a |
| five-pattern applicability | 5/5 (100.0%) | 5/5 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 5/5 (100.0%) | 5/5 (100.0%) |
| vocabulary shown | 4/5 (80.0%) | 4/5 (80.0%) |
| expressions succeeded | 5/5 (100.0%) | 5/5 (100.0%) |
| translation present | 5/5 (100.0%) | 5/5 (100.0%) |
| Reading Guide targets available | 5/5 (100.0%) | 5/5 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 2/5 (40.0%) | 2/5 (40.0%) |
| LLM calls (mean) | 2 | 2 |
| total ms p50 | 6902 | 6902 |
| total ms p95 | 9152 | 9152 |

#### nonFinitePhrase

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 10 | 10 |
| kind (exact, CSR only) | 9/10 (90.0%) | 9/10 (90.0%) |
| kind (coarse: main clause vs not) | 9/10 (90.0%) | 9/10 (90.0%) |
| non-clause shown as a main clause | 0/10 (0.0%) | 0/10 (0.0%) |
| undetermined | 0/10 (0.0%) | 0/10 (0.0%) |
| structure shown | 10/10 (100.0%) | 10/10 (100.0%) |
| Tree shown | 10/10 (100.0%) | 10/10 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 9/10 (90.0%) | 9/10 (90.0%) |
|   subject | 10/10 (100.0%) | 10/10 (100.0%) |
|   verb | 9/10 (90.0%) | 9/10 (90.0%) |
|   object | 9/10 (90.0%) | 9/10 (90.0%) |
|   complement | n/a | n/a |
| five-pattern applicability | 10/10 (100.0%) | 10/10 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 9/10 (90.0%) | 9/10 (90.0%) |
| vocabulary shown | 10/10 (100.0%) | 10/10 (100.0%) |
| expressions succeeded | 10/10 (100.0%) | 10/10 (100.0%) |
| translation present | 10/10 (100.0%) | 10/10 (100.0%) |
| Reading Guide targets available | 10/10 (100.0%) | 10/10 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/10 (0.0%) | 0/10 (0.0%) |
| LLM calls (mean) | 2 | 2 |
| total ms p50 | 7454 | 7454 |
| total ms p95 | 9470 | 9470 |

#### subordinateClauseOnly

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 8 | 8 |
| kind (exact, CSR only) | 8/8 (100.0%) | 8/8 (100.0%) |
| kind (coarse: main clause vs not) | 8/8 (100.0%) | 8/8 (100.0%) |
| non-clause shown as a main clause | 0/8 (0.0%) | 0/8 (0.0%) |
| undetermined | 0/8 (0.0%) | 0/8 (0.0%) |
| structure shown | 8/8 (100.0%) | 8/8 (100.0%) |
| Tree shown | 8/8 (100.0%) | 8/8 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 7/8 (87.5%) | 7/8 (87.5%) |
|   subject | 8/8 (100.0%) | 8/8 (100.0%) |
|   verb | 7/8 (87.5%) | 7/8 (87.5%) |
|   object | 1/1 (100.0%) | 1/1 (100.0%) |
|   complement | 0/1 (0.0%) | 0/1 (0.0%) |
| five-pattern applicability | 8/8 (100.0%) | 8/8 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 7/8 (87.5%) | 7/8 (87.5%) |
| vocabulary shown | 7/8 (87.5%) | 7/8 (87.5%) |
| expressions succeeded | 8/8 (100.0%) | 8/8 (100.0%) |
| translation present | 8/8 (100.0%) | 8/8 (100.0%) |
| Reading Guide targets available | 8/8 (100.0%) | 8/8 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 3/8 (37.5%) | 3/8 (37.5%) |
| LLM calls (mean) | 3.63 | 3.63 |
| total ms p50 | 8456 | 8456 |
| total ms p95 | 9617 | 9617 |

#### clause+imperative

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 7 | 7 |
| kind (exact, CSR only) | 7/7 (100.0%) | 7/7 (100.0%) |
| kind (coarse: main clause vs not) | 7/7 (100.0%) | 7/7 (100.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 0/7 (0.0%) | 0/7 (0.0%) |
| structure shown | 7/7 (100.0%) | 7/7 (100.0%) |
| Tree shown | 7/7 (100.0%) | 7/7 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 6/7 (85.7%) | 6/7 (85.7%) |
|   subject | 7/7 (100.0%) | 7/7 (100.0%) |
|   verb | 7/7 (100.0%) | 7/7 (100.0%) |
|   object | 7/7 (100.0%) | 7/7 (100.0%) |
|   complement | 0/1 (0.0%) | 0/1 (0.0%) |
| five-pattern applicability | 7/7 (100.0%) | 7/7 (100.0%) |
| imperative: implied subject shown | 7/7 (100.0%) | 7/7 (100.0%) |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 6/7 (85.7%) | 6/7 (85.7%) |
| vocabulary shown | 7/7 (100.0%) | 7/7 (100.0%) |
| expressions succeeded | 7/7 (100.0%) | 7/7 (100.0%) |
| translation present | 7/7 (100.0%) | 7/7 (100.0%) |
| Reading Guide targets available | 7/7 (100.0%) | 7/7 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/7 (0.0%) | 0/7 (0.0%) |
| LLM calls (mean) | 2.29 | 2.29 |
| total ms p50 | 7280 | 7280 |
| total ms p95 | 8784 | 8784 |

#### clause+multi

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 5 | 5 |
| kind (exact, CSR only) | 5/5 (100.0%) | 5/5 (100.0%) |
| kind (coarse: main clause vs not) | 5/5 (100.0%) | 5/5 (100.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 0/5 (0.0%) | 0/5 (0.0%) |
| structure shown | 5/5 (100.0%) | 5/5 (100.0%) |
| Tree shown | 5/5 (100.0%) | 5/5 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 5/5 (100.0%) | 5/5 (100.0%) |
|   subject | 5/5 (100.0%) | 5/5 (100.0%) |
|   verb | 5/5 (100.0%) | 5/5 (100.0%) |
|   object | 2/2 (100.0%) | 2/2 (100.0%) |
|   complement | 1/1 (100.0%) | 1/1 (100.0%) |
| five-pattern applicability | 5/5 (100.0%) | 5/5 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | 5/5 (100.0%) | 5/5 (100.0%) |
| ideal display (kind+head+internal+pattern) | 5/5 (100.0%) | 5/5 (100.0%) |
| vocabulary shown | 5/5 (100.0%) | 5/5 (100.0%) |
| expressions succeeded | 5/5 (100.0%) | 5/5 (100.0%) |
| translation present | 5/5 (100.0%) | 5/5 (100.0%) |
| Reading Guide targets available | 5/5 (100.0%) | 5/5 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 4/5 (80.0%) | 4/5 (80.0%) |
| LLM calls (mean) | 3 | 3 |
| total ms p50 | 12441 | 12441 |
| total ms p95 | 15079 | 15079 |

#### fragment

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 5 | 5 |
| kind (exact, CSR only) | 5/5 (100.0%) | 5/5 (100.0%) |
| kind (coarse: main clause vs not) | 5/5 (100.0%) | 5/5 (100.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 0/5 (0.0%) | 0/5 (0.0%) |
| structure shown | 5/5 (100.0%) | 5/5 (100.0%) |
| Tree shown | 5/5 (100.0%) | 5/5 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 5/5 (100.0%) | 5/5 (100.0%) |
|   subject | 5/5 (100.0%) | 5/5 (100.0%) |
|   verb | 5/5 (100.0%) | 5/5 (100.0%) |
|   object | 1/1 (100.0%) | 1/1 (100.0%) |
|   complement | 1/1 (100.0%) | 1/1 (100.0%) |
| five-pattern applicability | 2/2 (100.0%) | 2/2 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 5/5 (100.0%) | 5/5 (100.0%) |
| vocabulary shown | 5/5 (100.0%) | 5/5 (100.0%) |
| expressions succeeded | 5/5 (100.0%) | 5/5 (100.0%) |
| translation present | 5/5 (100.0%) | 5/5 (100.0%) |
| Reading Guide targets available | 5/5 (100.0%) | 5/5 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 5/5 (100.0%) | 5/5 (100.0%) |
| LLM calls (mean) | 2.6 | 2.6 |
| total ms p50 | 8203 | 8203 |
| total ms p95 | 10533 | 10533 |

### confusion (gold kind → displayed kind)

```
Phase 2A: {
 "nounPhrase": {
  "nounPhrase": 16
 },
 "prepPhrase": {
  "prepPhrase": 5
 },
 "nonFinitePhrase": {
  "nounPhrase": 1,
  "nonFinitePhrase": 9
 },
 "subordinateClauseOnly": {
  "subordinateClauseOnly": 8
 },
 "clause+imperative": {
  "clause": 7
 },
 "clause": {
  "clause": 5
 },
 "fragment": {
  "fragment": 5
 }
}
Phase 2B: {
 "clause": {
  "clause": 155,
  "undetermined": 1,
  "validation-failed": 1
 },
 "nounPhrase": {
  "nounPhrase": 16
 },
 "prepPhrase": {
  "prepPhrase": 5
 },
 "nonFinitePhrase": {
  "nounPhrase": 1,
  "nonFinitePhrase": 9
 },
 "subordinateClauseOnly": {
  "subordinateClauseOnly": 8
 },
 "clause+imperative": {
  "clause": 7
 },
 "fragment": {
  "fragment": 5
 }
}
```

## 3. Per-case changes

improved 0, regressed 0 (tags from the provisional gold: "ideal display" for Phase 2B metrics, score.ts correctDisplay for complete sentences)

| case | gold kind | tag | Phase 2A | Phase 2B |
|---|---|---|---|---|

## 4. Normalization and raw parser output

identical analysis text: 208; of those, raw Stanza output differs: 0 (must be 0)
analysis text differs: 0 

## 5. Phase 2B: fabricated / leaks / highlight mismatches / source loss / Skeleton–Tree mismatches

(none)
