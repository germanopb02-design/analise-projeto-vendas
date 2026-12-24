# Atualiza os recursos de ícone do executável sem ferramentas de terceiros.
param(
    [Parameter(Mandatory = $true)][string]$ExePath,
    [Parameter(Mandatory = $true)][string]$IconPath
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ExePath)) { throw "Executável não encontrado: $ExePath" }
if (-not (Test-Path -LiteralPath $IconPath)) { throw "Ícone não encontrado: $IconPath" }

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ExeIconResources {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern IntPtr BeginUpdateResource(string fileName, bool deleteExistingResources);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort language, byte[] data, uint dataLength);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool EndUpdateResource(IntPtr update, bool discard);
}
"@

$ico = [System.IO.File]::ReadAllBytes($IconPath)
$count = [BitConverter]::ToUInt16($ico, 4)
if ($count -lt 1) { throw 'O arquivo ICO não contém imagens.' }
$frames = @()
for ($index = 0; $index -lt $count; $index++) {
    $entry = 6 + (16 * $index)
    $length = [BitConverter]::ToUInt32($ico, $entry + 8)
    $offset = [BitConverter]::ToUInt32($ico, $entry + 12)
    $frames += ,([pscustomobject]@{
        Width = $ico[$entry]
        Height = $ico[$entry + 1]
        Planes = [BitConverter]::ToUInt16($ico, $entry + 4)
        BitCount = [BitConverter]::ToUInt16($ico, $entry + 6)
        Data = $ico[$offset..($offset + $length - 1)]
    })
}

$groupStream = New-Object System.IO.MemoryStream
$groupWriter = New-Object System.IO.BinaryWriter($groupStream)
$groupWriter.Write([uint16]0)
$groupWriter.Write([uint16]1) # NEWHEADER.ResType: 1 = ícone (2 = cursor)
$groupWriter.Write([uint16]$count)
for ($index = 0; $index -lt $count; $index++) {
    $frame = $frames[$index]
    $groupWriter.Write([byte]$frame.Width)
    $groupWriter.Write([byte]$frame.Height)
    $groupWriter.Write([byte]0)
    $groupWriter.Write([byte]0)
    $groupWriter.Write([uint16]$frame.Planes)
    $groupWriter.Write([uint16]$frame.BitCount)
    $groupWriter.Write([uint32]$frame.Data.Length)
    $groupWriter.Write([uint16]($index + 1))
}
$groupWriter.Flush()
$groupData = $groupStream.ToArray()
$groupWriter.Dispose()
$groupStream.Dispose()

$handle = [ExeIconResources]::BeginUpdateResource($ExePath, $false)
if ($handle -eq [IntPtr]::Zero) {
    throw [System.ComponentModel.Win32Exception]::new([Runtime.InteropServices.Marshal]::GetLastWin32Error())
}
$committed = $false
try {
    $updated = [ExeIconResources]::UpdateResource($handle, [IntPtr]::new(14), [IntPtr]::new(1), 1033, $groupData, [uint32]$groupData.Length)
    if (-not $updated) {
        throw [System.ComponentModel.Win32Exception]::new([Runtime.InteropServices.Marshal]::GetLastWin32Error())
    }
    for ($index = 0; $index -lt $count; $index++) {
        $data = $frames[$index].Data
        $updated = [ExeIconResources]::UpdateResource($handle, [IntPtr]::new(3), [IntPtr]::new($index + 1), 1033, $data, [uint32]$data.Length)
        if (-not $updated) {
            throw [System.ComponentModel.Win32Exception]::new([Runtime.InteropServices.Marshal]::GetLastWin32Error())
        }
    }
    $updated = [ExeIconResources]::EndUpdateResource($handle, $false)
    if (-not $updated) {
        throw [System.ComponentModel.Win32Exception]::new([Runtime.InteropServices.Marshal]::GetLastWin32Error())
    }
    $committed = $true
} finally {
    if (-not $committed) { [void][ExeIconResources]::EndUpdateResource($handle, $true) }
}
Write-Output "Ícone aplicado ao executável: $ExePath"
