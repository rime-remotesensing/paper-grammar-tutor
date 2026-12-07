#!/bin/bash
# Phase 4 — resource / latency measurement of one condition on one device, with nothing else of
# Phase 4 running. Starts a FRESH container (cold start), samples docker stats + GPU memory every
# second in the background, then:
#   warm-up 10 requests -> all distinct inputs x2 (latency per input) -> 50 back-to-back requests.
# Writes <out-dir>/<cfg>-<dev>.{jsonl,stats.csv,gpu.csv,meta.json}; removes the container at the end.
#   DATA=<data dir> bash measure.sh <A|B|C|D|Bt> <cpu|cuda> <inputs.json> <out-dir>
set -euo pipefail
cfg=$1; dev=$2; inputs=$3; out=$4
here=$(cd "$(dirname "$0")" && pwd)
case $cfg in A) p=8021;; B) p=8022;; C) p=8023;; D) p=8024;; Bt) p=8025;; esac
[ "$dev" = cuda ] && p=$((p + 10))
name="pgt-p4-$(echo "$cfg" | tr 'A-Z' 'a-z')-$dev"
base="http://127.0.0.1:$p"
mkdir -p "$out"
gpu_used() { nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits 2>/dev/null | head -1; }
gpu_before=$(gpu_used)
t0=$(date +%s%3N)
bash "$here/service.sh" start "$cfg" "$dev" >/dev/null
( while docker inspect "$name" >/dev/null 2>&1; do
    docker stats --no-stream --format "{{.CPUPerc}},{{.MemUsage}}" "$name" 2>/dev/null | sed "s/^/$(date +%s%3N),/" >> "$out/$cfg-$dev.stats.csv"
    echo "$(date +%s%3N),$(gpu_used)" >> "$out/$cfg-$dev.gpu.csv"
    sleep 1
  done ) &
sampler=$!
until curl -sf "$base/health" >/dev/null; do
  if ! docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null | grep -q true; then echo "container died" >&2; docker logs "$name" 2>&1 | tail -20 >&2; break; fi
  sleep 0.2
done
t_ready=$(date +%s%3N)
gpu_loaded=$(gpu_used)
node --no-warnings "$here/run-parse.ts" --base "$base" --inputs "$inputs" --out "$out/$cfg-$dev.warmup.jsonl" --label warmup --only phase4-known >/dev/null
node --no-warnings "$here/run-parse.ts" --base "$base" --inputs "$inputs" --out "$out/$cfg-$dev.jsonl" --label "$cfg-$dev" --repeat 2
node --no-warnings "$here/burst.ts" --base "$base" --inputs "$inputs" --n 50 --out "$out/$cfg-$dev.burst.json"
gpu_end=$(gpu_used)
health=$(curl -s "$base/health")
bash "$here/service.sh" stop "$cfg" "$dev" >/dev/null
wait $sampler 2>/dev/null || true
cat > "$out/$cfg-$dev.meta.json" <<EOF
{"cfg":"$cfg","dev":"$dev","containerStartToReadyMs":$((t_ready - t0)),"gpuUsedMiB":{"before":${gpu_before:-null},"afterLoad":${gpu_loaded:-null},"end":${gpu_end:-null}},"health":$health}
EOF
echo "$cfg-$dev ready in $((t_ready - t0)) ms; GPU MiB ${gpu_before} -> ${gpu_loaded} -> ${gpu_end}"
