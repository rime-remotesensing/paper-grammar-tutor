#!/usr/bin/env bash
# Phase 2C: data-timeline comparison, Phase 2B vs Phase 2C run ALTERNATELY per case (order
# flipped every case, fresh process per (case, variant); each process measures cold then warm).
# usage: A_SRC=<phase2b src> B_SRC=<phase2c src> timeline-interleave.sh <outDir> <ids> [inject]
set -u
OUT=$1; IDS=$2; INJECT=${3:-none}
: "${A_SRC:?}"; : "${B_SRC:?}"
mkdir -p "$OUT"
i=0
for id in ${IDS//,/ }; do
  if (( i % 2 == 0 )); then order="phase2b phase2c"; else order="phase2c phase2b"; fi
  for v in $order; do
    if [ "$v" = phase2b ]; then SRC=$A_SRC; else SRC=$B_SRC; fi
    node --no-warnings benchmark/safety-eval/timeline-run.ts --variant "$v" --src "$SRC" --ids "$id" --inject "$INJECT" --out "$OUT/$v.jsonl" >> "$OUT/run.log" 2>&1
  done
  i=$((i+1))
done
date -u +%FT%TZ > "$OUT/finished.txt"
