#!/usr/bin/env bash
# Stop Paper Grammar Tutor on Linux (either mode), or its CPU mode on macOS: the counterpart of
# scripts/stop.ps1. `docker compose down` without -v, so the model volumes (paddle-models,
# ollama-models, ollama-translate-models) are kept.
set -euo pipefail

# shellcheck source=common.sh
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

cd "$PGT_REPO_ROOT" || exit 1
pgt_require_docker
# The containers of either mode belong to the same compose project.
mode="$(pgt_existing_mode)" || pgt_die 'docker compose ps に失敗しました。'
PGT_MODE="$mode"
[ "$PGT_MODE" = cpu ] || PGT_MODE=gpu
pgt_compose down || pgt_die 'docker compose down に失敗しました。'
pgt_ok "Paper Grammar Tutorを停止しました ($(pgt_mode_label "$mode"))。model cache volumeは保持されています。"
