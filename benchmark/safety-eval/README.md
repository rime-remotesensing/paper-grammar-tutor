# Safety evaluation (Phase 0 baseline / Phase 1)

Development-branch evaluation assets for the English-analysis safety work. Product code and
its unit tests live on `main`; this directory (research/evaluation tooling, gold candidates,
recorded baselines) lives on `develop`, per the repository's branch policy.

## What is measured, and what is NOT

| Family | Source of truth | Status |
|---|---|---|
| Fabricated / ungrounded / placeholder-leak displayed elements | gold-free checks on every displayed element | measured |
| Wrong-role elements, correct-display rate, undetermined rate, false rejection, non-clausal-as-complete | `cases.ts` (48 candidates) + existing 96-sentence repo gold | measured, **provisional** |
| Complete-sentence Basic Skeleton accuracy | same gold | measured, **provisional** |
| Existing Tree metrics (`metrics.ts evaluateTree`) | 96-sentence gold attachments | measured only where analysis text == raw text |
| Parser accuracy (LAS/UAS) | — | **not measured** (no gold dependency trees) |
| Converter-only accuracy (gold tree in) | — | **not measured** (no gold dependency trees) |
| Parser-vs-converter attribution per case | heuristic `triage` label | heuristic only |
| LLM-explanation / structure consistency, translation quality | — | **not measured** in Phase 0/1 |
| LLM call count, latency per stage, container CPU/RAM, whole-GPU VRAM | runner instrumentation + `sample-resources.ts` | measured |

### Gold provenance

- `cases.ts`: 48 constructed academic-style sentences + 1 user-reported paper title.
  Annotation status `provisional-ai-single`: one AI annotator (Claude), written from grammar
  alone without looking at model output; **no human verification, no agreement figures**.
  All cases are `development`; no holdout exists yet. Future holdout items must come from
  papers that contribute nothing to the development split.
- 96-sentence corpus (`../generalization/dataset.ts`, `blindHoldoutV2.ts`): existing gold; its
  independence was not re-audited, and its schema requires non-null S/V (clausal-only).

### Parity is change detection, not accuracy

`regenerate-stanza-artifacts.ts` rebuilds the 96-sentence raw Stanza artifacts from the
running service (`default` package, Stanza 1.14.0), each file carrying a `generatedBy`
identity header. The parity test and the corpus "hard gates" compare implementations on these
parses; passing them says nothing about linguistic correctness.

## Files

- `cases.ts` — candidate set and gold schema (supports implied subjects, truncated subjects,
  discontinuous / alternative verb readings, `notApplicable` pattern).
- `run.ts` + `adapters/{baseline,phase1}.ts` — run a source tree the way the UI does and record
  what the user would see, every LLM call, every Stanza call, and parser internals.
- `run-variant.sh` — full run (all cases once + known failures 4 more times) with resource sampling.
- `score.ts` — metrics per run; `compare.ts` — baseline vs phase1 Markdown report.
- `grounding-false-rejection-check.ts` — deterministic probe of the grounding invariants.
- `../baselines/phase0-safety-2026-12-05/` — recorded outputs.
- Phase 2A: `cases-phase2a.ts` (30 added cases, `--set phase2a` / `all+phase2a`),
  `adapters/phase2a.ts`, `adapters/surfaces.ts` (highlight / vocabulary / expression surfaces),
  `compare-phase2a.ts` (Phase 1 vs Phase 2A report), `projection-trace.ts` (per-stage normalization
  trace + Stanza parse), `math-representation-probe.ts` (equation representation probe).
  `rerender-skeleton-display.ts` (re-renders subject head / V of recorded runs, no LLM call).
  Report: `PHASE2A-REPORT.md`; records: `../baselines/phase2a-2026-12-06/`.
- Phase 2B: `cases-phase2b.ts` (32 added non-complete / control cases, `--set phase2b` /
  `all+phase2a+phase2b`, plus input-kind gold for 30 existing candidates), `adapters/phase2b.ts`
  (mirrors the CSR-driven panel), `score-phase2b.ts` (input-kind / phrase / non-finite /
  imperative / multi-sentence metrics), `compare-phase2b.ts` (Phase 2A-final vs Phase 2B report);
  `grounding-false-rejection-check.ts --with-phase2b` additionally checks the CSR projection, the
  displayed Tree, Skeleton–Tree consistency and every CSR element position.
  `rebuild-syntax-display.ts` (no-LLM rebuild of CSR / skeleton view / Tree of recorded runs from
  the recorded Stanza output, with head-structure checks), `compare-syntax-rebuild.ts` (per-case
  comparison of two rebuilds + fidelity against the recorded display), `rerender-phrase-display.ts`
  (re-renders phrase displays of recorded runs, no Stanza/LLM call).
  Report: `PHASE2B-REPORT.md`; records: `../baselines/phase2b-2026-12-07/`.
