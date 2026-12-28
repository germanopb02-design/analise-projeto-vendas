# build.ps1 — Empacota o WhatsApp Vendas com o runtime Electron aceito pelo Windows.
# Uso: powershell -ExecutionPolicy Bypass -File build.ps1 [-NoRelaunch] [-NoIcon]
param([switch]$NoRelaunch, [switch]$WithIcon, [switch]$NoIcon)

$ErrorActionPreference = 'Stop'
$root       = Split-Path -Parent $MyInvocation.MyCommand.Path
$exeName    = 'WhatsApp Vendas.exe'
$exePath    = Join-Path $root $exeName
$runtimeDir = Join-Path $root 'node_modules\electron\dist'
$runtimeExe = Join-Path $runtimeDir 'electron.exe'
$appDir     = Join-Path $root 'resources\app'
$logDir     = Join-Path $root 'logs'
$logFile    = Join-Path $logDir ("build-{0}.log" -f (Get-Date -Format 'yyyyMMdd'))

function Write-BuildLog([string]$msg, [string]$type = 'INFO') {
    $line = "{0} [{1}] {2}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff'), $type, $msg
    Write-Host $line
    try {
        if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        Add-Content -Path $logFile -Value $line -Encoding UTF8
    } catch { }
}

function Link-OrCopy([string]$source, [string]$destination) {
    if (Test-Path -LiteralPath $destination) { Remove-Item -LiteralPath $destination -Force }
    try {
        New-Item -ItemType HardLink -Path $destination -Target $source -ErrorAction Stop | Out-Null
    } catch {
        Copy-Item -LiteralPath $source -Destination $destination -Force
    }
}

# O Smart App Control (Code Integrity enforced) bloqueia binários modificados
# sem assinatura válida (eventos 3033/3077: "Enterprise signing level"). Um
# certificado autoassinado de código confiável no repositório do usuário
# atual satisfaz a política: este helper garante o cert e a confiança de
# forma idempotente, sem admin e sem desligar o SAC.
function Ensure-BuildCert {
    $subject = 'CN=Vendas Local Build (Rafael)'
    $cert = Get-ChildItem 'Cert:\CurrentUser\My' | Where-Object {
        $_.Subject -eq $subject -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date)
    } | Sort-Object NotAfter -Descending | Select-Object -First 1
    if (-not $cert) {
        $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject `
            -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddYears(3) `
            -KeyExportPolicy NonExportable -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256
    }
    $cer = Join-Path $env:TEMP ("vendas-build-{0}.cer" -f $cert.Thumbprint)
    Export-Certificate -Cert $cert -FilePath $cer -Type CERT -Force | Out-Null
    & certutil -addstore -user Root $cer | Out-Null
    & certutil -addstore -user TrustedPublisher $cer | Out-Null
    Remove-Item -LiteralPath $cer -Force -ErrorAction SilentlyContinue
    return $cert
}

# O Defender/Smart App Control segura o .exe por alguns segundos para
# inspecionar qualquer arquivo recém-escrito/modificado. As operações de
# escrita no executável usam esta retentativa para não falhar na corrida.
function Invoke-WithRetry([scriptblock]$op, [int]$attempts = 10) {
    for ($i = 1; $i -le $attempts; $i++) {
        try { return & $op } catch {
            if ($i -eq $attempts) { throw }
            Start-Sleep -Milliseconds 800
        }
    }
}

