# Shared helpers of the PowerShell scripts (start.ps1 / stop.ps1 / status.ps1); dot-sourced, not run.
# The counterparts of scripts/common.sh. $repoRoot is set by the calling script.

function Get-ConfiguredValue {
    param([string]$Name, [string]$Default)
    $processValue = [Environment]::GetEnvironmentVariable($Name)
    if ($processValue) { return $processValue }
    $envPath = Join-Path $repoRoot '.env'
    if (Test-Path -LiteralPath $envPath) {
        $line = Get-Content -LiteralPath $envPath | Where-Object { $_ -match "^\s*$([regex]::Escape($Name))\s*=" } | Select-Object -Last 1
        if ($line) {
            $value = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
            if ($value) { return $value }
        }
    }
    return $Default
}

# The mode to start in: -CPU / -GPU, else PGT_COMPUTE_MODE (environment or .env), else gpu.
function Resolve-ComputeMode {
    param([bool]$Cpu, [bool]$Gpu)
    if ($Cpu -and $Gpu) { throw '-CPU と -GPU は同時に指定できません。' }
    if ($Cpu) { return 'cpu' }
    if ($Gpu) { return 'gpu' }
    $configured = (Get-ConfiguredValue 'PGT_COMPUTE_MODE' 'gpu').ToLowerInvariant()
    if ($configured -ne 'cpu' -and $configured -ne 'gpu') { throw "PGT_COMPUTE_MODE は cpu か gpu を指定してください (現在: $configured)。" }
    return $configured
}

# The compose files of a mode: GPU = compose.yaml alone (as before), CPU = compose.yaml + compose.cpu.yaml.
function Get-ComposeFileArgs {
    param([string]$Mode)
    if ($Mode -eq 'cpu') { return @('-f', 'compose.yaml', '-f', 'compose.cpu.yaml') }
    return @()
}

# The mode of the project's existing containers (running or stopped): 'cpu' / 'gpu', 'mixed' when they
# differ, '' when there are none. CPU-mode containers carry the label app.paper-grammar-tutor.compute=cpu.
function Get-ExistingComputeMode {
    $ids = @(docker compose ps -a -q | Where-Object { $_ })
    if ($LASTEXITCODE -ne 0) { throw 'docker compose ps に失敗しました。' }
    # The labels as JSON: Windows PowerShell drops the double quotes a Go template would need.
    $modes = @($ids | ForEach-Object {
        $label = (docker inspect --format '{{json .Config.Labels}}' $_ | ConvertFrom-Json).PSObject.Properties['app.paper-grammar-tutor.compute']
        if ($label -and $label.Value -eq 'cpu') { 'cpu' } else { 'gpu' }
    } | Sort-Object -Unique)
    if ($modes.Count -eq 0) { return '' }
    if ($modes.Count -gt 1) { return 'mixed' }
    return $modes[0]
}

function Get-ComputeModeLabel {
    param([string]$Mode)
    switch ($Mode) {
        'cpu' { 'CPUモード（すべての処理をCPUで実行）' }
        'gpu' { 'GPUモード（PaddleOCRとQwenをNVIDIA GPUで実行）' }
        'mixed' { 'CPUモードとGPUモードのコンテナが混在しています' }
        default { '停止中' }
    }
}
