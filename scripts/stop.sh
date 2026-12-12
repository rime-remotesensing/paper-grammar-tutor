#!/usr/bin/env bash
# Stop Paper Grammar Tutor on Linux: the counterpart of scripts/stop.ps1. `docker compose down`
# without -v, so the model volumes (paddle-models, ollama-models, ollama-translate-models) are kept.
set -euo pipefail

# shellcheck source=common.sh
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

cd "$PGT_REPO_ROOT" || exit 1
pgt_require_docker
docker compose down || pgt_die 'docker compose down に失敗しました。'
pgt_ok 'Paper Grammar Tutorを停止しました。model cache volumeは保持されています。'
