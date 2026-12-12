# Generates PWA PNG icons with System.Drawing (Windows PowerShell 5.1+).
# Run: powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\public\icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function New-UnoIcon([int]$Size, [string]$File, [bool]$Maskable) {
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.Clear([System.Drawing.Color]::Transparent)

  $red = [System.Drawing.ColorTranslator]::FromHtml('#E4002B')
  $deep = [System.Drawing.ColorTranslator]::FromHtml('#A80020')
  $redBrush = New-Object System.Drawing.SolidBrush($red)
  $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $deepBrush = New-Object System.Drawing.SolidBrush($deep)

  if ($Maskable) {
    $g.Clear($red)
    # subtle bottom depth for the clay look
    $g.FillRectangle($deepBrush, 0, [int]($Size * 0.9), $Size, [int]($Size * 0.1))
  } else {
    $r = [float]($Size * 0.22)
    $p = New-RoundedPath 0 0 $Size $Size $r
    $g.FillPath($redBrush, $p)
    $p.Dispose()
  }

  $g.TranslateTransform($Size / 2, $Size / 2)
  $g.RotateTransform(-18)

  $ew = [float]($Size * 0.70)
  $eh = [float]($Size * 0.40)
  $ex = [float](0 - ($ew / 2))
  $ey = [float](0 - ($eh / 2))
  $g.FillEllipse($whiteBrush, $ex, $ey, $ew, $eh)

  $fontPx = [float]($Size * 0.205)
  $font = New-Object System.Drawing.Font('Arial Black', $fontPx, ([System.Drawing.FontStyle]::Bold -bor [System.Drawing.FontStyle]::Italic), [System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
  $rect = New-Object System.Drawing.RectangleF($ex, $ey, $ew, $eh)
  $g.DrawString('UNO', $font, $deepBrush, $rect, $sf)

  $g.ResetTransform()
  $g.Dispose()
  $target = Join-Path $outDir $File
  $bmp.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Host "wrote $target"
}

New-UnoIcon 192 'icon-192.png' $false
New-UnoIcon 512 'icon-512.png' $false
New-UnoIcon 192 'maskable-192.png' $true
New-UnoIcon 512 'maskable-512.png' $true
New-UnoIcon 180 'apple-touch-icon.png' $true
