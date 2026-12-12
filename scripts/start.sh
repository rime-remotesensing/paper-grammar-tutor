#!/usr/bin/env bash
# Start Paper Grammar Tutor (Docker) on Linux: the counterpart of scripts/start.ps1, with the same
# options, checks and model handling. Usage: scripts/start.sh [options]
#
#   --no-browser              do not open the browser
#   --rebuild                 rebuild the Docker images before starting (after updating the source).
#                             Without it, a normal start uses the existing images and builds only an
#                             image that does not exist yet (first start).
#   --service a,b             with --rebuild: rebuild only these services. Default: all.
#   --accept-plamo-license    you have read and accept the PLaMo Community License (licenses/plamo/);
#                             only then is the translation model downloaded from its official
#                             distribution. Same as PGT_PLAMO_LICENSE=accept.
set -euo pipefail

# shellcheck source=common.sh
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

usage() { sed -n '2,13s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"; }

no_browser=0 rebuild=0 accept_plamo=0
services=()
while [ $# -gt 0 ]; do
    case "$1" in
        --no-browser) no_browser=1 ;;
        --rebuild) rebuild=1 ;;
        --service)
            [ $# -ge 2 ] || pgt_die '--service にはサービス名を指定してください（例: --service web,stanza-syntax）。'
            IFS=',' read -r -a more <<< "$2"
            services+=("${more[@]}")
            shift ;;
        --service=*) IFS=',' read -r -a more <<< "${1#--service=}"; services+=("${more[@]}") ;;
        --accept-plamo-license) accept_plamo=1 ;;
        -h|--help) usage; exit 0 ;;
        *) usage >&2; pgt_die "不明なオプションです: $1" ;;
    esac
    shift
done

cd "$PGT_REPO_ROOT" || exit 1

# wait_health SERVICE TIMEOUT_SECONDS -- wait until the container is healthy (or running, when it has
# no healthcheck); stop with its log when it fails or the time runs out.
wait_health() {
    local service="$1" deadline=$((SECONDS + $2)) id status
    while [ "$SECONDS" -lt "$deadline" ]; do
        id="$(docker compose ps -q "$service")"
        if [ -n "$id" ]; then
            status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"
            case "$status" in
                healthy|running) pgt_ok "  $service : $status"; return 0 ;;
                unhealthy|exited|dead)
                    docker compose logs --tail 80 "$service"
                    service_hint "$service"
                    pgt_die "$service の起動に失敗しました (status: $status)。" ;;
            esac
        fi
        sleep 3
    done
    docker compose logs --tail 80 "$service"
    service_hint "$service"
    pgt_die "$service のhealth待機がタイムアウトしました。"
}

service_hint() {
    case "$1" in
        paddle-ocr|ollama)
            pgt_warn '  GPU を使うサービスです。nvidia-smi で GPU が見えること、NVIDIA Container Toolkit を導入して'
            pgt_warn '  sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker を実行済みであることを確認してください。' ;;
    esac
}

# check_json SERVICE URL PYTHON_EXPRESSION -- GET URL from this machine (the published port) and
# evaluate the expression on its JSON as `data`, with the service container's Python (no jq or Python
# needed on the host). Prints the JSON; fails if the request fails or the expression is false.
check_json() {
    local body
    body="$(pgt_http_get "$2")" || return 1
    printf '%s\n' "$body"
    printf '%s' "$body" | docker compose exec -T "$1" python -c \
        "import json, sys; data = json.load(sys.stdin); sys.exit(0 if ($3) else 1)"
}

pgt_title 'Paper Grammar Tutor (Docker) を起動します。'
pgt_require_docker

# NVIDIA GPU: PaddleOCR (OCR / formula recognition) and Ollama (Qwen) reserve it in compose.yaml.
# Only a warning here: the PaddleOCR health below is the actual check that the GPU is usable.
if ! docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q nvidia && ! command -v nvidia-ctk >/dev/null 2>&1; then
    pgt_warn 'NVIDIA Container Toolkit が見つかりません。PaddleOCR と Qwen は NVIDIA GPU を必要とします（docs/GETTING_STARTED.md）。'
fi

web_port="$(pgt_config PGT_WEB_PORT 5173)"
paddle_port="$(pgt_config PGT_PADDLE_PORT 8008)"
stanza_port="$(pgt_config PGT_STANZA_PORT 8010)"

# Normal start and rebuild are separate: a normal start never rebuilds an existing image (no
# re-download of packages / models, no new build cache); --rebuild rebuilds explicitly, reusing the
# unchanged Docker layers (installed packages, Stanza models) of the previous build.
if [ "${#services[@]}" -gt 0 ] && [ "$rebuild" -eq 0 ]; then
    pgt_die '--service は --rebuild と一緒に指定してください。'