Write-BuildLog '=== Início do empacotamento do aplicativo ==='
$killed = @()
$launcherProcs = Get-Process -Name 'WhatsApp Vendas' -ErrorAction SilentlyContinue
foreach ($p in $launcherProcs) {
    try {
        Stop-Process -Id $p.Id -Force -ErrorAction Stop
        $killed += "$exeName (PID $($p.Id))"
    } catch { Write-BuildLog "Falha ao encerrar PID $($p.Id): $($_.Exception.Message)" 'WARN' }
}
$electronProcs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) }
foreach ($proc in $electronProcs) {
    try {
        Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
        $killed += "electron.exe PID $($proc.ProcessId)"
    } catch { Write-BuildLog "Falha ao encerrar Electron PID $($proc.ProcessId): $($_.Exception.Message)" 'WARN' }
}
$nodeProcs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match [regex]::Escape([IO.Path]::GetFileName($root)) -and $_.CommandLine -match 'start\.js' }
foreach ($proc in $nodeProcs) {
    try {
        Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
        $killed += "node.exe PID $($proc.ProcessId)"
    } catch { Write-BuildLog "Falha ao encerrar Node PID $($proc.ProcessId): $($_.Exception.Message)" 'WARN' }
}
Write-BuildLog ($(if ($killed.Count) { 'Instâncias encerradas: ' + ($killed -join ', ') } else { 'Nenhuma instância anterior em execução.' })) 'SUCCESS'

# Stop-Process -Force é assíncrono na prática: handles de DLLs do runtime
# (icudtl.dat, libGLESv2.dll etc.) podem continuar abertos por segundos
# enquanto os processos filhos morrem — foi a causa do lock transitório
# que já abortou um build. Espera TODOS os processos do app sumirem de
# verdade (até ~20s) antes de tocar nos arquivos do runtime.
$waitDeadline = (Get-Date).AddSeconds(20)
do {
    $remaining = Get-Process -Name 'WhatsApp Vendas' -ErrorAction SilentlyContinue
    if (-not $remaining) { break }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $waitDeadline)
if ($remaining) {
    Write-BuildLog "Aviso: ainda há processos do app vivos após 20s (PIDs: $($remaining.Id -join ', ')) - tentando encerrar novamente." 'WARN'
    $remaining | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

# Segunda varredura imediata antes de copiar: pega processos que o
# Get-Process -Name não lista (filhos renomeados) pelo caminho do exe.
$lateProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath -eq $exePath }
foreach ($proc in $lateProcs) {
    try {
        Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
        Write-BuildLog "Processo residual encerrado antes da cópia: PID $($proc.ProcessId)" 'WARN'
    } catch { }
}
if ($lateProcs) { Start-Sleep -Seconds 1 }

