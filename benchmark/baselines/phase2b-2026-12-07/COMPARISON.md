# Phase 2B vs Phase 2A (final main code) — comparison

Gold: provisional AI annotation (humanVerified=false) for every input-kind label and every non-corpus case; the 96-sentence corpus gold is the existing repository gold (clause only). The 96-sentence parity is change detection, not linguistic accuracy.

## 1. Existing metrics (score.ts)

### overall

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 146 | 146 |
| display states | {"skeleton":125,"no-main-predicate":13,"validation-failed":1,"core-failure":7} | {"skeleton":123,"analysis-error":1,"undetermined":1,"phrase":13,"validation-failed":1,"non-finite":4,"subordinate-only":3} |
| correct display (clause gold) / non-main display (non-clausal gold) | 127/146 (87.0%) | 136/146 (93.2%) |
| undetermined | 21/146 (14.4%) | 2/146 (1.4%) |
| false rejection | 0/126 (0.0%) | 0/126 (0.0%) |
| non-clausal shown as complete | 3/20 (15.0%) | 0/20 (0.0%) |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 17 | 7 |
| highlight mismatches / checked | 0 / 1009 | 0 / 1092 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {} | {"referenceTranslation":1} |
| vocabulary shown | 139/146 (95.2%) | 145/146 (99.3%) |
| expressions succeeded | 139/146 (95.2%) | 145/146 (99.3%) |
| translation present | 143/146 (98.0%) | 143/146 (98.0%) |
| tree shown | 125/146 (85.6%) | 143/146 (98.0%) |
| LLM calls (per case) | 436 (2.99) | 437 (2.99) |
| total ms p50 / p95 | 9122 / 14453 | 9288 / 15342 |
| Stanza HTTP ms p50 / p95 | 200 / 473 | 195 / 511 |

### corpus96

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 96 | 96 |
| display states | {"skeleton":96} | {"skeleton":94,"analysis-error":1,"undetermined":1} |
| correct display (clause gold) / non-main display (non-clausal gold) | 90/96 (93.8%) | 89/96 (92.7%) |
| undetermined | 0/96 (0.0%) | 1/96 (1.0%) |
| false rejection | 0/96 (0.0%) | 0/96 (0.0%) |
| non-clausal shown as complete | n/a | n/a |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 9 | 6 |
| highlight mismatches / checked | 0 / 828 | 0 / 816 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {} | {} |
| vocabulary shown | 96/96 (100.0%) | 95/96 (99.0%) |
| expressions succeeded | 96/96 (100.0%) | 95/96 (99.0%) |
| translation present | 93/96 (96.9%) | 93/96 (96.9%) |
| tree shown | 96/96 (100.0%) | 94/96 (97.9%) |
| LLM calls (per case) | 308 (3.21) | 303 (3.16) |
| total ms p50 / p95 | 9791 / 16957 | 9617 / 22015 |
| Stanza HTTP ms p50 / p95 | 198 / 520 | 200 / 554 |

### candidates

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 50 | 50 |
| display states | {"no-main-predicate":13,"validation-failed":1,"skeleton":29,"core-failure":7} | {"phrase":13,"validation-failed":1,"skeleton":29,"non-finite":4,"subordinate-only":3} |
| correct display (clause gold) / non-main display (non-clausal gold) | 37/50 (74.0%) | 47/50 (94.0%) |
| undetermined | 21/50 (42.0%) | 1/50 (2.0%) |
| false rejection | 0/30 (0.0%) | 0/30 (0.0%) |
| non-clausal shown as complete | 3/20 (15.0%) | 0/20 (0.0%) |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 8 | 1 |
| highlight mismatches / checked | 0 / 181 | 0 / 276 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {} | {"referenceTranslation":1} |
| vocabulary shown | 43/50 (86.0%) | 50/50 (100.0%) |
| expressions succeeded | 43/50 (86.0%) | 50/50 (100.0%) |
| translation present | 50/50 (100.0%) | 50/50 (100.0%) |
| tree shown | 29/50 (58.0%) | 49/50 (98.0%) |
| LLM calls (per case) | 128 (2.56) | 134 (2.68) |
| total ms p50 / p95 | 8260 / 11523 | 8550 / 11057 |
| Stanza HTTP ms p50 / p95 | 200 / 266 | 188 / 263 |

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
| total ms p50 / p95 | 8664 / 10985 | 8897 / 10576 |
| Stanza HTTP ms p50 / p95 | 426 / 544 | 429 / 546 |

