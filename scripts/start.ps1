[CmdletBinding()]
param(
    [switch]$NoBrowser,
    # Rebuild the Docker images before starting (after updating the source). Without it, a normal start
    # uses the existing images and builds only an image that does not exist yet (first start).
    [switch]$Rebuild,
    # With -Rebuild: rebuild only these services (e.g. -Service web,stanza-syntax). Default: all.
    [string[]]$Service = @(),
    # Phase 7: you have read and accept the PLaMo Community License (licenses/plamo/); only then is the
    # translation model downloaded from its official distribution. Same as PGT_PLAMO_LICENSE=accept.
    [switch]$AcceptPlamoLicense,
    # Run every service on the CPU (compose.cpu.yaml): no NVIDIA GPU needed. Same as PGT_COMPUTE_MODE=cpu.
    [switch]$CPU,
    # Run PaddleOCR and Qwen on the NVIDIA GPU (the default; overrides PGT_COMPUTE_MODE=cpu).
    [switch]$GPU
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

. (Join-Path $PSScriptRoot 'common.ps1')

function Wait-ComposeHealth {
    param([string]$Service, [int]$TimeoutSeconds)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $containerId = (docker compose @composeFiles ps -q $Service).Trim()
        if ($containerId) {
            $status = (docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $containerId).Trim()
            if ($status -eq 'healthy' -or $status -eq 'running') {
                Write-Host "  $Service : $status" -ForegroundColor Green
                return
            }
            if ($status -eq 'unhealthy' -or $status -eq 'exited' -or $status -eq 'dead') {
                docker compose @composeFiles logs --tail 80 $Service
                throw "$Service の起動に失敗しました (status: $status)。"
            }
        }
        Start-Sleep -Seconds 3
    }
    docker compose @composeFiles logs --tail 80 $Service
    throw "$Service のhealth待機がタイムアウトしました。"
}

