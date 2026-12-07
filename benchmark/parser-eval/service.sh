#!/bin/sh
# Phase 4 — start / stop one evaluation-only comparison container (never touches the product stack).
#   DATA=<data dir on the work drive> sh service.sh start <A|B|C|D|Bt> <cpu|cuda>
#   sh service.sh stop <A|B|C|D|Bt> <cpu|cuda>
# Container pgt-p4-<cfg>-<dev>, published on 127.0.0.1:<port> (A 8021, B 8022, C 8023, D 8024, Bt 8025; cuda +10).
set -eu
cmd=$1; cfg=$2; dev=$3
case $cfg in A) p=8021;; B) p=8022;; C) p=8023;; D) p=8024;; Bt) p=8025;; *) echo "bad config" >&2; exit 2;; esac
[ "$dev" = cuda ] && p=$((p + 10))
name="pgt-p4-$(echo "$cfg" | tr 'A-Z' 'a-z')-$dev"
here=$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)
if [ "$cmd" = stop ]; then docker rm -f "$name" >/dev/null && echo "removed $name"; exit 0; fi
gpu=""; [ "$dev" = cuda ] && gpu="--gpus all"
MSYS_NO_PATHCONV=1 docker run -d --name "$name" $gpu -p "127.0.0.1:$p:8010" \
  -v "${DATA:?set DATA}:/data" -v "$here:/eval:ro" \
  -e P4_CONFIG="$cfg" -e P4_DEVICE="$dev" -e STANZA_RESOURCES_DIR=/data/stanza_resources \
  -e HF_HOME=/data/hf-cache -e HF_HUB_OFFLINE=1 -e TRANSFORMERS_OFFLINE=1 -e PYTHONPATH=/data/pylib \
  -e PYTHONDONTWRITEBYTECODE=1 \
  paper-grammar-tutor-stanza-syntax:latest \
  python -m uvicorn --app-dir /eval stanza_compare_service:app --host 0.0.0.0 --port 8010 >/dev/null
echo "$name http://127.0.0.1:$p"
