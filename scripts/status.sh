#!/usr/bin/env bash
# Show the state of Paper Grammar Tutor on Linux, or of its CPU mode on macOS: the counterpart of
# scripts/status.ps1 -- the mode, the compose services, each service's health (through its published
# port) and the Ollama models, with where the loaded models run (ollama ps PROCESSOR: GPU / CPU).
set -uo pipefail

# shellcheck source=common.sh
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

cd "$PGT_REPO_ROOT" || exit 1
pgt_require_docker

paddle_port="$(pgt_config PGT_PADDLE_PORT 8008)"
pymupdf_port="$(pgt_config PGT_PYMUPDF_PORT 8009)"
stanza_port="$(pgt_config PGT_STANZA_PORT 8010)"
ollama_port="$(pgt_config PGT_OLLAMA_PORT 11434)"
translation_port="$(pgt_config PGT_TRANSLATION_OLLAMA_PORT 11436)"

show() {
    local body
    if body="$(pgt_http_get "$1" 2>&1)"; then printf '%s\n' "$body"; else printf '  unavailable: %s\n' "$body"; return 1; fi
}

mode="$(pgt_existing_mode)" || mode=''
PGT_MODE="$mode"
[ "$PGT_MODE" = cpu ] || PGT_MODE=gpu
pgt_title "実行モード: $(pgt_mode_label "$mode")"
pgt_compose ps
printf '\nPyMuPDF health:\n'
show "http://127.0.0.1:$pymupdf_port/health"
printf 'Paddle health:\n'
show "http://127.0.0.1:$paddle_port/health"
printf 'Stanza syntax health:\n'
show "http://127.0.0.1:$stanza_port/health"
printf 'Ollama version/models:\n'
show "http://127.0.0.1:$ollama_port/api/version" && pgt_compose exec -T ollama ollama list && pgt_compose exec -T ollama ollama ps
printf 'Translation Ollama (PLaMo) version/models:\n'
show "http://127.0.0.1:$translation_port/api/version" && pgt_compose exec -T ollama-translate ollama list && pgt_compose exec -T ollama-translate ollama ps
exit 0
