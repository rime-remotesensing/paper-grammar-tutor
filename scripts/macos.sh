#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"
cd "$PGT_REPO_ROOT"
action="${1:-start}"
[ "$#" -eq 0 ] || shift
[ "$action" != rebuild ] || action=update
browser=1 accept=0 formula_image=
while [ "$#" -gt 0 ]; do
    case "$1" in
        --no-browser) browser=0 ;;
        --accept-plamo-license) accept=1 ;;
        --formula-image)
            [ "$action" = diagnose ] && [ "$#" -ge 2 ] || pgt_die '--formula-image needs a file and the diagnose action'
            formula_image="$2"; shift ;;
        *) pgt_die "Unknown option: $1" ;;
    esac
    shift
done
[ "$(uname -s)/$(uname -m)" = Darwin/arm64 ] || pgt_die 'Apple Silicon macOS is required'
root="$HOME/Library/Application Support/Paper Grammar Tutor"
svc="$PGT_REPO_ROOT/services/paddle_ocr"
py="$root/runtime/bin/python"
ocr=app.paper-grammar-tutor.ocr
qwen=app.paper-grammar-tutor.qwen
ocr_url=http://127.0.0.1:8008
qwen_url=http://127.0.0.1:11434
qwen_evaluated_version=0.32.9
model="$(pgt_config PGT_OLLAMA_MODEL qwen2.5:7b-instruct)"

report_qwen_version() {
    local actual
    actual="$(pgt_http_get "$qwen_url/api/version" | "$py" -c 'import json,sys; print(json.load(sys.stdin)["version"])')" || return
    pgt_info "Native Qwen Ollama: $actual (evaluated product version: $qwen_evaluated_version)"
    if [ "$actual" != "$qwen_evaluated_version" ]; then
        pgt_warn 'Native Ollama differs from the evaluated product version. macOS behavior is unverified.'
    fi
}

compose() {
    docker compose -p paper-grammar-tutor-macos -f compose.yaml -f compose.macos.yaml "$@"
}
managed() {
    launchctl print "gui/$(id -u)/$1" >/dev/null 2>&1
}
stop_native() {
    for label in "$ocr" "$qwen"; do
        if managed "$label"; then launchctl remove "$label"; fi
    done
}
wait_http() {
    local deadline=$((SECONDS + $2))
    while [ "$SECONDS" -lt "$deadline" ]; do
        if pgt_http_get "$1" >/dev/null 2>&1; then return; fi
        sleep 2
    done
    pgt_die "Timed out waiting for $1. Logs: $root"
}
setup_runtime() {
    local uv="$root/bin/uv" archive fingerprint formula_artifact
    mkdir -p "$root/bin"
    if [ ! -x "$uv" ] || [ "$("$uv" --version | awk '{print $2}')" != 0.13.15 ]; then
        archive="$(mktemp "$root/uv.XXXXXX")"
        if ! curl -fLSs --retry 2 -o "$archive" 'https://github.com/astral-sh/uv/releases/download/0.13.15/uv-aarch64-apple-darwin.tar.gz' ||
            ! printf '%s  %s\n' fd5de59c5e2bb987ee79ecfc4176973a0ad0befa8a8833e2dbf09a17678a6c21 "$archive" | shasum -a 256 -c - ||
            ! tar -xzf "$archive" --strip-components 1 -C "$root/bin" uv-aarch64-apple-darwin/uv; then
            rm -f "$archive"
            pgt_die 'Could not install the pinned uv binary'
        fi
        rm -f "$archive"
    fi
    export UV_PYTHON_INSTALL_DIR="$root/python" UV_CACHE_DIR="$root/uv-cache"
    fingerprint="$(cat "$svc"/requirements{,-formula,-macos}.txt | shasum -a 256 | awk '{print $1}')"
    if [ ! -x "$py" ]; then
        "$uv" venv --managed-python --python 3.12 "$root/runtime"
        rm -f "$root/requirements.sha256"
    fi
    if [ ! -f "$root/requirements.sha256" ] || [ "$(cat "$root/requirements.sha256")" != "$fingerprint" ]; then
        "$uv" pip install --python "$py" --only-binary :all: -r "$svc/requirements-macos.txt"
        printf '%s\n' "$fingerprint" > "$root/requirements.sha256"
    fi
    formula_artifact="$(pgt_config PGT_MACOS_FORMULA_ARTIFACT '')"
    if managed "$ocr"; then
        [ "$action" != models ] || pgt_die 'Stop OCR before fetching models'
    elif [ -n "$formula_artifact" ]; then
        PGT_APPLE_MODEL_DIR="$root/models" "$py" "$svc/apple_models.py" --formula-artifact "$formula_artifact"
    else
        local mode=optional
        [ "$action" != models ] || mode=required
        PGT_APPLE_MODEL_DIR="$root/models" "$py" "$svc/apple_models.py" --fetch-formula "$mode"
    fi
}
case "$action" in
    stop) stop_native; compose down; exit ;;
    status)
        status=0
        compose ps -a || { pgt_warn 'Docker service status unavailable'; status=1; }
        pgt_http_get "$ocr_url/health" || { pgt_warn 'Native OCR unavailable'; status=1; }
        printf '\n'
        if [ -x "$py" ]; then
            report_qwen_version || { pgt_warn 'Native Qwen Ollama unavailable'; status=1; }
        else
            pgt_http_get "$qwen_url/api/version" || { pgt_warn 'Native Qwen Ollama unavailable'; status=1; }
        fi
        printf '\n'; exit "$status" ;;
    models) setup_runtime; exit ;;
    diagnose)
        status=0
        pgt_title 'Qwen GPU usage (Ollama loaded model)'
        report_qwen_version || { pgt_warn 'Native Ollama version unavailable'; status=1; }
        pgt_http_get "$qwen_url/api/ps" | "$py" -c '