- Phase 2C (independent syntax / LLM tracks, progressive display):
  `timeline-run.ts` (per-stage DATA timeline of the Phase 2B and Phase 2C flows with each variant's
  own functions; cold + warm; optional fault injection), `timeline-interleave.sh` (alternating
  A/B runs), `summarize-timeline.ts` (median / p95 per stage, paired differences),
  `rebuild-syntax-display.ts` now uses the product's syntax track when present
  (`REBUILD_FORCE_UNCERTAIN=1` probe), and `browser/`: `vite.measure.config.mjs` (measurement-only
  dev server: same-origin proxies for the Stanza and layout services, no browser security flag),
  `cdp.ts` (DevTools Protocol client + page helpers), `browser-timeline.ts` (RENDERED timeline in
  headless Chrome: DOM commit and next frame per area), `browser-faults.ts` (failure / race
  scenarios with faults injected by the Fetch domain), `make-test-pdf.ts` (constructed test PDFs).
  Report: `PHASE2C-REPORT.md`; records: `../baselines/phase2c-2026-12-07/`.
- Phase 3 (learning support on the parse): `cases-phase3.ts` (24 constructed sentences + the
  48-case learning-support quality set; part-of-speech / prepositional-phrase annotations are
  provisional AI, not human gold), `learning-run-cases.ts` (every case by id), `learning-run.ts`
  (headless run of a variant's own flow: every LLM call with tokens and Ollama timings, what the
  vocabulary / translation / Reading Guide areas show, internal-notation leaks, mathematics kept
  in the translation; variants phase2c / phase3 / phase3-combined), `adapters/phase3-combined.ts`
  (Phase 3D option B: one call for vocabulary + translation + Reading Guide, evaluation-only),
  `score-phase3.ts` (stage comparison: success, leaks, mathematics, language, part of speech vs
  the provisional annotation, whole-prepositional-phrase targets, tokens, timings),
  `llm-inventory.ts` (per-call-kind statistics), `learning-interleave.sh` +
  `summarize-learning-timing.ts` (Phase 2C vs Phase 3 alternating timings, cold / warm, with
  container / GPU resources), `consecutive-run.ts` (a second analysis while the first one's LLM
  work runs: discard vs cancel), `ollama-cancel-probe.ts` (does an aborted HTTP request stop the
  inference in Ollama?). Report: `PHASE3-REPORT.md`; records: `../baselines/phase3-2026-12-07/`.

## Current vs legacy evaluation (after Phase 3 integration)

Since Phase 3 was integrated, develop's `src` is the Phase 3 product code. Evaluation code is in one of
two groups. The removed product code is NOT restored for the legacy group: run it from an old commit.