### phase2bSet

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 32 | 32 |
| display states | {"no-main-predicate":9,"core-failure":10,"skeleton":13} | {"phrase":9,"non-finite":5,"skeleton":14,"subordinate-only":4} |
| correct display (clause gold) / non-main display (non-clausal gold) | n/a | n/a |
| undetermined | 19/32 (59.4%) | 0/32 (0.0%) |
| false rejection | n/a | n/a |
| non-clausal shown as complete | n/a | n/a |
| fabricated displayed elements | 0 {} | 0 {} |
| wrong-role elements (gold) | 0 | 0 |
| highlight mismatches / checked | 0 / 82 | 0 / 161 |
| surface leaks | 0 | 0 |
| displayed vocabulary absent from source | 0 | 0 |
| unintended source loss (cases) | 0 | 0 |
| LLM free-text mentions | {} | {} |
| vocabulary shown | 22/32 (68.8%) | 32/32 (100.0%) |
| expressions succeeded | 22/32 (68.8%) | 32/32 (100.0%) |
| translation present | 32/32 (100.0%) | 32/32 (100.0%) |
| tree shown | 13/32 (40.6%) | 32/32 (100.0%) |
| LLM calls (per case) | 73 (2.28) | 84 (2.63) |
| total ms p50 / p95 | 6939 / 11655 | 7771 / 11790 |
| Stanza HTTP ms p50 / p95 | 181 / 207 | 178 / 221 |

### existing Tree metrics (corpus96)

```
Phase 2A: {"comparable":86,"excludedNormalizedText":10,"treeNotShown":0,"flags":{"unattachedMeaningfulSpan":28,"bogusPredicate":23,"wrongRole":12,"parentChildVisibleOverlap":4}}
Phase 2B: {"comparable":84,"excludedNormalizedText":11,"treeNotShown":1,"flags":{"unattachedMeaningfulSpan":27,"bogusPredicate":22,"wrongRole":12,"parentChildVisibleOverlap":4}}
```

## 2. Phase 2B metrics (score-phase2b.ts)

Phase 2A has no input-kind concept: its display state is mapped coarsely (skeleton → clause(main); no-main-predicate → nonClausal(unspecified); core-failure → undetermined). Exact kind / head word are therefore n/a or 0 for Phase 2A by construction.

### nonComplete

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 56 | 56 |
| kind (exact, CSR only) | n/a | 54/56 (96.4%) |
| kind (coarse: main clause vs not) | 31/56 (55.4%) | 54/56 (96.4%) |
| non-clause shown as a main clause | 8/39 (20.5%) | 1/39 (2.6%) |
| undetermined | 17/56 (30.4%) | 0/56 (0.0%) |
| structure shown | 17/56 (30.4%) | 56/56 (100.0%) |
| Tree shown | 17/56 (30.4%) | 56/56 (100.0%) |
| phrase head word | 0/21 (0.0%) | 18/21 (85.7%) |
| internal elements (all) | 15/35 (42.9%) | 32/35 (91.4%) |
|   subject | 27/35 (77.1%) | 35/35 (100.0%) |
|   verb | 16/35 (45.7%) | 33/35 (94.3%) |
|   object | 7/21 (33.3%) | 20/21 (95.2%) |
|   complement | 1/4 (25.0%) | 2/4 (50.0%) |
| five-pattern applicability | 44/53 (83.0%) | 52/53 (98.1%) |
| imperative: implied subject shown | 0/7 (0.0%) | 7/7 (100.0%) |
| multiple sentences detected | 0/5 (0.0%) | 4/5 (80.0%) |
| ideal display (kind+head+internal+pattern) | 8/56 (14.3%) | 50/56 (89.3%) |
| vocabulary shown | 36/56 (64.3%) | 52/56 (92.9%) |
| expressions succeeded | 39/56 (69.6%) | 56/56 (100.0%) |
| translation present | 56/56 (100.0%) | 56/56 (100.0%) |
| Reading Guide targets available | 0/39 (0.0%) | 56/56 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/56 (0.0%) | 14/56 (25.0%) |
| LLM calls (mean) | 2.13 | 2.41 |
| total ms p50 | 6939 | 7905 |
| total ms p95 | 11583 | 11057 |

