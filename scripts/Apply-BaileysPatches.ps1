# Re-aplica os patches locais do Baileys (VENDAS) sobre node_modules.
# Uso: depois de `npm ci`/`npm install` que reinstale o pacote baileys,
# rodar este script ANTES de buildar/testar. O build.ps1 também o invoca
# automaticamente quando os arquivos-fonte dos patches existem.
# Referência: docs/baileys-patches.md — baileys 7.3.0.
[CmdletBinding()]
param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference = 'Stop'
$patchesDir = Join-Path $Root 'patches\baileys'
$targets = @(
  @{ Src = 'lib\Socket\messages-send.js'; Dst = 'node_modules\baileys\lib\Socket\messages-send.js' },
  @{ Src = 'lib\Utils\group-status.js';    Dst = 'node_modules\baileys\lib\Utils\group-status.js' }
)
$applied = 0
foreach ($t in $targets) {
  $src = Join-Path $patchesDir $t.Src
  $dst = Join-Path $Root $t.Dst
  if (-not (Test-Path -LiteralPath $src)) { throw "Patch-fonte ausente: $src" }
  if (-not (Test-Path -LiteralPath (Split-Path $dst -Parent))) { throw "Destino ausente (baileys não instalado?): $dst" }
  $dstHash = (Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash
  $srcHash = (Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash
  if ($dstHash -eq $srcHash) { Write-Host "Já aplicado: $($t.Dst)"; continue }
  Copy-Item -LiteralPath $src -Destination $dst -Force
  $applied++
  Write-Host "Patch aplicado: $($t.Dst)"
}
if ($applied -eq 0) { Write-Host 'Todos os patches do Baileys já estão aplicados.' }
else { Write-Host "$applied arquivo(s) de patch restaurado(s). Rode a suíte de testes para validar." }