| Group | Scripts / tests | Runs on |
|---|---|---|
| current | `learning-run.ts`, `consecutive-run.ts`, `rg-coverage.ts`, `xpos-check.ts`, `score-phase3.ts`, `ollama-cancel-probe.ts`, `rebuild-syntax-display.ts` (src as the first argument), `browser/*`; `tests/benchmark/generalizationDataset.test.ts` | develop as is (`--src` = this checkout's `src` or a Phase 3 worktree) |
| legacy (`--src`) | `run.ts` + `adapters/{baseline,phase1,phase2a,phase2b}.ts`, `timeline-run.ts` | any checkout; `--src` = the worktree of that variant (see the table below) |
| legacy (static `../src` import) | `../run.ts`, `../academic-relational-vocab-2.5zf.ts`, `../reading-guide-2.5zb.ts`, `../vocabulary-pos-2.5ze.ts`, `../vocabulary-pos-case-b-2.5ze.ts`, `../generalization/run.ts`; `tests/benchmark/{parseArgs,scoring}.test.ts` | only a checkout of develop at `acccaec` (its `src` is the Phase 2C code of `6e22ef9`). On current develop the two tests are skipped (they detect that `GrammarAnalyzer.ts` is absent) and the scripts do not resolve |

Reproducing a legacy benchmark (from the repository root; `<dir>` is any scratch location):

```sh
git worktree add --detach <dir> acccaec
# link or install node_modules in <dir>, then e.g.
cd <dir> && npx vitest run tests/benchmark
node --no-warnings benchmark/run.ts qwen2.5:7b-instruct --dataset development
git worktree remove <dir>
```

Checked at integration: at `acccaec` all six legacy scripts bundle with every import resolved and
`tests/benchmark` passes (3 files / 24 tests); on Phase 3 develop the same bundles fail on the removed
modules, and `vitest run` passes with the two legacy test files skipped.

`tsc -b` on develop also type-checks `benchmark/`: it reported 14 errors in evaluation scripts before
Phase 3 was integrated, and now also reports the missing modules of the legacy group above. The
product checks (`tsc -b`, `vitest`, `oxlint`, `vite build` on main) are clean.

## Old-pipeline dependencies (after Phase 3)

Phase 3 removed the Qwen syntax chain from the product (`GrammarAnalyzer.ts`, the focused repair /
verification services, `predicateStructureService.ts`, `readingSupportOrchestrator.ts`,
`whereClauseRelocation.ts`, `analyzeSentenceWithSyntaxAuthority.ts`, `grammarTrack.ts`, ...).
Evaluation code that needs them keeps working as follows:

| Script | How it reaches the product code | Needs | How to run |
|---|---|---|---|
| `../run.ts`, `../academic-relational-vocab-2.5zf.ts`, `../reading-guide-2.5zb.ts`, `../vocabulary-pos-2.5ze.ts`, `../vocabulary-pos-case-b-2.5ze.ts` | static import of `../src` | `GrammarAnalyzer.ts` | from a develop checkout whose `src` is the Phase 2C code (develop at `6e22ef9`); they break if develop's `src` is replaced by Phase 3 |
| `../generalization/run.ts` | static import of `../../src` | the Qwen chain + legacy structure services | as above |
| `run.ts` + `adapters/{baseline,phase1,phase2a,phase2b}.ts` | dynamic import from `--src` | the variant's own modules | `--src` = the worktree / checkout of that variant (e.g. `pgt-wt-phase2b/src`) |
| `timeline-run.ts` (phase2b / phase2c) | dynamic, `--src` | `analyzeSentenceWithSyntaxAuthority.ts`, legacy services (required modules) | `--src` = Phase 2B / 2C source; for Phase 3 use `learning-run.ts` |
| `learning-run.ts`, `consecutive-run.ts`, `rg-coverage.ts` | dynamic, `--src` | legacy modules optional | work with Phase 2C and Phase 3 sources |

## Asset policy (Phase 1 close-out)

| Path | Commit to develop? | Notes |
|---|---|---|
| `benchmark/safety-eval/*.ts, *.sh, *.md` | yes | tooling + docs; no absolute paths (worktree paths are passed as arguments / env vars) |
| `../baselines/phase0-safety-2026-12-05/{baseline,phase1,phase1-final,interleave}/` | yes | raw run records (JSONL), resource CSV, logs — the evidence behind every reported number; `srcRoot` holds a portable id (`baseline/src`, `phase1/src`) |
| `../baselines/phase0-safety-2026-12-05/final/`, `rescored/`, `*-score.json`, `comparison*.md` | yes (small) | derived; reproducible with `score.ts` / `compare.ts` |
| `../baselines/phase0-safety-2026-12-05/stanza-raw/` | yes | regenerated 96-sentence parses with identity header (needed for parity/gates; reproducible only with the same Stanza model) |
| `../baselines/phase0-safety-2026-12-05/smoke/` | optional | 2-case harness smoke test; can be deleted |
| `../baselines/phase2a-2026-12-06/{phase1-latest,phase2a,phase2a-head-fix,phase2a-surrogate-only,interleave}/` | yes | Phase 2A raw run records; `srcRoot` = `phase1/src` / `phase2a/src` |
| `../baselines/phase2a-2026-12-06/{before,after}/`, `*.json`, `COMPARISON*.md` | yes (small) | traces, probe output, scores, comparison reports |
| `../baselines/phase2b-2026-12-07/{phase2a-final,phase2b,phase2b-postfix-reruns,phase2b-final,phase2b-final-csr2,pp-readingguide-rerun,d20-reruns,interleave,rebuild}/` | yes | Phase 2B raw run records; `srcRoot` = `phase2a/src` / `phase2b/src`; `phase2b-final-csr2` = phrase displays re-rendered (no LLM); `rebuild/` = deterministic rebuilds (`prefix-code.json` = final code with the post-evaluation edits reversed, built from a scratch copy) |
| `../baselines/phase2b-2026-12-07/*.json`, `COMPARISON*.md` | yes (small) | scores, grounding probe, comparison reports |
| `../baselines/phase2c-2026-12-07/{rebuild,timeline,browser}/` | yes (small) | Phase 2C rebuilds, data / rendered timelines, browser fault results, summaries |
| `../baselines/phase3-2026-12-07/{learning,rebuild,timing,cancel,browser}/` | yes | Phase 3 stage runs (quality set), syntax rebuild, alternating timings + resources, cancellation probes, browser results; `srcId` = `phase2c/src`, or a stage snapshot id (`p3a/src` … `p3final/src`: copies of the Phase 3 worktree `src` taken after each stage, kept outside the repository) |
| `../results/generalization/*` | no (gitignored) | working copies of `stanza-raw/` read by the tests |

Records never store API keys or credentials (none are used: all services are local). Source
texts are constructed except one user-reported title (bibliographic source/license unverified).
The 96-sentence corpus texts come from the existing repository dataset.