try {
    Write-Host 'Paper Grammar Tutor (Docker) を起動します。' -ForegroundColor Cyan

    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw 'docker コマンドが見つかりません。Docker Desktopをインストールしてください。'
    }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker daemonに接続できません。Docker Desktopを起動してください。' }
    docker compose version *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Composeを利用できません。' }

    # CPU or GPU mode, chosen explicitly (-CPU / -GPU / PGT_COMPUTE_MODE); never switched automatically.
    # The containers of the other mode must be stopped first (stop.ps1), so a start, a rebuild and the
    # status always concern one mode.
    $mode = Resolve-ComputeMode $CPU.IsPresent $GPU.IsPresent
    $composeFiles = Get-ComposeFileArgs $mode
    $existingMode = Get-ExistingComputeMode
    if ($existingMode -and $existingMode -ne $mode) {
        throw "既存のコンテナは「$(Get-ComputeModeLabel $existingMode)」です。$(Get-ComputeModeLabel $mode)に切り替えるには、先に .\scripts\stop.ps1 で停止してください。"
    }
    Write-Host "実行モード: $(Get-ComputeModeLabel $mode)" -ForegroundColor Cyan
    # CPU mode keeps Qwen, PLaMo, Stanza and PaddleOCR in memory at once (about 13 GiB measured, docs/CPU_MODE.md).
    # Only a warning: the Docker memory limit is the user's choice.
    if ($mode -eq 'cpu') {
        $dockerMemory = 0L
        if ([long]::TryParse(((docker info --format '{{.MemTotal}}' 2>$null) | Out-String).Trim(), [ref]$dockerMemory) -and $dockerMemory -gt 0 -and $dockerMemory -lt 15GB) {
            Write-Warning ("Dockerに割り当てたメモリは {0:N1} GiB です。CPUモードでは 16 GB 以上を推奨します（docs/CPU_MODE.md）。" -f ($dockerMemory / 1GB))
        }
    }

    $ports = [ordered]@{
        web = [int](Get-ConfiguredValue 'PGT_WEB_PORT' '5173')
        paddle = [int](Get-ConfiguredValue 'PGT_PADDLE_PORT' '8008')
        pymupdf = [int](Get-ConfiguredValue 'PGT_PYMUPDF_PORT' '8009')
        stanza = [int](Get-ConfiguredValue 'PGT_STANZA_PORT' '8010')
        ollama = [int](Get-ConfiguredValue 'PGT_OLLAMA_PORT' '11434')
    }

    # Normal start and rebuild are separate: a normal start never rebuilds an existing image (no
    # re-download of packages / models, no new build cache); -Rebuild rebuilds explicitly, reusing the
    # unchanged Docker layers (installed packages, Stanza models) of the previous build.
    if ($Service.Count -gt 0 -and -not $Rebuild) { throw '-Service は -Rebuild と一緒に指定してください。' }
    if ($Rebuild) {
        $target = if ($Service.Count -gt 0) { $Service -join ', ' } else { 'all services' }
        Write-Host "Docker imageを再buildします ($target)。変更のないlayerはcacheを再利用します。"
        docker compose @composeFiles build @Service
        if ($LASTEXITCODE -ne 0) { throw 'docker compose build に失敗しました。' }
    } else {
        Write-Host '既存のDocker imageでserviceを起動します（未作成のimageだけをbuildします。初回は時間がかかります）。'
        Write-Host '  sourceを更新した後は .\scripts\start.ps1 -Rebuild で再buildしてください。'
    }
    docker compose @composeFiles up -d
    if ($LASTEXITCODE -ne 0) { throw 'docker compose up に失敗しました。' }

    Write-Host 'service healthを待機しています。'
    Wait-ComposeHealth 'web' 180
    Wait-ComposeHealth 'pymupdf-layout' 180
    Wait-ComposeHealth 'stanza-syntax' 180
    Wait-ComposeHealth 'ollama' 180
    Wait-ComposeHealth 'ollama-translate' 180
    Wait-ComposeHealth 'paddle-ocr' 1800

    $paddleHealth = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.paddle)/health" -TimeoutSec 10
    if ($mode -eq 'cpu') {
        # CPU mode: the OCR model is loaded on the CPU; gpuAvailable truthfully reports false.
        if ($paddleHealth.status -ne 'ok' -or $paddleHealth.modelLoaded -ne $true -or $paddleHealth.device -ne 'cpu') {
            throw "Paddle CPU healthが不正です: $($paddleHealth | ConvertTo-Json -Compress)"
        }
    } elseif ($paddleHealth.status -ne 'ok' -or $paddleHealth.gpuAvailable -ne $true -or $paddleHealth.modelLoaded -ne $true -or $paddleHealth.device -ne 'gpu') {
        throw "Paddle GPU healthが不正です: $($paddleHealth | ConvertTo-Json -Compress)"
    }

    # Phase 5: the syntax service runs the parser model the web build expects (same PGT_STANZA_MODEL)
    $stanzaModel = Get-ConfiguredValue 'PGT_STANZA_MODEL' 'accurate-dep'
    $stanzaHealth = Invoke-RestMethod -Uri "http://127.0.0.1:$($ports.stanza)/health" -TimeoutSec 10
    if ($stanzaHealth.status -ne 'ok' -or $stanzaHealth.model -ne $stanzaModel) {
        throw "Stanzaの解析モデルが設定と一致しません (設定: $stanzaModel): $($stanzaHealth | ConvertTo-Json -Compress)"
    }
    Write-Host "  stanza model : $($stanzaHealth.model)" -ForegroundColor Green

    $model = Get-ConfiguredValue 'PGT_OLLAMA_MODEL' 'qwen2.5:7b-instruct'
    $models = docker compose @composeFiles exec -T ollama ollama list
    if ($LASTEXITCODE -ne 0) { throw 'Ollama model一覧を取得できません。' }
    if (-not ($models -match "(?m)^$([regex]::Escape($model))\s")) {
        Write-Host "Ollama model $model を初回downloadします。"
        docker compose @composeFiles exec -T ollama ollama pull $model
        if ($LASTEXITCODE -ne 0) { throw "Ollama model $model のdownloadに失敗しました。" }
    } else {
        Write-Host "Ollama model $model はcache済みです。" -ForegroundColor Green
    }

    # Phase 7: the translation model (PLaMo 3 Translate, PLaMo Community License), in its own Ollama
    # service (compose.yaml ollama-translate). It is never bundled or redistributed: it is downloaded
    # from PFN's official distribution only after you accept the license (-AcceptPlamoLicense or
    # PGT_PLAMO_LICENSE=accept). Without it the app translates with Qwen alone.
    $translationModel = Get-ConfiguredValue 'PGT_TRANSLATION_MODEL' 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M'
    if ($translationModel -ne 'off') {
        $translationModels = docker compose @composeFiles exec -T ollama-translate ollama list
        if ($LASTEXITCODE -ne 0) { throw '翻訳model一覧を取得できません。' }
        $licenseAccepted = $AcceptPlamoLicense -or ((Get-ConfiguredValue 'PGT_PLAMO_LICENSE' '') -eq 'accept')
        if ($translationModels -match "(?m)^$([regex]::Escape($translationModel))\s") {
            Write-Host "翻訳model $translationModel はcache済みです。" -ForegroundColor Green
        } elseif (-not $licenseAccepted) {
            Write-Host "翻訳model（PLaMo 3 Translate）は取得していません。参考訳と専門用語の訳はQwenで作成します。" -ForegroundColor Yellow
            Write-Host '  PLaMoを使う場合は、PLaMo Community License（licenses\plamo\LICENSE-ja.txt / LICENSE-en.txt）を確認し、'
            Write-Host '  同意する場合のみ .env に PGT_PLAMO_LICENSE=accept を書くか、-AcceptPlamoLicense を付けて起動してください。'
            Write-Host '  商用目的（組織内部での利用を含む）では、事前登録などライセンス第3条の条件があります。'
        } else {
            Write-Host "PLaMo Community Licenseへの同意を確認しました。翻訳model $translationModel を公式配布元から取得します。"
            docker compose @composeFiles exec -T ollama-translate ollama pull $translationModel
            if ($LASTEXITCODE -ne 0) { throw "翻訳model $translationModel のdownloadに失敗しました。" }
        }
    }

    & (Join-Path $PSScriptRoot 'status.ps1')
    $url = "http://localhost:$($ports.web)"
    Write-Host "起動完了 ($(Get-ComputeModeLabel $mode)): $url" -ForegroundColor Green
    if (-not $NoBrowser) { Start-Process $url }
} catch {
    Write-Error $_
    exit 1
} finally {
    Pop-Location
}