try {
    if (-not (Test-Path -LiteralPath $runtimeExe)) { throw "Runtime Electron não encontrado: $runtimeExe" }
    if (-not (Test-Path -LiteralPath (Join-Path $appDir 'package.json'))) { throw "Entrada não encontrada: $appDir\package.json" }
    if (-not (Test-Path -LiteralPath (Join-Path $appDir 'launcher.js'))) { throw "Entrada não encontrada: $appDir\launcher.js" }

    # Re-aplica os patches locais do Baileys a partir de patches/baileys/
    # (versionados no repo) — um `npm ci` que reinstale o pacote não pode
    # deixar o build quebrado nem remover as correções em silêncio.
    $applyScript = Join-Path $root 'scripts\Apply-BaileysPatches.ps1'
    if (Test-Path -LiteralPath $applyScript) {
        & $applyScript -Root $root | ForEach-Object { Write-BuildLog $_ 'INFO' }
    }

    # Integridade dos patches locais do Baileys (awaitServerAck,
    # onStatusPublished, statusMentionOutcomeHook) — sem eles a
    # confirmação real de Status/notices não funciona. Um upgrade do
    # pacote que os remova ABORTA o build. Detalhes: docs/baileys-patches.md
    $baileysSend = Join-Path $root 'node_modules\baileys\lib\Socket\messages-send.js'
    if (-not (Test-Path -LiteralPath $baileysSend)) { throw "Baileys não encontrado: $baileysSend" }
    $baileysSrc = Get-Content -LiteralPath $baileysSend -Raw
    $patchMarkers = @(
        'awaitServerAck: true\s*\r?\n\s*\}\);',
        'options\.onStatusPublished\?\.\(fullMsg\.key\)',
        'options\.statusMentionOutcomeHook',
        'fullMsg\.statusMentionResults = await sendStatusMentionNotices',
        'resendStatusMentionNotices:',
        'STATUS_MENTION_NOTICE_FAILED',
        "awaitAck = mutation \|\| jid === 'status@broadcast'",
        'STATUS_SETTING_VALUES = new Set',
        'status_setting: statusSetting',
        'mentionAuthorJid = statusKey\?\.participant',
        "statusKey\?\.fromMe \? 'status_me'",
        'effectiveStatusKey = mentionAuthorJid'
    )
    foreach ($marker in $patchMarkers) {
        if ($baileysSrc -notmatch $marker) { throw "Patch Baileys ausente no build: marcador '$marker' não encontrado em $baileysSend — re-aplicar patches (docs/baileys-patches.md)" }
    }
    # group-status.js: participant na protocolMessage.key das notices +
    # messageContextInfo.messageSecret (SEM reportingTokenVersion — notice
    # real capturada não o carrega) — sem eles a menção não renderiza.
    $baileysGroupStatus = Join-Path $root 'node_modules\baileys\lib\Utils\group-status.js'
    if (-not (Test-Path -LiteralPath $baileysGroupStatus)) { throw "Baileys não encontrado: $baileysGroupStatus" }
    $baileysGsSrc = Get-Content -LiteralPath $baileysGroupStatus -Raw
    foreach ($marker in @('statusKey\.participant \? \{ participant: statusKey\.participant \}', 'messageContextInfo: \{ messageSecret: randomBytes\(32\) \}')) {
        if ($baileysGsSrc -notmatch $marker) { throw "Patch Baileys ausente no build: marcador '$marker' não encontrado em $baileysGroupStatus — re-aplicar patches (docs/baileys-patches.md)" }
    }
    Write-BuildLog 'Patches do Baileys verificados (awaitServerAck/onStatusPublished/statusMentionOutcomeHook/mentionParticipant).' 'SUCCESS'

    $requiredFiles = @(
        'chrome_100_percent.pak', 'chrome_200_percent.pak', 'd3dcompiler_47.dll',
        'ffmpeg.dll', 'icudtl.dat', 'libEGL.dll', 'libGLESv2.dll', 'resources.pak',
        'snapshot_blob.bin', 'v8_context_snapshot.bin', 'vk_swiftshader.dll',
        'vk_swiftshader_icd.json', 'vulkan-1.dll', 'LICENSES.chromium.html'
    )
    foreach ($name in $requiredFiles) {
        $source = Join-Path $runtimeDir $name
        if (-not (Test-Path -LiteralPath $source)) { throw "Arquivo de runtime ausente: $source" }
        Link-OrCopy $source (Join-Path $root $name)
    }

    $localesSource = Join-Path $runtimeDir 'locales'
    $localesDest = Join-Path $root 'locales'
    if (-not (Test-Path -LiteralPath $localesDest)) { New-Item -ItemType Directory -Path $localesDest -Force | Out-Null }
    Get-ChildItem -LiteralPath $localesSource -Filter '*.pak' -File | ForEach-Object {
        Link-OrCopy $_.FullName (Join-Path $localesDest $_.Name)
    }

    # Cópia real (não hardlink): o executável recebe recursos de ícone e a
    # assinatura local, então não pode ser o mesmo inode do electron.exe.
    Invoke-WithRetry {
        if (Test-Path -LiteralPath $exePath) { Remove-Item -LiteralPath $exePath -Force -ErrorAction Stop }
        Copy-Item -LiteralPath $runtimeExe -Destination $exePath -Force -ErrorAction Stop
    }
    # Ícone do painel embutido por padrão (use -NoIcon para o exe padrão do
    # Electron; -WithIcon permanece aceito por compatibilidade). Como o patch
    # de recursos invalida a reputação do electron.exe, o exe só fica
    # executável sob o Smart App Control se for assinado: por isso o ícone é
    # aplicado junto com a assinatura local. Qualquer falha restaura o
    # binário íntegro para o app continuar abrindo.
    if (-not $NoIcon) {
        try {
            Invoke-WithRetry { & (Join-Path $PSScriptRoot 'scripts\\Set-ExeIcon.ps1') -ExePath $exePath -IconPath (Join-Path $root 'assets\\app-icon.ico') }
            $buildCert = Ensure-BuildCert
            Invoke-WithRetry { [void](Set-AuthenticodeSignature -FilePath $exePath -Certificate $buildCert -HashAlgorithm SHA256 -ErrorAction Stop) }
            $sigStatus = (Get-AuthenticodeSignature -LiteralPath $exePath).Status
            if ($sigStatus -ne 'Valid') { throw "assinatura não confiável: $sigStatus" }
            Write-BuildLog "Ícone embutido e executável assinado ($($buildCert.Subject))." 'SUCCESS'
        } catch {
            Invoke-WithRetry { Copy-Item -LiteralPath $runtimeExe -Destination $exePath -Force -ErrorAction Stop }
            Write-BuildLog "Falha ao aplicar ícone/assinatura ($($_.Exception.Message)); binário original restaurado para o app continuar abrindo." 'WARN'
        }
    }
    $info = Get-Item -LiteralPath $exePath
    Write-BuildLog ("{0} empacotado com o runtime Electron ({1:N0} bytes)." -f $exeName, $info.Length) 'SUCCESS'
} catch {
    Write-BuildLog "Falha no empacotamento: $($_.Exception.Message)" 'ERROR'
    exit 1
}

