Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
. (Join-Path $PSScriptRoot 'common.ps1')
try {
    # Stops the containers of either mode (CPU or GPU): they belong to the same compose project.
    $mode = Get-ExistingComputeMode
    $composeFiles = if ($mode -eq 'cpu') { Get-ComposeFileArgs 'cpu' } else { @() }
    docker compose @composeFiles down
    if ($LASTEXITCODE -ne 0) { throw 'docker compose down に失敗しました。' }
    Write-Host "Paper Grammar Tutorを停止しました ($(Get-ComputeModeLabel $mode))。model cache volumeは保持されています。" -ForegroundColor Green
} finally {
    Pop-Location
}
