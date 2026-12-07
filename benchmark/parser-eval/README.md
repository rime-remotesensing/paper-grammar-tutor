# Phase 4 — parser comparison (evaluation only)

Compares Stanza 1.14.0 configurations on Paper Grammar Tutor's own inputs. Nothing here is product
code; the product is never modified. Report: `PHASE4-REPORT.md`. Criteria fixed before the first
model run: `CRITERIA.md` (+ sha256 in `FIXED.txt`). Records: `../baselines/phase4-2026-12-08/`.

| File | Purpose |
|---|---|
| `setup-env.sh` | provisions models / transformers / HF cache into a data directory (run in a throw-away container of the product stanza image) |
| `stanza_compare_service.py` | evaluation service: `/analyze` (product token format + constituency tree), `/ssplit`, `/pretok` |
| `service.sh` | start / stop one comparison container (`pgt-p4-<cfg>-<dev>`, ports 8021-8025, cuda +10) |
| `cases-phase4.ts` | 57 new held-out sentences + 5 known issues, provisional AI gold |
| `build-inputs.ts` | all cases -> product projection -> distinct analysis texts (`inputs.json`) |
| `run-parse.ts` | parses every distinct text with one service (raw records) |
| `score-raw.ts` | raw dependency / constituency scores, A vs C dependency identity, raw changes vs A |
| `ud-score.ts` | UAS / LAS / UPOS on a UD treebank with gold words; tokenizer F1 |
| `csr-compare.ts`, `csr-diff.ts` | raw output -> unchanged Phase 3 product code -> what the user sees; differences vs A, S/O/C vs gold |
| `const-analysis.ts` | constituency vs dependency agreement on all inputs, mathematics placeholders, displayed O/C as constituents |
| `measure.sh`, `burst.ts`, `summarize-measure.ts` | cold start, warm latency, burst, CPU / RAM / VRAM, disk |
| `coexist.ts` | Qwen (Ollama) inference time / CPU offload and PaddleOCR with a parser loaded / under load |

## Reproduction

Paths are placeholders: `<data>` is a directory on the work drive (models ~0.8 GB + HF cache 3.0 GB
+ transformers 0.3 GB), `<phase4-src>` the product `src` of the Phase 4 worktree (= main after Phase 3).

```sh
# 1. environment (once): copy the production image's models, then download the rest
docker cp paper-grammar-tutor-stanza-syntax-1:/root/stanza_resources <data>/stanza_resources
docker run --rm -v <data>:/data -v <this dir>:/eval:ro -e TMPDIR=/data/tmp \
  paper-grammar-tutor-stanza-syntax:latest sh /eval/setup-env.sh
# 2. inputs
node --no-warnings benchmark/parser-eval/build-inputs.ts --src <phase4-src> --out <rec>/inputs.json
# 3. raw parses, one condition at a time (A must equal production apart from xpos)
DATA=<data> sh benchmark/parser-eval/service.sh start A cpu
node --no-warnings benchmark/parser-eval/run-parse.ts --base http://127.0.0.1:8021 --inputs <rec>/inputs.json --out <rec>/raw/A-cpu.jsonl --ssplit
sh benchmark/parser-eval/service.sh stop A cpu            # repeat for B (8022), C (8023), D (8024), Bt (8025)
# 4. scores
node --no-warnings benchmark/parser-eval/score-raw.ts --dir <rec> --out <rec>/score-raw.json
node --no-warnings benchmark/parser-eval/ud-score.ts --base <service> --conllu <UD_English-GUM test> --label A --out <rec>/ud/gum-test-A.json --tokenize
node --no-warnings benchmark/parser-eval/csr-compare.ts --src <phase4-src> --dir <rec> --conds A,B,Bt --out <rec>/csr.json
node --no-warnings benchmark/parser-eval/csr-diff.ts --csr <rec>/csr.json --out <rec>/csr-diff-B.json --vs B
node --no-warnings benchmark/parser-eval/const-analysis.ts --dir <rec> --out <rec>/const-analysis.json
# 5. resources (nothing else of Phase 4 running), then co-existence
DATA=<data> bash benchmark/parser-eval/measure.sh B cpu <rec>/inputs.json <rec>/measure
node --no-warnings benchmark/parser-eval/summarize-measure.ts --dir <rec>/measure --data <data> --out <rec>/measure/summary.json
node --no-warnings benchmark/parser-eval/coexist.ts --ollama http://127.0.0.1:11434 --paddle http://127.0.0.1:8008 --png <data>/ocr-page.png --label baseline --out <rec>/coexist/baseline.json
```

The UD treebanks (CC BY-NC-SA 4.0 for GUM, CC BY-SA 4.0 for EWT) are downloaded to `<data>/ud`
from the UniversalDependencies GitHub repositories and are NOT stored with these assets; only scores
are. The comparison containers are removed after each run; the product containers are only read
(`/analyze`, `/api/generate`, `/ocr/page`, `/health`), never stopped or recreated.