### complete

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 152 | 152 |
| kind (exact, CSR only) | n/a | 149/151 (98.7%) |
| kind (coarse: main clause vs not) | 151/152 (99.3%) | 149/152 (98.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 1/152 (0.7%) | 3/152 (2.0%) |
| structure shown | 151/152 (99.3%) | 149/152 (98.0%) |
| Tree shown | 151/152 (99.3%) | 149/152 (98.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 132/149 (88.6%) | 131/149 (87.9%) |
|   subject | 139/149 (93.3%) | 138/149 (92.6%) |
|   verb | 146/149 (98.0%) | 145/149 (97.3%) |
|   object | 138/147 (93.9%) | 138/147 (93.9%) |
|   complement | 143/145 (98.6%) | 143/145 (98.6%) |
| five-pattern applicability | 148/149 (99.3%) | 146/149 (98.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 135/152 (88.8%) | 134/152 (88.2%) |
| vocabulary shown | 144/152 (94.7%) | 141/152 (92.8%) |
| expressions succeeded | 152/152 (100.0%) | 151/152 (99.3%) |
| translation present | 149/152 (98.0%) | 149/152 (98.0%) |
| Reading Guide targets available | 0/1 (0.0%) | 149/152 (98.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/152 (0.0%) | 1/152 (0.7%) |
| LLM calls (mean) | 3.18 | 3.16 |
| total ms p50 | 9419 | 9317 |
| total ms p95 | 14453 | 15342 |

### allCases

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 208 | 208 |
| kind (exact, CSR only) | n/a | 203/207 (98.1%) |
| kind (coarse: main clause vs not) | 182/208 (87.5%) | 203/208 (97.6%) |
| non-clause shown as a main clause | 8/39 (20.5%) | 1/39 (2.6%) |
| undetermined | 18/208 (8.7%) | 3/208 (1.4%) |
| structure shown | 168/208 (80.8%) | 205/208 (98.6%) |
| Tree shown | 168/208 (80.8%) | 205/208 (98.6%) |
| phrase head word | 0/21 (0.0%) | 18/21 (85.7%) |
| internal elements (all) | 147/184 (79.9%) | 163/184 (88.6%) |
|   subject | 166/184 (90.2%) | 173/184 (94.0%) |
|   verb | 162/184 (88.0%) | 178/184 (96.7%) |
|   object | 145/168 (86.3%) | 158/168 (94.0%) |
|   complement | 144/149 (96.6%) | 145/149 (97.3%) |
| five-pattern applicability | 192/202 (95.0%) | 198/202 (98.0%) |
| imperative: implied subject shown | 0/7 (0.0%) | 7/7 (100.0%) |
| multiple sentences detected | 0/5 (0.0%) | 4/5 (80.0%) |
| ideal display (kind+head+internal+pattern) | 143/208 (68.8%) | 184/208 (88.5%) |
| vocabulary shown | 180/208 (86.5%) | 193/208 (92.8%) |
| expressions succeeded | 191/208 (91.8%) | 207/208 (99.5%) |
| translation present | 205/208 (98.6%) | 205/208 (98.6%) |
| Reading Guide targets available | 0/40 (0.0%) | 205/208 (98.6%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/208 (0.0%) | 15/208 (7.2%) |
| LLM calls (mean) | 2.9 | 2.96 |
| total ms p50 | 8861 | 9008 |
| total ms p95 | 14323 | 13973 |

### by gold kind

#### clause

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 152 | 152 |
| kind (exact, CSR only) | n/a | 149/151 (98.7%) |
| kind (coarse: main clause vs not) | 151/152 (99.3%) | 149/152 (98.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 1/152 (0.7%) | 3/152 (2.0%) |
| structure shown | 151/152 (99.3%) | 149/152 (98.0%) |
| Tree shown | 151/152 (99.3%) | 149/152 (98.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 132/149 (88.6%) | 131/149 (87.9%) |
|   subject | 139/149 (93.3%) | 138/149 (92.6%) |
|   verb | 146/149 (98.0%) | 145/149 (97.3%) |
|   object | 138/147 (93.9%) | 138/147 (93.9%) |
|   complement | 143/145 (98.6%) | 143/145 (98.6%) |
| five-pattern applicability | 148/149 (99.3%) | 146/149 (98.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 135/152 (88.8%) | 134/152 (88.2%) |
| vocabulary shown | 144/152 (94.7%) | 141/152 (92.8%) |
| expressions succeeded | 152/152 (100.0%) | 151/152 (99.3%) |
| translation present | 149/152 (98.0%) | 149/152 (98.0%) |
| Reading Guide targets available | 0/1 (0.0%) | 149/152 (98.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/152 (0.0%) | 1/152 (0.7%) |
| LLM calls (mean) | 3.18 | 3.16 |
| total ms p50 | 9419 | 9317 |
| total ms p95 | 14453 | 15342 |

#### nounPhrase

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 16 | 16 |
| kind (exact, CSR only) | n/a | 16/16 (100.0%) |
| kind (coarse: main clause vs not) | 16/16 (100.0%) | 16/16 (100.0%) |
| non-clause shown as a main clause | 0/16 (0.0%) | 0/16 (0.0%) |
| undetermined | 0/16 (0.0%) | 0/16 (0.0%) |
| structure shown | 0/16 (0.0%) | 16/16 (100.0%) |
| Tree shown | 0/16 (0.0%) | 16/16 (100.0%) |
| phrase head word | 0/16 (0.0%) | 13/16 (81.3%) |
| internal elements (all) | n/a | n/a |
|   subject | n/a | n/a |
|   verb | n/a | n/a |
|   object | n/a | n/a |
|   complement | n/a | n/a |
| five-pattern applicability | 16/16 (100.0%) | 16/16 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 0/16 (0.0%) | 13/16 (81.3%) |
| vocabulary shown | 14/16 (87.5%) | 14/16 (87.5%) |
| expressions succeeded | 16/16 (100.0%) | 16/16 (100.0%) |
| translation present | 16/16 (100.0%) | 16/16 (100.0%) |
| Reading Guide targets available | 0/16 (0.0%) | 16/16 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/16 (0.0%) | 0/16 (0.0%) |
| LLM calls (mean) | 2 | 2 |
| total ms p50 | 7446 | 7262 |
| total ms p95 | 9500 | 9822 |

#### prepPhrase

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 5 | 5 |
| kind (exact, CSR only) | n/a | 5/5 (100.0%) |
| kind (coarse: main clause vs not) | 5/5 (100.0%) | 5/5 (100.0%) |
| non-clause shown as a main clause | 0/5 (0.0%) | 0/5 (0.0%) |
| undetermined | 0/5 (0.0%) | 0/5 (0.0%) |
| structure shown | 0/5 (0.0%) | 5/5 (100.0%) |
| Tree shown | 0/5 (0.0%) | 5/5 (100.0%) |
| phrase head word | 0/5 (0.0%) | 5/5 (100.0%) |
| internal elements (all) | n/a | n/a |
|   subject | n/a | n/a |
|   verb | n/a | n/a |
|   object | n/a | n/a |
|   complement | n/a | n/a |
| five-pattern applicability | 5/5 (100.0%) | 5/5 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 0/5 (0.0%) | 5/5 (100.0%) |
| vocabulary shown | 4/5 (80.0%) | 4/5 (80.0%) |
| expressions succeeded | 5/5 (100.0%) | 5/5 (100.0%) |
| translation present | 5/5 (100.0%) | 5/5 (100.0%) |
| Reading Guide targets available | 0/5 (0.0%) | 5/5 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/5 (0.0%) | 2/5 (40.0%) |
| LLM calls (mean) | 2 | 2 |
| total ms p50 | 5798 | 6902 |
| total ms p95 | 6966 | 9152 |

#### nonFinitePhrase

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 10 | 10 |
| kind (exact, CSR only) | n/a | 9/10 (90.0%) |
| kind (coarse: main clause vs not) | 1/10 (10.0%) | 9/10 (90.0%) |
| non-clause shown as a main clause | 0/10 (0.0%) | 0/10 (0.0%) |
| undetermined | 9/10 (90.0%) | 0/10 (0.0%) |
| structure shown | 0/10 (0.0%) | 10/10 (100.0%) |
| Tree shown | 0/10 (0.0%) | 10/10 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 0/10 (0.0%) | 9/10 (90.0%) |
|   subject | 10/10 (100.0%) | 10/10 (100.0%) |
|   verb | 0/10 (0.0%) | 9/10 (90.0%) |
|   object | 2/10 (20.0%) | 9/10 (90.0%) |
|   complement | n/a | n/a |
| five-pattern applicability | 10/10 (100.0%) | 10/10 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 0/10 (0.0%) | 9/10 (90.0%) |
| vocabulary shown | 1/10 (10.0%) | 10/10 (100.0%) |
| expressions succeeded | 1/10 (10.0%) | 10/10 (100.0%) |
| translation present | 10/10 (100.0%) | 10/10 (100.0%) |
| Reading Guide targets available | 0/10 (0.0%) | 10/10 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/10 (0.0%) | 0/10 (0.0%) |
| LLM calls (mean) | 1.1 | 2 |
| total ms p50 | 5827 | 7454 |
| total ms p95 | 7984 | 9470 |

#### subordinateClauseOnly

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 8 | 8 |
| kind (exact, CSR only) | n/a | 7/8 (87.5%) |
| kind (coarse: main clause vs not) | 0/8 (0.0%) | 7/8 (87.5%) |
| non-clause shown as a main clause | 8/8 (100.0%) | 1/8 (12.5%) |
| undetermined | 0/8 (0.0%) | 0/8 (0.0%) |
| structure shown | 8/8 (100.0%) | 8/8 (100.0%) |
| Tree shown | 8/8 (100.0%) | 8/8 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 7/8 (87.5%) | 7/8 (87.5%) |
|   subject | 8/8 (100.0%) | 8/8 (100.0%) |
|   verb | 7/8 (87.5%) | 7/8 (87.5%) |
|   object | 1/1 (100.0%) | 1/1 (100.0%) |
|   complement | 0/1 (0.0%) | 0/1 (0.0%) |
| five-pattern applicability | 0/8 (0.0%) | 7/8 (87.5%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 0/8 (0.0%) | 7/8 (87.5%) |
| vocabulary shown | 8/8 (100.0%) | 7/8 (87.5%) |
| expressions succeeded | 8/8 (100.0%) | 8/8 (100.0%) |
| translation present | 8/8 (100.0%) | 8/8 (100.0%) |
| Reading Guide targets available | n/a | 8/8 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/8 (0.0%) | 3/8 (37.5%) |
| LLM calls (mean) | 3.63 | 3.63 |
| total ms p50 | 9466 | 8456 |
| total ms p95 | 11523 | 9617 |

#### clause+imperative

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 7 | 7 |
| kind (exact, CSR only) | n/a | 7/7 (100.0%) |
| kind (coarse: main clause vs not) | 0/7 (0.0%) | 7/7 (100.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 7/7 (100.0%) | 0/7 (0.0%) |
| structure shown | 0/7 (0.0%) | 7/7 (100.0%) |
| Tree shown | 0/7 (0.0%) | 7/7 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 0/7 (0.0%) | 6/7 (85.7%) |
|   subject | 0/7 (0.0%) | 7/7 (100.0%) |
|   verb | 0/7 (0.0%) | 7/7 (100.0%) |
|   object | 1/7 (14.3%) | 7/7 (100.0%) |
|   complement | 0/1 (0.0%) | 0/1 (0.0%) |
| five-pattern applicability | 7/7 (100.0%) | 7/7 (100.0%) |
| imperative: implied subject shown | 0/7 (0.0%) | 7/7 (100.0%) |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 0/7 (0.0%) | 6/7 (85.7%) |
| vocabulary shown | 0/7 (0.0%) | 7/7 (100.0%) |
| expressions succeeded | 0/7 (0.0%) | 7/7 (100.0%) |
| translation present | 7/7 (100.0%) | 7/7 (100.0%) |
| Reading Guide targets available | 0/7 (0.0%) | 7/7 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/7 (0.0%) | 0/7 (0.0%) |
| LLM calls (mean) | 1.29 | 2.29 |
| total ms p50 | 6693 | 7280 |
| total ms p95 | 7433 | 8784 |

#### clause+multi

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 5 | 5 |
| kind (exact, CSR only) | n/a | 5/5 (100.0%) |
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
| multiple sentences detected | 0/5 (0.0%) | 4/5 (80.0%) |
| ideal display (kind+head+internal+pattern) | 5/5 (100.0%) | 5/5 (100.0%) |
| vocabulary shown | 5/5 (100.0%) | 5/5 (100.0%) |
| expressions succeeded | 5/5 (100.0%) | 5/5 (100.0%) |
| translation present | 5/5 (100.0%) | 5/5 (100.0%) |
| Reading Guide targets available | n/a | 5/5 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/5 (0.0%) | 4/5 (80.0%) |
| LLM calls (mean) | 3 | 3 |
| total ms p50 | 11583 | 12441 |
| total ms p95 | 15413 | 15079 |

#### fragment

| metric | Phase 2A | Phase 2B |
|---|---|---|
| cases | 5 | 5 |
| kind (exact, CSR only) | n/a | 5/5 (100.0%) |
| kind (coarse: main clause vs not) | 4/5 (80.0%) | 5/5 (100.0%) |
| non-clause shown as a main clause | n/a | n/a |
| undetermined | 1/5 (20.0%) | 0/5 (0.0%) |
| structure shown | 4/5 (80.0%) | 5/5 (100.0%) |
| Tree shown | 4/5 (80.0%) | 5/5 (100.0%) |
| phrase head word | n/a | n/a |
| internal elements (all) | 3/5 (60.0%) | 5/5 (100.0%) |
|   subject | 4/5 (80.0%) | 5/5 (100.0%) |
|   verb | 4/5 (80.0%) | 5/5 (100.0%) |
|   object | 1/1 (100.0%) | 1/1 (100.0%) |
|   complement | 0/1 (0.0%) | 1/1 (100.0%) |
| five-pattern applicability | 1/2 (50.0%) | 2/2 (100.0%) |
| imperative: implied subject shown | n/a | n/a |
| multiple sentences detected | n/a | n/a |
| ideal display (kind+head+internal+pattern) | 3/5 (60.0%) | 5/5 (100.0%) |
| vocabulary shown | 4/5 (80.0%) | 5/5 (100.0%) |
| expressions succeeded | 4/5 (80.0%) | 5/5 (100.0%) |
| translation present | 5/5 (100.0%) | 5/5 (100.0%) |
| Reading Guide targets available | 0/1 (0.0%) | 5/5 (100.0%) |
| Basic Skeleton / Tree mismatch (cases) | 0 | 0 |
| reliability low | 0/5 (0.0%) | 5/5 (100.0%) |
| LLM calls (mean) | 2.6 | 2.6 |
| total ms p50 | 8098 | 8203 |
| total ms p95 | 9202 | 10533 |

### confusion (gold kind → displayed kind)

```
Phase 2A: {
 "nounPhrase": {
  "nonClausal(unspecified)": 16
 },
 "prepPhrase": {
  "nonClausal(unspecified)": 5
 },
 "nonFinitePhrase": {
  "nonClausal(unspecified)": 1,
  "undetermined(core-incomplete)": 9
 },
 "subordinateClauseOnly": {
  "clause(main)": 8
 },
 "clause+imperative": {
  "undetermined(core-incomplete)": 7
 },
 "clause": {
  "clause(main)": 5
 },
 "fragment": {
  "clause(main)": 4,
  "undetermined(core-incomplete)": 1
 }
}
Phase 2B: {
 "clause": {
  "clause": 154,
  "analysis-error": 1,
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
  "subordinateClauseOnly": 7,
  "clause": 1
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

improved 42, regressed 1 (tags from the provisional gold: "ideal display" for Phase 2B metrics, score.ts correctDisplay for complete sentences)

| case | gold kind | tag | Phase 2A | Phase 2B |
|---|---|---|---|---|
| d20-internal-np-coordination | clause | REGRESSED | skeleton S=The estimate V=depends [SV] | {} |
| d23-whereas | clause | changed | skeleton S=optical indices V=saturated O=radar coherence preserved sensitivity [SVO] | {"kindLabel":null,"clause":null,"phrase":null,"notices":[]} |
| bh03-copula-svc | clause | changed | skeleton S=The intersection V=is C=congested [SVC] | 完全な文（主節あり）; S=The intersection V=is C=congested 型=SVC |
| title-target | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=regression |
| title-np-colon | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=learning |
| title-pp | prepPhrase | IMPROVED | no-main-predicate | 前置詞句（主節の述語なし）; 中心語=quantification |
| title-gerund | nonFinitePhrase | changed | no-main-predicate | 名詞句（主節の述語なし）; 中心語=severity |
| heading-numbered | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Preprocessing |
| heading-results | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Results |
| heading-study-area | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=area |
| caption-np-derived | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Comparison |
| caption-np-table | nounPhrase | changed | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Table |
| np-comparison | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=comparison |
| np-effect | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=effect |
| pp-contrast | prepPhrase | IMPROVED | no-main-predicate | 前置詞句（主節の述語なし）; 中心語=contrast |
| pp-each | prepPhrase | IMPROVED | no-main-predicate | 前置詞句（主節の述語なし）; 中心語=each |
| inf-evaluate | nonFinitePhrase | IMPROVED | core-failure | 不定詞句（定形動詞なし・主節なし）; S=- V=evaluate O=the robustness of the proposed method under varying cloud cover 型=該当なし（定形動詞がないため） |
| inf-reduce | nonFinitePhrase | IMPROVED | core-failure | 不定詞句（定形動詞なし・主節なし）; S=- V=reduce O=the computational cost of the attention layers 型=該当なし（定形動詞がないため） |
| part-using | nonFinitePhrase | IMPROVED | core-failure | 分詞句（定形動詞なし・主節なし）; S=- V=Using O=a convolutional neural network trained on labeled samples 型=該当なし（定形動詞がないため） |
| part-based | nonFinitePhrase | IMPROVED | core-failure | 分詞句（定形動詞なし・主節なし）; S=- V=Based 型=該当なし（定形動詞がないため） |
| sub-although | subordinateClauseOnly | IMPROVED | skeleton S=the model V=was trained [SV] | 従属節のみ（主節なし）; S=the model V=was trained 型=該当なし（主節がないため） |
| sub-because | subordinateClauseOnly | IMPROVED | skeleton S=the reflectance values V=were not atmospherically corrected [SV] | 従属節のみ（主節なし）; S=the reflectance values V=were not atmospherically corrected 型=該当なし（主節がないため） |
| sub-relative | subordinateClauseOnly | IMPROVED | skeleton S=which V=was subsequently used [SV] | 関係節のみ（主節なし）; S=which V=was subsequently used 型=該当なし（主節がないため） |
| imp-note | clause+imp | IMPROVED | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=Note O=that the threshold must be tuned for each sensor 型=SVO（主語 you の省略・参考） |
| imp-let | clause+imp | changed | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=Let O=x 型=SVO（主語 you の省略・参考） |
| imp-see | clause+imp | IMPROVED | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=See O=Appendix B 型=SVO（主語 you の省略・参考） |
| partial-of | fragment | IMPROVED | skeleton S=of the proposed approach V=was evaluated [SV] | 文の一部（選択範囲の外に続きがある可能性）; S=（未確定） V=was evaluated 型=該当なし（主語を確定できないため） |
| p2a-eq-complement-mid | clause | changed | skeleton S=The objective function V=becomes C=[式 (9)] after normalization [SVC] | 完全な文（主節あり）; S=The objective function V=becomes C=[式 (9)] after normalization 型=SVC |
| p2a-eq-appositive-1 | clause | changed | skeleton S=The loss function V=is minimized [SV] | 完全な文（主節あり）; S=The loss function V=is minimized 型=SV |
| p2b-title-np-of | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=framework |
| p2b-title-colon | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=retrieval |
| p2b-title-and | nounPhrase | changed | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Uncertainty |
| p2b-heading-intro | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Introduction |
| p2b-heading-related | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Work |
| p2b-caption-fig | nounPhrase | changed | no-main-predicate | 名詞句（主節の述語なし）; 中心語=Figure |
| p2b-np-relationship | nounPhrase | IMPROVED | no-main-predicate | 名詞句（主節の述語なし）; 中心語=relationship |
| p2b-pp-under | prepPhrase | IMPROVED | no-main-predicate | 前置詞句（主節の述語なし）; 中心語=conditions |
| p2b-pp-addition | prepPhrase | IMPROVED | no-main-predicate | 前置詞句（主節の述語なし）; 中心語=addition |
| p2b-inf-address | nonFinitePhrase | IMPROVED | core-failure | 不定詞句（定形動詞なし・主節なし）; S=- V=address O=this limitation 型=該当なし（定形動詞がないため） |
| p2b-inf-quantify | nonFinitePhrase | IMPROVED | core-failure | 不定詞句（定形動詞なし・主節なし）; S=- V=quantify O=the uncertainty of the retrieved parameters 型=該当なし（定形動詞がないため） |
| p2b-part-considering | nonFinitePhrase | IMPROVED | core-failure | 分詞句（定形動詞なし・主節なし）; S=- V=Considering O=the limited number of labeled samples 型=該当なし（定形動詞がないため） |
| p2b-part-compared | nonFinitePhrase | IMPROVED | core-failure | 分詞句（定形動詞なし・主節なし）; S=- V=Compared 型=該当なし（定形動詞がないため） |
| p2b-gerund-title | nonFinitePhrase | IMPROVED | core-failure | 分詞句（定形動詞なし・主節なし）; S=- V=Improving O=the robustness of semantic segmentation under domain shift 型=該当なし（定形動詞がないため） |
| p2b-sub-if | subordinateClauseOnly | IMPROVED | skeleton S=the cloud fraction V=exceeds O=30 % [SVO] | 従属節のみ（主節なし）; S=the cloud fraction V=exceeds O=30 % 型=該当なし（主節がないため） |
| p2b-sub-since | subordinateClauseOnly | IMPROVED | skeleton S=the sensor V=was recalibrated [SV] | 従属節のみ（主節なし）; S=the sensor V=was recalibrated 型=該当なし（主節がないため） |
| p2b-rel-where | subordinateClauseOnly | IMPROVED | skeleton S=the reflectance V=is normalized [SV] | 関係節のみ（主節なし）; S=the reflectance V=is normalized 型=該当なし（主節がないため） |
| p2b-rel-that | subordinateClauseOnly | IMPROVED | skeleton S=that V=were collected [SV] | 関係節のみ（主節なし）; S=that V=were collected 型=該当なし（主節がないため） |
| p2b-imp-consider | clause+imp | IMPROVED | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=Consider O=a set of N observations drawn from a Gaussian distribution 型=SVO（主語 you の省略・参考） |
| p2b-imp-assume | clause+imp | IMPROVED | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=Assume O=that the noise is independent of the signal 型=SVO（主語 you の省略・参考） |
| p2b-imp-refer | clause+imp | IMPROVED | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=Refer 型=SV（主語 you の省略・参考） |
| p2b-imp-recall | clause+imp | IMPROVED | core-failure | 命令文（主語 you の省略）; S=（主語 you の省略） V=Recall O=that the loss function is convex 型=SVO（主語 you の省略・参考） |
| p2b-partial-start | fragment | IMPROVED | core-failure | 文の一部（選択範囲の外に続きがある可能性）; S=（なし：選択範囲の外にある可能性） V=was C=significantly higher than that of the control group 型=該当なし（主語を確定できないため） |
| p2b-full-there | clause | changed | skeleton S=three main sources of error V=are [SV] | 完全な文（主節あり）; S=three main sources of error V=are 型=SV |

## 4. Normalization and raw parser output

identical analysis text: 207; of those, raw Stanza output differs: 0 (must be 0)
analysis text differs: 1 d20-internal-np-coordination

## 5. Phase 2B: fabricated / leaks / highlight mismatches / source loss / Skeleton–Tree mismatches

(none)