import json,sys
models = json.load(sys.stdin)["models"]
match = next((m for m in models if sys.argv[1] in (m.get("name"), m.get("model"))), None)
if match is None:
    print(f"{sys.argv[1]} is not loaded. Run an analysis and diagnose again.")
else:
    print(json.dumps({key: match.get(key) for key in ("name", "size", "size_vram")}, indent=2))
' "$model" || { pgt_warn 'Qwen runtime status unavailable'; status=1; }
        pgt_title 'OCR and formula GPU placement (Core ML diagnostics)'
        if [ -n "$formula_image" ]; then
            curl -fsS --max-time 420 -F "files=@$formula_image" "$ocr_url/formula" ||
                { pgt_warn 'Formula inference request failed'; status=1; }
            printf '\n'
        fi
        pgt_http_get "$ocr_url/health" | "$py" -m json.tool ||
            { pgt_warn 'OCR runtime status unavailable'; status=1; }
        exit "$status" ;;
    start|update) ;;
    *) pgt_die 'Usage: bash scripts/macos.sh {start|rebuild|update|status|stop|models|diagnose} [--no-browser] [--accept-plamo-license]' ;;
esac

pgt_require_docker
if [ -n "$(docker compose ps -q 2>/dev/null)" ]; then
    pgt_die 'CPU mode is running. Stop it with bash scripts/stop.sh before starting the Apple GPU mode.'
fi
[ "$(pgt_config PGT_PADDLE_PORT 8008)" = 8008 ] || pgt_die 'macOS OCR requires port 8008'
[ "$(pgt_config PGT_OLLAMA_PORT 11434)" = 11434 ] || pgt_die 'macOS Qwen requires port 11434'
[ "$(pgt_config PGT_WEB_PORT 5173)" = 5173 ] || pgt_die 'macOS Web requires port 5173'
if [ "$action" = update ]; then stop_native; fi
setup_runtime

if ! pgt_http_get "$qwen_url/api/version" >/dev/null 2>&1; then
    cli="$(command -v ollama || true)"
    if [ -z "$cli" ]; then cli=/Applications/Ollama.app/Contents/Resources/ollama; fi
    [ -x "$cli" ] || pgt_die 'Install the native Ollama app from https://ollama.com/download/mac'
    if ! managed "$qwen"; then
        launchctl submit -l "$qwen" -o "$root/qwen.stdout.log" -e "$root/qwen.stderr.log" -- \
            /usr/bin/env OLLAMA_HOST=127.0.0.1:11434 "$cli" serve
    fi
    wait_http "$qwen_url/api/version" 90
fi
report_qwen_version || pgt_warn 'Native Ollama version unavailable'
if ! pgt_http_get "$qwen_url/api/tags" | "$py" -c 'import json,sys; sys.exit(not any(m["name"]==sys.argv[1] for m in json.load(sys.stdin)["models"]))' "$model"; then
    "$py" -c 'import json,sys,urllib.request as u; req=u.Request(sys.argv[1]+"/api/pull",json.dumps({"model":sys.argv[2],"stream":False}).encode(),{"Content-Type":"application/json"}); print(json.load(u.urlopen(req,timeout=3600))["status"])' "$qwen_url" "$model"
fi
if ! managed "$ocr"; then
    if pgt_http_get "$ocr_url/health" >/dev/null 2>&1; then pgt_die 'Port 8008 already serves another OCR instance'; fi
    launchctl submit -l "$ocr" -o "$root/ocr.stdout.log" -e "$root/ocr.stderr.log" -- \
        /usr/bin/env PGT_PADDLE_BACKEND=coreml PGT_APPLE_MODEL_DIR="$root/models" \
        PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True PYTHONPATH="$svc" \
        "$py" -m uvicorn main:app --host 127.0.0.1 --port 8008
fi
wait_http "$ocr_url/health" 420
pgt_http_get "$ocr_url/health" | "$py" -c 'import json,sys; d=json.load(sys.stdin); print(d); sys.exit(not(d.get("gpuAvailable") and d.get("gpuPlacement")))' ||
    pgt_die "Apple GPU OCR unavailable. See $root/ocr.stderr.log"

if [ "$action" = update ]; then compose build web pymupdf-layout stanza-syntax; fi
compose up -d --wait web pymupdf-layout stanza-syntax ollama-translate
compose exec -T pymupdf-layout python -c 'import json,os,urllib.request; data=json.load(urllib.request.urlopen(os.environ["PGT_PADDLE_OCR_URL"]+"/health",timeout=5)); assert data["gpuAvailable"]'
translation="$(pgt_config PGT_TRANSLATION_MODEL hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M)"
if [ "$translation" != off ]; then
    available="$(compose exec -T ollama-translate ollama list)"
    if ! printf '%s\n' "$available" | awk -v model="$translation" 'NR > 1 && $1 == model { found = 1 } END { exit !found }'; then
        if [ "$accept" -eq 1 ] || [ "$(pgt_config PGT_PLAMO_LICENSE '')" = accept ]; then
            compose exec -T ollama-translate ollama pull "$translation"
        else
            pgt_info 'PLaMo is optional. After reading licenses/plamo/, pass --accept-plamo-license to install it.'
        fi
    fi
fi
if [ ! -f "$root/models/PP-FormulaNet_plus-M/manifest.json" ]; then
    pgt_warn 'Formula GPU artifact is missing; see docs/MACOS.md.'
fi
pgt_ok 'Paper Grammar Tutor: http://localhost:5173'
if [ "$browser" -eq 1 ]; then open http://localhost:5173; fi
