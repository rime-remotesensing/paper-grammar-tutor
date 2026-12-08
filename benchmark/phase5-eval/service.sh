#!/bin/sh
# Phase 5 — runs the PRODUCT syntax service code (services/stanza_syntax/main.py of --src) in a
# throw-away container of the existing stanza image, with a chosen PGT_STANZA_MODEL. The product
# stack is never touched. Models and HF cache come from DATA, transformers from PYLIB (default
# DATA/pylib), both mounted read-only; the container never downloads (offline).
#   SRC=<product worktree> DATA=<data dir> [PYLIB=<dir>] sh service.sh start <default|accurate-dep>
#   sh service.sh stop <default|accurate-dep>
#   SRC=<product worktree> DATA=<data dir> [PYLIB=<dir>] sh service.sh test <default|accurate-dep>   (pytest of the service)
# Container pgt-p5-<model>, published on 127.0.0.1:8041 (default) / 8042 (accurate-dep).
set -eu
cmd=$1; model=$2
case $model in default) p=8041;; accurate-dep) p=8042;; *) echo "bad model" >&2; exit 2;; esac
name="pgt-p5-$model"
if [ "$cmd" = stop ]; then docker rm -f "$name" >/dev/null && echo "removed $name"; exit 0; fi
svc="${SRC:?set SRC}/services/stanza_syntax"
svc=$(cd "$svc" && pwd -W 2>/dev/null || pwd)
pylib="${PYLIB:-${DATA:?set DATA}/pylib}"
run="docker run --name $name -v ${DATA:?set DATA}:/data:ro -v $pylib:/pylib:ro -v $svc:/svc:ro \
  -e PGT_STANZA_MODEL=$model -e STANZA_RESOURCES_DIR=/data/stanza_resources -e HF_HOME=/data/hf-cache \
  -e HF_HUB_OFFLINE=1 -e TRANSFORMERS_OFFLINE=1 -e PYTHONPATH=/pylib -e PYTHONDONTWRITEBYTECODE=1 \
  -e PYTHONPYCACHEPREFIX=/tmp/pycache -w /svc"
if [ "$cmd" = test ]; then
  MSYS_NO_PATHCONV=1 $run --rm paper-grammar-tutor-stanza-syntax:latest python -m pytest -q -p no:cacheprovider /svc/tests
  exit $?
fi
MSYS_NO_PATHCONV=1 $run -d -p "127.0.0.1:$p:8010" paper-grammar-tutor-stanza-syntax:latest \
  python -m uvicorn --app-dir /svc main:app --host 0.0.0.0 --port 8010 >/dev/null
echo "$name http://127.0.0.1:$p"
