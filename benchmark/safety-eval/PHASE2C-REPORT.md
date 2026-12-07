# Phase 2C report — independent syntax / LLM tracks and progressive display

Product branch `phase2c/independent-pipeline` (from main `7c49ae4`, the adopted Phase 2B code);
evaluation assets on `phase2c/eval` (from develop `2ec262d`). Nothing committed. Baseline =
Phase 2B final (`pgt-wt-phase2b`, src identical to main).

## 1. Before (Phase 2B) — measured flow

`App.tsx handleAnalyze`:
1. `selectGrammarAnalysisProjections` (Stanza, only for display-equation sentences);
2. `analyzeSentenceWithSyntaxAuthority`, a `Promise.all` of the Qwen chain and `resolveSyntax`
   (Stanza → CSR → grounding);
3. `setResult` only after BOTH settle. Qwen failure or exception → `setResult(null)` and an error
   message: the ready CSR was thrown away;
4. `AnalysisResultPanel` mount → PredicateStructure ‖ relative-link → where-clause repair →
   ReadingGuide. The structure calls' output is not displayed, but ReadingGuide waited for them.

LLM → syntax-display couplings found:
- `coreUncertain = verification.status === 'uncertain'` (Qwen focused complement verification)
  turned the CSR pattern into 「未確定」 and added a warning;
- `relations.length > 1` (relative-link LLM) was passed to the Tree as `multipleRelations`;
- `meta.schemaValid` (Qwen) showed a warning above the whole result.

Caches: one combined promise cache (pipeline version + prompt version + model + temperature +
sentence + projection). The syntax-authority and per-service LLM caches sit below it.

State: one `result` object plus three parallel states set together. `analyzePhase` kept the
button disabled until Qwen finished.

## 2. After (Phase 2C)

- **Syntax track** (`syntaxTrack.ts`): Stanza → CSR → legacy projection → grounding
  (`resolveSyntax`, unchanged), with its own cache. Key: track version, parser version, CSR schema
  version, text, projection signature. A transient `service-unavailable` result or a throw is
  evicted. No LLM is involved.
- **Grammar track** (`grammarTrack.ts`): the unchanged Qwen chain, with its own cache. Key: track
  version, prompt version, model, temperature, text. Throws and timeouts are converted to
  `{success:false}`; failures are evicted.
- **Session** (`analysisSession.ts` reducer): per request, `syntax` and `grammar` each hold
  {status, value, error}, plus `grammarAttempt` and the learner's note. Every action carries the
  request id; stale ids and actions after `clear` are ignored inside the reducer.
- **Controller** (`analysisSessionController.ts`): `start` → projections → both tracks start
  together. `syntaxSettled` is dispatched the moment the parse is ready; `grammarSettled`
  whenever Qwen finishes or fails. Grammar retry (`runGrammarAttempt`) re-runs Qwen only (no
  Stanza).
- **Panel**:
  - Basic Skeleton, Tree and source highlight come from the syntax track (shown when it settles;
    「構文を解析中…」 before that). `coreUncertain` is false. Qwen's verification is debug-only.
  - ReadingGuide starts when syntax settles. The legacy structure calls now run AFTER it (Ollama
    serves requests one at a time, so they no longer delay a visible result), and their output is
    still not displayed.
  - Vocabulary and translation come from the grammar track, each with loading / error / 再試行.
    The schema-valid warning moved to that area.
  - The note is kept in the session (survives progressive updates, Floating remount and
    re-analysis of the same sentence).
  - The panel is keyed on the source sentence, so progressive updates never remount it.
- **App**: the button is blocked only while the syntax track is pending (「構文を解析中…」). LLM
  work never blocks a new analysis or クリア. Every clear path (new selection, クリア, new PDF,
  OCR candidate accepted) dispatches `clear` and advances the request guard.
- `analyzeSentenceWithSyntaxAuthority` is kept as a composition of the two tracks (evaluation,
  tests); its result is unchanged.

## 3. Race protection and cancellation

- Request ids: the guard plus the reducer. Grammar attempts are numbered.
- Superseded LLM requests are DISCARDED, not aborted. The provider has no cancellation, and the
  per-service caches share in-flight promises between requests for the same text. An Ollama
  generation that already started keeps running on the server until it completes and occupies the
  (serial) Ollama queue. Measured: two concurrent requests finished at 1.6 s and 3.0 s, i.e.
  served one after the other.

## 4. Results

**Syntax display regression** (no LLM; `rebuild/`).

| check | result |
|---|---|
| Phase 2B vs Phase 2C code, 208 recorded parses | 0 changes on every surface (status, CSR, core set, view, Tree, rejections, Skeleton–Tree mismatches) |
| browser, 12 cases × cold/warm | identical rendered skeleton text 24/24 |

