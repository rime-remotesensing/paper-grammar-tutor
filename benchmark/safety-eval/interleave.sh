#!/usr/bin/env bash
# Supplementary speed comparison: baseline and phase1 run ALTERNATELY on the same subset in
# the same environment. Each (case, variant) is a fresh process (cold in-memory caches, as in a
# first analysis in the app). Order alternates per case (A-B, B-A, ...) so Ollama's prompt-prefix
# cache -- which can favour whichever variant runs second on the same sentence -- is balanced.
# usage: BASELINE_SRC=<path to baseline src> PHASE1_SRC=<path to phase1 src> interleave.sh <outDir> <comma-separated ids>
set -u
: "${BASELINE_SRC:?set BASELINE_SRC to the baseline worktree's src directory}"
: "${PHASE1_SRC:?set PHASE1_SRC to the phase1 worktree's src directory}"
OUT=$1; IDS=$2
mkdir -p "$OUT"
i=0
for id in ${IDS//,/ }; do
  if (( i % 2 == 0 )); then order="baseline phase1"; else order="phase1 baseline"; fi
  for v in $order; do
    if [ "$v" = baseline ]; then SRC=$BASELINE_SRC; else SRC=$PHASE1_SRC; fi
    node --no-warnings benchmark/safety-eval/run.ts --variant "$v" --src "$SRC" --src-id "$v/src" --set all --ids "$id" --out "$OUT/$v.jsonl" >> "$OUT/run.log" 2>&1
  done
  i=$((i+1))
done
date -u +%FT%TZ > "$OUT/finished.txt"