# Regra permanente do pacote final: a raiz fica com apenas UM executável
# (WhatsApp Multi.exe). Nenhum atalho (.lnk), executável duplicado/antigo
# ou sobra de empacotamento pode permanecer na pasta.
foreach ($extra in Get-ChildItem -LiteralPath $root -Filter '*.lnk' -File -ErrorAction SilentlyContinue) {
    try {
        Remove-Item -LiteralPath $extra.FullName -Force
        Write-BuildLog "Atalho removido da raiz: $($extra.Name)" 'SUCCESS'
    } catch { Write-BuildLog "Falha ao remover $($extra.Name): $($_.Exception.Message)" 'WARN' }
}
foreach ($extra in Get-ChildItem -LiteralPath $root -Filter '*.exe' -File -ErrorAction SilentlyContinue) {
    if ($extra.Name -ne $exeName) {
        try {
            Remove-Item -LiteralPath $extra.FullName -Force
            Write-BuildLog "Executável extra removido da raiz: $($extra.Name)" 'SUCCESS'
        } catch { Write-BuildLog "Falha ao remover $($extra.Name): $($_.Exception.Message)" 'WARN' }
    }
}

if (-not $NoRelaunch) {
    # O exe não pode herdar variáveis de shells Electron (ex.: ELECTRON_RUN_AS_NODE
    # do Devin Desktop), senão abre como Node puro e morre na inicialização.
    $savedEnv = @{}
    foreach ($name in 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS') {
        if (Test-Path "Env:$name") { $savedEnv[$name] = (Get-Item "Env:$name").Value; Remove-Item "Env:$name" }
    }
    try {
        Start-Process -FilePath $exePath -WorkingDirectory $root -ErrorAction Stop
        Write-BuildLog "Aplicativo iniciado pelo próprio $exeName." 'SUCCESS'
    } catch {
        Write-BuildLog "O Windows recusou a abertura do executável: $($_.Exception.Message)" 'ERROR'
        exit 1
    } finally {
        foreach ($name in $savedEnv.Keys) { Set-Item "Env:$name" $savedEnv[$name] }
    }
}
Write-BuildLog '=== Empacotamento concluído ==='
exit 0