fi
if [ "$rebuild" -eq 1 ]; then
    if [ "${#services[@]}" -gt 0 ]; then target="$(IFS=', '; echo "${services[*]}")"; else target='all services'; fi
    pgt_info "Docker imageを再buildします ($target)。変更のないlayerはcacheを再利用します。"
    docker compose build "${services[@]}" || pgt_die 'docker compose build に失敗しました。'
else
    pgt_info '既存のDocker imageでserviceを起動します（未作成のimageだけをbuildします。初回は時間がかかります）。'
    pgt_info '  sourceを更新した後は scripts/start.sh --rebuild で再buildしてください。'
fi
docker compose up -d || pgt_die 'docker compose up に失敗しました。'

pgt_info 'service healthを待機しています。'
wait_health web 180
wait_health pymupdf-layout 180
wait_health stanza-syntax 180
wait_health ollama 180
wait_health ollama-translate 180
wait_health paddle-ocr 1800

check_json paddle-ocr "http://127.0.0.1:$paddle_port/health" \
    "data.get('status') == 'ok' and data.get('gpuAvailable') is True and data.get('modelLoaded') is True and data.get('device') == 'gpu'" \
    >/dev/null || { service_hint paddle-ocr; pgt_die "Paddle GPU healthが不正です: $(pgt_http_get "http://127.0.0.1:$paddle_port/health" 2>&1)"; }

# Phase 5: the syntax service runs the parser model the web build expects (same PGT_STANZA_MODEL)
stanza_model="$(pgt_config PGT_STANZA_MODEL accurate-dep)"
check_json stanza-syntax "http://127.0.0.1:$stanza_port/health" \
    "data.get('status') == 'ok' and data.get('model') == '$stanza_model'" >/dev/null \
    || pgt_die "Stanzaの解析モデルが設定と一致しません (設定: $stanza_model): $(pgt_http_get "http://127.0.0.1:$stanza_port/health" 2>&1)"
pgt_ok "  stanza model : $stanza_model"

model="$(pgt_config PGT_OLLAMA_MODEL qwen2.5:7b-instruct)"
if pgt_ollama_has_model ollama "$model"; then
    pgt_ok "Ollama model $model はcache済みです。"
else
    [ $? -eq 1 ] || pgt_die 'Ollama model一覧を取得できません。'
    pgt_info "Ollama model $model を初回downloadします。"
    docker compose exec -T ollama ollama pull "$model" || pgt_die "Ollama model $model のdownloadに失敗しました。"
fi

# Phase 7: the translation model (PLaMo 3 Translate, PLaMo Community License), in its own Ollama
# service (compose.yaml ollama-translate). It is never bundled or redistributed: it is downloaded
# from PFN's official distribution only after you accept the license (--accept-plamo-license or
# PGT_PLAMO_LICENSE=accept). Without it the app translates with Qwen alone.
translation_model="$(pgt_config PGT_TRANSLATION_MODEL hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M)"
if [ "$translation_model" != off ]; then
    if [ "$accept_plamo" -eq 1 ] || [ "$(pgt_config PGT_PLAMO_LICENSE '')" = accept ]; then license_accepted=1; else license_accepted=0; fi
    if pgt_ollama_has_model ollama-translate "$translation_model"; then
        pgt_ok "翻訳model $translation_model はcache済みです。"
    else
        [ $? -eq 1 ] || pgt_die '翻訳model一覧を取得できません。'
        if [ "$license_accepted" -eq 0 ]; then
            pgt_warn '翻訳model（PLaMo 3 Translate）は取得していません。参考訳と専門用語の訳はQwenで作成します。'
            pgt_info '  PLaMoを使う場合は、PLaMo Community License（licenses/plamo/LICENSE-ja.txt / LICENSE-en.txt）を確認し、'
            pgt_info '  同意する場合のみ .env に PGT_PLAMO_LICENSE=accept を書くか、--accept-plamo-license を付けて起動してください。'
            pgt_info '  商用目的（組織内部での利用を含む）では、事前登録などライセンス第3条の条件があります。'
        else
            pgt_info "PLaMo Community Licenseへの同意を確認しました。翻訳model $translation_model を公式配布元から取得します。"
            docker compose exec -T ollama-translate ollama pull "$translation_model" \
                || pgt_die "翻訳model $translation_model のdownloadに失敗しました。"
        fi
    fi
fi

"$PGT_REPO_ROOT/scripts/status.sh"
url="http://localhost:$web_port"
pgt_ok "起動完了: $url"
if [ "$no_browser" -eq 0 ]; then
    if { [ -n "${DISPLAY-}" ] || [ -n "${WAYLAND_DISPLAY-}" ]; } && command -v xdg-open >/dev/null 2>&1; then
        xdg-open "$url" >/dev/null 2>&1 || pgt_warn "ブラウザを開けませんでした。$url を開いてください。"
    else
        pgt_info "ブラウザで $url を開いてください。"
    fi
fi
