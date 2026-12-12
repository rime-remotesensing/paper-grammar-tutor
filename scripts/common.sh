# shellcheck shell=bash
# Shared helpers of the Linux scripts (start.sh / stop.sh / status.sh); sourced, not run.
# The counterparts of the helpers that the PowerShell scripts (start.ps1 / status.ps1) define.

# The repository root; every docker compose call runs there (compose.yaml, .env).
PGT_REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -t 1 ]; then
    PGT_GREEN=$'\033[32m' PGT_YELLOW=$'\033[33m' PGT_CYAN=$'\033[36m' PGT_RED=$'\033[31m' PGT_RESET=$'\033[0m'
else
    PGT_GREEN='' PGT_YELLOW='' PGT_CYAN='' PGT_RED='' PGT_RESET=''
fi

pgt_info() { printf '%s\n' "$*"; }
pgt_ok() { printf '%s%s%s\n' "$PGT_GREEN" "$*" "$PGT_RESET"; }
pgt_warn() { printf '%s%s%s\n' "$PGT_YELLOW" "$*" "$PGT_RESET"; }
pgt_title() { printf '%s%s%s\n' "$PGT_CYAN" "$*" "$PGT_RESET"; }
pgt_die() { printf '%sエラー: %s%s\n' "$PGT_RED" "$*" "$PGT_RESET" >&2; exit 1; }

# pgt_config NAME DEFAULT -- the value of a setting: the environment variable, else the last
# NAME=value line of .env (quotes and surrounding blanks removed), else DEFAULT. An empty value counts
# as unset, as in start.ps1's Get-ConfiguredValue. .env is read as data, never sourced.
pgt_config() {
    local name="$1" default="$2" value="${!1-}"
    if [ -z "$value" ] && [ -f "$PGT_REPO_ROOT/.env" ]; then
        value="$(sed -n "s/^[[:space:]]*${name}[[:space:]]*=//p" "$PGT_REPO_ROOT/.env" | tail -n 1 | tr -d '\r')"
        value="$(printf '%s' "$value" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^["'\'']//' -e 's/["'\'']$//')"
    fi
    printf '%s' "${value:-$default}"
}

# pgt_http_get URL -- the body of a GET request (5 s timeout) with curl, else wget; fails on an error.
pgt_http_get() {
    if command -v curl >/dev/null 2>&1; then
        curl -fsS --max-time 5 "$1"
    elif command -v wget >/dev/null 2>&1; then
        wget -q -T 5 -O - "$1"
    else
        echo 'curl も wget も見つかりません' >&2
        return 1
    fi
}

# pgt_require_docker -- docker, its daemon and the Compose v2 plugin are usable by this user.
pgt_require_docker() {
    command -v docker >/dev/null 2>&1 \
        || pgt_die 'docker コマンドが見つかりません。Docker Engine をインストールしてください（docs/GETTING_STARTED.md）。'
    if ! docker info >/dev/null 2>&1; then
        if [ -S /var/run/docker.sock ] && [ ! -w /var/run/docker.sock ]; then
            pgt_die "Docker daemon に接続する権限がありません。sudo usermod -aG docker \$USER を実行し、ログインし直してください。"
        fi
        pgt_die 'Docker daemon に接続できません。sudo systemctl start docker で Docker Engine を起動してください。'
    fi
    docker compose version >/dev/null 2>&1 \
        || pgt_die 'Docker Compose（v2 plugin, docker compose）を利用できません。docker-compose-plugin をインストールしてください。'
}

# pgt_ollama_has_model SERVICE MODEL -- MODEL is in SERVICE's `ollama list` (exact name, first column).
pgt_ollama_has_model() {
    local list
    list="$(docker compose exec -T "$1" ollama list)" || return 2
    printf '%s\n' "$list" | awk -v model="$2" 'NR > 1 && $1 == model { found = 1 } END { exit !found }'
}