Qwen-influence probe (`REBUILD_FORCE_UNCERTAIN=1`): if Qwen's complement verification returned
'uncertain' for every case, the Phase 2B code would change 159/208 skeleton views (the pattern
becomes 未確定); the Phase 2C code changes 0. In the recorded runs the verification was never
'uncertain', so this coupling did not show in the 208 recorded results.

**Data timeline** (`timeline/`, 30 cases alternating, ms from start; cold). Median (p95):

| | Phase 2B | Phase 2C | paired Δ median |
|---|---|---|---|
| Stanza HTTP done | 207 (276) | 216 (279) | −2 |
| CSR build + validation | < 1 | < 1 | 0 |
| **Basic Skeleton / Tree data** | 5968 (7994) | **222 (286)** | **−5601** |
| vocabulary + translation data | 5968 (7994) | 6023 (8406) | +71 |
| ReadingGuide data | 8260 (11075) | 7713 (9448) | −986 |
| all done | 8260 (11075) | 7828 (10516) | −117 |
| LLM calls / case | 3 (5); 87 total | 3 (5); 86 total | 0 |

- By group: complete sentences, skeleton 5575 → 230 and ReadingGuide 8336 → 6154; non-complete
  inputs, skeleton 5968 → 210 and ReadingGuide 7863 → 7828.
- The LLM call set is the same; the totals differ by one schema-repair retry.
- Warm (second run in the same process): every stage is ≤ 5 ms p50 in both versions. The few
  uncached legacy calls make p95 "all done" about 1.3 s in both.

**Rendered timeline** (`browser/timeline.jsonl`, headless Chrome, 12 cases alternating; ms from
the click; DOM commit / next frame). Cold median (p95):

| | Phase 2B | Phase 2C | paired Δ (painted) |
|---|---|---|---|
| **Basic Skeleton painted** | 6140 (7375) | **197 (230)** | **−5373** |
| **Tree interactive painted** | 6167 (7404) | **197 (230)** | **−5403** |
| vocabulary painted | 6167 (7404) | 5544 (7353) | −40 |
| 表現・語法 (ReadingGuide) painted | 7995 (10204) | 6848 (9662) | −837 |
| 参考訳 painted | 6140 (7375) | 5544 (7353) | −16 |
| Ollama requests | 3 (4) | 3 (4) | 0 |

- DOM commit and paint differ by about 15–20 ms.
- Warm (same tab after クリア, caches hit): about 30 ms painted for every area in both versions.
- The start of the syntax display is about 5.4 s earlier. Total completion is only slightly
  earlier (ReadingGuide about 0.8–1.0 s earlier; all-done about 0.1 s earlier). The LLM work
  itself is unchanged and is served one request at a time by Ollama.

**Failures and races** (`browser/faults-*.jsonl`, real Chrome, faults injected by the DevTools
Fetch domain; no service stopped). Phase 2C passes 17/17:
- Qwen delay (8 s): skeleton and Tree shown while vocabulary / translation are loading;
- Qwen timeout and Qwen HTTP 500: skeleton, Tree and 表現・語法 kept; only vocabulary +
  translation show an error with 再試行;
- Stanza failure: notice, while vocabulary / translation / expressions still arrive;
- ReadingGuide-only failure; translation-only missing;
- the old request's LLM released after a new analysis: never shown;
- three analyses in a row; the same sentence twice (note kept); クリア during the LLM wait;
  PDF↔Text switch during the LLM wait;
- grammar retry after a timeout: no Stanza call, Tree pin kept;
- Tree pin and note kept through progressive updates;
- PDF mode: progressive display; a new selection during the LLM wait; another PDF opened during
  the LLM wait (both cleared, nothing comes back);
- Floating availability (see below).

Phase 2B on the same scenarios:
- every Qwen failure removes the whole result. Example from `browser/qwen-timeout-both.txt`: only
  "Could not reach Ollama: Failed to fetch";
- the stale scenario cannot even start, because the button stays disabled until Qwen answers.

Unit tests: `analysisSession.test.ts` (12) and `analysisTracks.test.ts` (8) cover the same
orderings, isolations and stale cases with injected fakes.

**Floating Analysis**: not testable in headless Chrome (no Document Picture-in-Picture). By
design it renders the same `analysisWorkspace` from the same App state. On toggle the panel
remounts, its ReadingGuide is re-served from cache, and the note survives (it is in the session).
Manual check: BROWSER-VERIFICATION.md.

**Tests / build** (product worktree):
- `vitest run`: 1759 passed, 1 skipped (without the Stanza artifacts: 1741 passed, 19 skipped);
- `tsc -b`: 0 errors; `oxlint`: 0; `vite build`: OK.

## 5. Measurement method notes

- The data timeline mirrors each variant's App and panel sequence with its own modules; it is not
  the browser.
- The rendered timeline uses a measurement-only Vite server (`browser/vite.measure.config.mjs`).
  It proxies the Stanza and layout services same-origin, because those services allow only the
  :5173 origin, which the Compose web container holds. No browser security flag is disabled.
- p95 over 12–30 cases is indicative only.
