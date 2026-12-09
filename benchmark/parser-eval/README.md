# Syntax parser evaluation (Phase 4, adopted parser)

Phase 4 compared Stanza 1.14.0 configurations and adopted **Bt** (the `accurate-dep` electra-large
model, CPU), which the product's `stanza-syntax` service runs. Report: `PHASE4-REPORT.md`; criteria
fixed before the first model run: `CRITERIA.md` (+ sha256 in `FIXED.txt`). The comparison service,
the other configurations and their records were removed; the records of the adopted parser are in
`../baselines/phase4-2026-12-08/` (`inputs.json`, `raw/Bt-cpu.jsonl`, `ud/*-Bt.json`,
`measure/Bt-cpu.*`, `coexist/Bt-cpu-load.json`; `raw/prod-8010.jsonl` is the production service).

| File | Purpose |
|---|---|
| `cases-phase4.ts` | 57 held-out sentences + 5 known issues, provisional AI gold |
| `build-inputs.ts` | every evaluation case (`../safety-eval/learning-run-cases.ts` + `cases-phase4.ts`) -> product projection of `--src` -> distinct analysis texts (`inputs.json`) |
| `run-parse.ts` | parses every distinct text with a service (`/analyze`) into raw records |
| `ud-score.ts` | UAS / LAS / UPOS on a UD treebank; with `--tokenize` (the product service) tokenizer included |
| `burst.ts` | consecutive analysis: n requests back to back, total and per-request median / p95 |

These records feed the CSR / Structure Tree evaluation in `../phase5-eval/`. Commands: `../README.md`.
