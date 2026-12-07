#!/usr/bin/env bash
# Phase 3: timing comparison Phase 2C vs Phase 3, run ALTERNATELY per case (order flipped every
# case, fresh process per (case, variant); each process measures cold then warm), with container /
# GPU resources sampled every 3 s.
# usage: A_SRC=<phase2c src> B_SRC=<phase3 src> learning-interleave.sh <outDir> <ids>
set -u
OUT=$1; IDS=$2
: "${A_SRC:?}"; : "${B_SRC:?}"
mkdir -p "$OUT"; rm -f "$OUT/.stop"
node --no-warnings benchmark/safety-eval/sample-resources.ts --out "$OUT/resources.csv" --stop "$OUT/.stop" --interval 3 &
SAMPLER=$!
date -u +%FT%TZ > "$OUT/started.txt"
i=0
for id in ${IDS//,/ }; do
  if (( i % 2 == 0 )); then order="phase2c phase3"; else order="phase3 phase2c"; fi
  for v in $order; do
    if [ "$v" = phase2c ]; then SRC=$A_SRC; else SRC=$B_SRC; fi
    echo "$(date -u +%FT%TZ) $v $id" >> "$OUT/order.log"
    node --no-warnings benchmark/safety-eval/learning-run.ts --variant "$v" --src "$SRC" --ids "$id" --warm 1 --out "$OUT/$v.jsonl" >> "$OUT/run.log" 2>&1
  done
  i=$((i+1))
done
touch "$OUT/.stop"; wait $SAMPLER; rm -f "$OUT/.stop"
date -u +%FT%TZ > "$OUT/finished.txt"
