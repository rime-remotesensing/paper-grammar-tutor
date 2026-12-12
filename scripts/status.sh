#!/usr/bin/env bash
# Show the state of Paper Grammar Tutor on Linux: the counterpart of scripts/status.ps1 -- the
# compose services, each service's health (through its published port) and the Ollama models.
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

docker compose ps
printf '\nPyMuPDF health:\n'
show "http://127.0.0.1:$pymupdf_port/health"
printf 'Paddle health:\n'
show "http://127.0.0.1:$paddle_port/health"
printf 'Stanza syntax health:\n'
show "http://127.0.0.1:$stanza_port/health"
printf 'Ollama version/models:\n'
show "http://127.0.0.1:$ollama_port/api/version" && docker compose exec -T ollama ollama list
printf 'Translation Ollama (PLaMo) version/models:\n'
show "http://127.0.0.1:$translation_port/api/version" && docker compose exec -T ollama-translate ollama list
exit 0
