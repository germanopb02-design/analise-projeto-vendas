# Start-UiProbe.ps1 — Sobe o app com CDP e roda um probe Playwright, gravando o
# relatório JSON em logs\ (o stdout do electron-as-node é instável neste shell).
# Uso: powershell -ExecutionPolicy Bypass -File tests\Start-UiProbe.ps1 [-Probe tests\probe-final.js] [-Port 9223]
param(
    [string]$Probe = 'tests\probe-final.js',
    [int]$Port = 9223,
    [switch]$KeepApp   # por padrão o app de debug é encerrado ao final
)

$ErrorActionPreference = 'Stop'
$root       = Split-Path -Parent $PSScriptRoot
$exePath    = Join-Path $root 'WhatsApp Vendas.exe'
$electron   = Join-Path $root 'node_modules\electron\dist\electron.exe'
$probePath  = Join-Path $root $Probe
$probeName  = [IO.Path]::GetFileNameWithoutExtension($Probe)
$resultFile = Join-Path $env:TEMP "$probeName-result.json"
$reportFile = Join-Path $root "logs\$probeName-result.json"

if (-not (Test-Path -LiteralPath $probePath)) { throw "Probe não encontrado: $probePath" }

# O app não pode herdar variáveis deste shell (ELECTRON_RUN_AS_NODE o abriria
# como Node puro). O probe, ao contrário, PRECISA dela para rodar como Node.
function Start-AppProcess([string]$file, [string]$arguments, [hashtable]$envVars) {
    $psi = [System.Diagnostics.ProcessStartInfo]::new()
    $psi.FileName = $file; $psi.WorkingDirectory = $root; $psi.UseShellExecute = $false
    if ($arguments) { $psi.Arguments = $arguments }
    foreach ($name in 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS') { $psi.EnvironmentVariables.Remove($name) | Out-Null }
    foreach ($key in $envVars.Keys) { $psi.EnvironmentVariables[$key] = $envVars[$key] }
    return [System.Diagnostics.Process]::Start($psi)
}

$cdpUp = $false
try { $cdpUp = (Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { }
if (-not $cdpUp) {
    Write-Output "Abrindo $exePath com CDP na porta $Port..."
    [void](Start-AppProcess $exePath "--remote-debugging-port=$Port" @{})
    for ($i = 0; $i -lt 40 -and -not $cdpUp; $i++) {
        Start-Sleep -Milliseconds 500
        try { $cdpUp = (Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { }
    }
}
if (-not $cdpUp) { throw "CDP não respondeu na porta $Port." }

Remove-Item -LiteralPath $resultFile -Force -ErrorAction SilentlyContinue
Write-Output "Rodando $Probe (relatório: $resultFile)..."
$probe = Start-AppProcess $electron "$Probe" @{ ELECTRON_RUN_AS_NODE = '1'; PROBE_PORT = "$Port" }
for ($i = 0; $i -lt 120 -and -not (Test-Path -LiteralPath $resultFile); $i++) { Start-Sleep -Seconds 1 }
if ($probe.HasExited -eq $false) { $probe.Kill() | Out-Null }
if (-not (Test-Path -LiteralPath $resultFile)) { throw "Probe não gerou relatório em $resultFile." }

New-Item -ItemType Directory -Path (Join-Path $root 'logs') -Force | Out-Null
Copy-Item -LiteralPath $resultFile -Destination $reportFile -Force
Write-Output "Relatório salvo em $reportFile"

if (-not $KeepApp) {
    Get-Process | Where-Object { $_.Path -like "$root*" } | Stop-Process -Force -ErrorAction SilentlyContinue
}
