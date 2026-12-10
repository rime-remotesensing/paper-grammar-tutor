# CSR / Structure Tree evaluation (Phase 5, adopted conversion)

Phase 5 rebuilt the CSR and the Structure Tree and adopted the Bt parser (`accurate-dep`); the final
check after the phrase-internal structure fix is condition **B2**. Results and judgements:
`PHASE5-REPORT.md` (criteria fixed with the held-out set: `CRITERIA.md`, `FIXED.txt`; known
limitations: `KNOWN-LIMITATIONS.md`). Records of the adopted conversion are in
`../baselines/phase5-2026-12-08/`: `dev-cases.json` / `heldout-cases.json` (the case sets),
`dev-B1.json` / `heldout-B1.json` and `final-check/dev-B2.json` / `final-check/heldout-B2.json` (what the
user sees), `heldout-raw-Bt.jsonl` (parses), `heldout-score.json`, the attachment checks and the
product image checks of `final-check/`. Conditions of the previous model and conversion were removed.

| file | purpose |
|---|---|
| `cases-phase5-heldout.ts` | 40 held-out sentences + provisional (AI) gold, fixed before any change (`FIXED.txt`) |
| `display-eval.ts` | recorded or live parse -> product code of `--src` -> skeleton, Tree, vocabulary, Reading Guide targets + mechanical checks (missing / duplicated tokens, order, skeleton–Tree consistency, grounding) |
| `compare.ts` | facet-by-facet differences of two `display-eval` outputs, skeleton changes listed for judgement |
| `score-heldout.ts` | held-out scores against the provisional gold |
| `score-p4new.ts` | the same for the Phase 4 held-out cases (`../parser-eval/cases-phase4.ts`) |
| `attachment-check.ts` | parent / child check of the Tree against the dependency parse it was built from (every modifier placed under what it attaches to) |

Run against the product's `stanza-syntax` service (port 8010) with the working copy as `--src`;
commands: `../README.md`. The service's own tests run inside its image (`docs/CONTRIBUTING.md`, "テスト").
