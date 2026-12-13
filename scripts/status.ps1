Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

. (Join-Path $PSScriptRoot 'common.ps1')

try {
    $paddlePort = Get-ConfiguredValue 'PGT_PADDLE_PORT' '8008'
    $pymupdfPort = Get-ConfiguredValue 'PGT_PYMUPDF_PORT' '8009'
    $stanzaPort = Get-ConfiguredValue 'PGT_STANZA_PORT' '8010'
    $ollamaPort = Get-ConfiguredValue 'PGT_OLLAMA_PORT' '11434'
    $translationPort = Get-ConfiguredValue 'PGT_TRANSLATION_OLLAMA_PORT' '11436'
    $mode = Get-ExistingComputeMode
    $composeFiles = if ($mode -eq 'cpu') { Get-ComposeFileArgs 'cpu' } else { @() }
    Write-Host "実行モード: $(Get-ComputeModeLabel $mode)" -ForegroundColor Cyan
    docker compose @composeFiles ps
    Write-Host "`nPyMuPDF health:"
    try { Invoke-RestMethod "http://127.0.0.1:$pymupdfPort/health" -TimeoutSec 5 | ConvertTo-Json -Compress } catch { Write-Host "  unavailable: $($_.Exception.Message)" }
    Write-Host 'Paddle health:'
    try { Invoke-RestMethod "http://127.0.0.1:$paddlePort/health" -TimeoutSec 5 | ConvertTo-Json -Compress } catch { Write-Host "  unavailable: $($_.Exception.Message)" }
    Write-Host 'Stanza syntax health:'
    try { Invoke-RestMethod "http://127.0.0.1:$stanzaPort/health" -TimeoutSec 5 | ConvertTo-Json -Compress } catch { Write-Host "  unavailable: $($_.Exception.Message)" }
    Write-Host 'Ollama version/models:'
    try {
        Invoke-RestMethod "http://127.0.0.1:$ollamaPort/api/version" -TimeoutSec 5 | ConvertTo-Json -Compress
        docker compose @composeFiles exec -T ollama ollama list
        # PROCESSOR: where the loaded Qwen runs (100% GPU / 100% CPU); empty until the first analysis.
        docker compose @composeFiles exec -T ollama ollama ps
    } catch { Write-Host "  unavailable: $($_.Exception.Message)" }
    Write-Host 'Translation Ollama (PLaMo) version/models:'
    try {
        Invoke-RestMethod "http://127.0.0.1:$translationPort/api/version" -TimeoutSec 5 | ConvertTo-Json -Compress
        docker compose @composeFiles exec -T ollama-translate ollama list
        docker compose @composeFiles exec -T ollama-translate ollama ps
    } catch { Write-Host "  unavailable: $($_.Exception.Message)" }
} finally {
    Pop-Location
}
