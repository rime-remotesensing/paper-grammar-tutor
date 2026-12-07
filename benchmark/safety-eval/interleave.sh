#!/usr/bin/env bash
# Supplementary speed comparison: two variants run ALTERNATELY on the same subset in the same
# environment. Each (case, variant) is a fresh process (cold in-memory caches, as in a first
# analysis in the app). Order alternates per case (A-B, B-A, ...) so Ollama's prompt-prefix
# cache -- which can favour whichever variant runs second on the same sentence -- is balanced.
# usage (Phase 1 close-out, unchanged): BASELINE_SRC=<baseline src> PHASE1_SRC=<phase1 src> interleave.sh <outDir> <ids>
# usage (Phase 2A): A_VARIANT=phase1 A_SRC=<phase1 src> B_VARIANT=phase2a B_SRC=<phase2a src> SET=all+phase2a interleave.sh <outDir> <ids>
set -u
A_VARIANT=${A_VARIANT:-baseline}; B_VARIANT=${B_VARIANT:-phase1}
A_SRC=${A_SRC:-${BASELINE_SRC:-}}; B_SRC=${B_SRC:-${PHASE1_SRC:-}}
SET=${SET:-all}
: "${A_SRC:?set A_SRC (or BASELINE_SRC) to the first variant's src directory}"
: "${B_SRC:?set B_SRC (or PHASE1_SRC) to the second variant's src directory}"
OUT=$1; IDS=$2
mkdir -p "$OUT"
i=0
for id in ${IDS//,/ }; do
  if (( i % 2 == 0 )); then order="$A_VARIANT $B_VARIANT"; else order="$B_VARIANT $A_VARIANT"; fi
  for v in $order; do
    if [ "$v" = "$A_VARIANT" ]; then SRC=$A_SRC; else SRC=$B_SRC; fi
    node --no-warnings benchmark/safety-eval/run.ts --variant "$v" --src "$SRC" --src-id "$v/src" --set "$SET" --ids "$id" --out "$OUT/$v.jsonl" >> "$OUT/run.log" 2>&1
  done
  i=$((i+1))
done
date -u +%FT%TZ > "$OUT/finished.txt"
