# Phase 5 evaluation — CSR / Structure Tree rework and the Bt parser

Conditions (see `CRITERIA.md`): A0 / B0 = current model A / candidate Bt with the conversion of
main `df3a938`; A1 / B1 = the same parsers with the Phase 5 conversion (`phase5/csr-tree`).
Results and judgements: `PHASE5-REPORT.md`; records: `../baselines/phase5-2026-12-08/`.

| file | purpose |
|---|---|
| `cases-phase5-heldout.ts` | 40 new held-out sentences + provisional (AI) gold, fixed before any change (`FIXED.txt`) |
| `CRITERIA.md` | conditions, measures, adoption rules (fixed with the held-out set) |
| `display-eval.ts` | one condition: recorded / live parse -> product code of `--src` -> skeleton, Tree, vocabulary, Reading Guide targets + mechanical checks |
| `compare.ts` | facet-by-facet differences of two conditions, skeleton changes listed for judgement |
| `score-heldout.ts` | held-out scores against the provisional gold |
| `service.sh` | the PRODUCT syntax service (`services/stanza_syntax`) of a worktree in a throw-away container of the stanza image, model `default` or `accurate-dep` (ports 8041 / 8042); also runs its pytest |
| `vite.measure.config.mjs` | measurement-only dev server: a worktree's app against one of those services, with the parser model the app expects |

## Reproduction (from the root of this worktree; F: paths of the machine are examples)

```sh
B=benchmark/baselines/phase5-2026-12-08; R=benchmark/baselines/phase4-2026-12-08/raw
# development set (Phase 4 inputs; parses recorded in Phase 4)
for P in A Bt; do
  node --no-warnings benchmark/phase5-eval/display-eval.ts --src <main worktree>/src    --parser $P --raw $R/$P-cpu.jsonl --cases $B/dev-cases.json --out $B/dev-${P}0.json
  node --no-warnings benchmark/phase5-eval/display-eval.ts --src <phase5 worktree>/src  --parser $P --raw $R/$P-cpu.jsonl --cases $B/dev-cases.json --out $B/dev-${P}1.json
done   # (the files are named A0/A1/B0/B1: Bt -> B)
node --no-warnings benchmark/phase5-eval/compare.ts --a $B/dev-A0.json --b $B/dev-A1.json --out $B/diff-A0-A1.json
# held-out set: parse once per parser with the product service, then every condition from the records
SRC=<phase5 worktree> DATA=<data dir of Phase 4> sh benchmark/phase5-eval/service.sh start default        # 8041 = A
SRC=<phase5 worktree> DATA=<data dir of Phase 4> sh benchmark/phase5-eval/service.sh start accurate-dep   # 8042 = Bt
node --no-warnings benchmark/phase5-eval/display-eval.ts --src <phase5>/src --parser A --raw $B/heldout-raw-A.jsonl \
  --live http://127.0.0.1:8041 --live-out $B/heldout-raw-A.jsonl --cases $B/heldout-cases.json --out $B/heldout-A1.json
node --no-warnings benchmark/phase5-eval/score-heldout.ts --runs A0=$B/heldout-A0.json,B0=$B/heldout-B0.json,A1=$B/heldout-A1.json,B1=$B/heldout-B1.json --out $B/heldout-score.json
# service tests of the product code, per model
SRC=<phase5 worktree> DATA=<data dir> sh benchmark/phase5-eval/service.sh test accurate-dep
# browser timeline (A1 vs B1): two measurement servers, then safety-eval/browser/browser-timeline.ts --a :5185 --b :5186
PGT_ROOT=<phase5> PGT_PORT=5185 PGT_SCRATCH=<scratch> PGT_STANZA_TARGET=http://127.0.0.1:8041 PGT_STANZA_MODEL=default npx vite --config benchmark/phase5-eval/vite.measure.config.mjs
```

The data directory (models, transformers, HF cache) is the Phase 4 one (`parser-eval/setup-env.sh`),
mounted read-only. Nothing of it is in the repository.

## Product image check on a machine whose Docker data is on the work drive

Not run on the Phase 5 machine (Docker Desktop's data disk is on drive C; the build was not run there
by decision). From the root of a
checkout of `phase5/csr-tree` (bash; the product stack can stay as it is — these use their own names):

```sh
# 1. build both images from the product Dockerfile (official downloads, checksums verified in the build)
docker build -f docker/stanza-syntax/Dockerfile --build-arg STANZA_MODELS=default -t pgt-stanza:p5-default .
docker build -f docker/stanza-syntax/Dockerfile --build-arg STANZA_MODELS=default,accurate-dep -t pgt-stanza:p5-bt .
# 2. offline start + health, CPU (no network at all); expect "status": "ok", "model": ...
for m in default accurate-dep; do
  img=pgt-stanza:p5-bt; [ $m = default ] && img=pgt-stanza:p5-default
  docker run -d --name p5-$m --network none -e PGT_STANZA_MODEL=$m $img
done
sleep 60
for m in default accurate-dep; do docker exec p5-$m python -c "import json,urllib.request as u; print(json.load(u.urlopen('http://127.0.0.1:8010/health')))"; done
docker exec p5-accurate-dep python -c "import json,urllib.request as u; r=u.Request('http://127.0.0.1:8010/analyze', json.dumps({'text':'It works.'}).encode(), {'content-type':'application/json'}); print(json.load(u.urlopen(r))['parser'])"
# 3. the Bt image can also run the current model (fall-back by configuration)
docker run -d --name p5-bt-as-default --network none -e PGT_STANZA_MODEL=default pgt-stanza:p5-bt
# 4. service tests inside the built images
docker run --rm --network none -e PGT_STANZA_MODEL=accurate-dep -v "$PWD/services/stanza_syntax/tests:/app/tests:ro" pgt-stanza:p5-bt python -m pytest -q -p no:cacheprovider /app/tests
docker run --rm --network none -e PGT_STANZA_MODEL=default -v "$PWD/services/stanza_syntax/tests:/app/tests:ro" pgt-stanza:p5-default python -m pytest -q -p no:cacheprovider /app/tests
docker rm -f p5-default p5-accurate-dep p5-bt-as-default
# 5. the whole app (Bt is the default of compose / .env.example; frontend and service take the same
#    PGT_STANZA_MODEL). Recreates the app's own web and stanza-syntax containers on the standard ports.
docker compose up -d --build stanza-syntax web          # or: powershell -File scripts/start.ps1 (checks the model too)
docker compose ps                                        # stanza-syntax healthy (start period 60 s), web healthy
curl -s http://127.0.0.1:8010/health                     # "model": "accurate-dep"
#    browser http://127.0.0.1:5173. Fall-back to the previous model (same image, both models baked in):
PGT_STANZA_MODEL=default docker compose up -d --build stanza-syntax web
```
