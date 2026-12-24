# Gera os ícones do aplicativo sem dependências externas (System.Drawing).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
New-Item -ItemType Directory -Path $assets -Force | Out-Null

function Rounded-Path([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-AppIcon([int]$size, [string]$destination) {
    $bitmap = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.Clear([System.Drawing.Color]::Transparent)
        $scale = $size / 256.0
        $g.ScaleTransform($scale, $scale)

        $background = Rounded-Path 6 6 244 244 58
        $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
            [System.Drawing.RectangleF]::new(0, 0, 256, 256),
            [System.Drawing.Color]::FromArgb(0, 182, 141),
            [System.Drawing.Color]::FromArgb(0, 107, 92),
            [System.Drawing.Drawing2D.LinearGradientMode]::ForwardDiagonal)
        $g.FillPath($brush, $background)
        $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(40, 255, 255, 255), 2)
        $g.DrawPath($borderPen, $background)

        $back = Rounded-Path 48 54 146 102 22
        $g.FillPath((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(72, 255, 255, 255))), $back)
        $backTail = New-Object System.Drawing.Drawing2D.GraphicsPath
        $backTail.AddPolygon([System.Drawing.PointF[]]@(
            [System.Drawing.PointF]::new(87, 156), [System.Drawing.PointF]::new(87, 181),
            [System.Drawing.PointF]::new(118, 156)))
        $g.FillPath((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(72, 255, 255, 255))), $backTail)

        $front = Rounded-Path 77 78 140 106 24
        $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
        $g.FillPath($white, $front)
        $frontTail = New-Object System.Drawing.Drawing2D.GraphicsPath
        $frontTail.AddPolygon([System.Drawing.PointF[]]@(
            [System.Drawing.PointF]::new(108, 184), [System.Drawing.PointF]::new(108, 211),
            [System.Drawing.PointF]::new(142, 184)))
        $g.FillPath($white, $frontTail)

        $green = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(0, 168, 132))
        foreach ($x in @(117, 143, 169)) {
            $g.FillEllipse($green, $x, 122, 16, 16)
        }
        $linePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(0, 168, 132), 8)
        $linePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $linePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $g.DrawLine($linePen, 121, 157, 183, 157)
        $bitmap.Save($destination, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $g.Dispose()
        $bitmap.Dispose()
    }
}

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$frames = @()
foreach ($size in $sizes) {
    $destination = Join-Path $assets "app-icon-$size.png"
    New-AppIcon $size $destination
    $frames += ,([System.IO.File]::ReadAllBytes($destination))
}

$icoPath = Join-Path $assets 'app-icon.ico'
$stream = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter($stream)
$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]$frames.Count)
$offset = 6 + (16 * $frames.Count)
for ($i = 0; $i -lt $frames.Count; $i++) {
    $dimension = if ($sizes[$i] -eq 256) { 0 } else { $sizes[$i] }
    $writer.Write([byte]$dimension)
    $writer.Write([byte]$dimension)
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$frames[$i].Length)
    $writer.Write([uint32]$offset)
    $offset += $frames[$i].Length
}
foreach ($frame in $frames) { $writer.Write($frame) }
$writer.Flush()
[System.IO.File]::WriteAllBytes($icoPath, $stream.ToArray())
$writer.Dispose()
$stream.Dispose()
Write-Output "Ícones gerados: $($sizes.Count) PNG + $icoPath"
