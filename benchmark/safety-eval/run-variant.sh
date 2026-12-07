#!/usr/bin/env bash
# usage: run-variant.sh <variant> <srcRoot> <outDir>
set -u
V=$1; SRC=$2; OUT=$3
mkdir -p "$OUT"; rm -f "$OUT/.stop"
node --no-warnings benchmark/safety-eval/sample-resources.ts --out "$OUT/resources.csv" --stop "$OUT/.stop" --interval 3 &
SAMPLER=$!
date -u +%FT%TZ > "$OUT/started.txt"
node --no-warnings benchmark/safety-eval/run.ts --variant "$V" --src "$SRC" --set all --out "$OUT/all.r0.jsonl" > "$OUT/all.r0.log" 2>&1
# Phase 2A additions (separate file, so the 146-case metrics stay comparable with Phase 0/1)
node --no-warnings benchmark/safety-eval/run.ts --variant "$V" --src "$SRC" --set phase2a --out "$OUT/phase2a.r0.jsonl" > "$OUT/phase2a.r0.log" 2>&1
# Phase 2B additions (non-complete inputs; separate file)
node --no-warnings benchmark/safety-eval/run.ts --variant "$V" --src "$SRC" --set phase2b --out "$OUT/phase2b.r0.jsonl" > "$OUT/phase2b.r0.log" 2>&1
for r in 1 2 3 4; do
  node --no-warnings benchmark/safety-eval/run.ts --variant "$V" --src "$SRC" --set known --repeat $r --out "$OUT/known.r$r.jsonl" > "$OUT/known.r$r.log" 2>&1
done
touch "$OUT/.stop"; wait $SAMPLER; rm -f "$OUT/.stop"
date -u +%FT%TZ > "$OUT/finished.txt"
