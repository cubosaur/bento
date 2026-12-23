# The pictures of the installer (windows/look.nsh): the side of the first and the last page and
# the tick in the head of the others, each for the dark and the light look. Drawn three times as
# large as they show at 100%: the installer makes them smaller for the size of the window, so
# they stay sharp at 125% to 300%.
#
#   pwsh desktop/src-tauri/windows/art/make.ps1
#
# The .bmp files are in git; run this only when the pictures change.

Add-Type -AssemblyName System.Drawing
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$S = 3

function New-Canvas([int]$w, [int]$h, [string]$bg) {
  $bmp = [System.Drawing.Bitmap]::new($w * $S, $h * $S, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml($bg))
  return @{ bmp = $bmp; g = $g }
}

# The Swoosh tick of Bento (the path of the logo: M13 33c6 1 10 6 13 13 5-13 13-23 25-30), moved
# by (dx, dy) and made k times as large, in the units of the picture at 100%.
function Add-Tick($g, [double]$dx, [double]$dy, [double]$k, [double]$width, [string]$ink) {
  $p = { param($x, $y) [System.Drawing.PointF]::new([float](($dx + $x * $k) * $S), [float](($dy + $y * $k) * $S)) }
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $path.AddBezier((& $p 13 33), (& $p 19 34), (& $p 23 39), (& $p 26 46))
  $path.AddBezier((& $p 26 46), (& $p 31 33), (& $p 39 23), (& $p 51 16))
  $pen = [System.Drawing.Pen]::new([System.Drawing.ColorTranslator]::FromHtml($ink), [float]($width * $k * $S))
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $g.DrawPath($pen, $path)
  $pen.Dispose(); $path.Dispose()
}

function Mix([string]$a, [string]$b, [double]$t) {
  $ca = [System.Drawing.ColorTranslator]::FromHtml($a); $cb = [System.Drawing.ColorTranslator]::FromHtml($b)
  return [System.Drawing.Color]::FromArgb([int]($ca.R + ($cb.R - $ca.R) * $t), [int]($ca.G + ($cb.G - $ca.G) * $t), [int]($ca.B + ($cb.B - $ca.B) * $t))
}

# The side of the first and the last page: the dots of Bento's canvas (they fade toward the
# bottom), the tick, the name.
function Save-Side([string]$file, [string]$bg, [string]$dot, [string]$ink, [string]$word, [string]$small) {
  $c = New-Canvas 164 314 $bg; $g = $c.g
  for ($y = 7; $y -lt 314; $y += 14) {
    $t = [Math]::Max(0, [Math]::Min(1, ($y / 314 - 0.35) / 0.6))
    $brush = [System.Drawing.SolidBrush]::new((Mix $dot $bg $t))
    for ($x = 5; $x -lt 164; $x += 14) { $g.FillEllipse($brush, [float](($x - 1.1) * $S), [float](($y - 1.1) * $S), [float](2.2 * $S), [float](2.2 * $S)) }
    $brush.Dispose()
  }
  Add-Tick $g 18 64 2 5.5 $ink
  $mid = [System.Drawing.StringFormat]::new(); $mid.Alignment = 'Center'; $mid.LineAlignment = 'Center'
  $font = [System.Drawing.Font]::new('Segoe UI Semibold', [float](22 * $S), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $g.DrawString('Bento', $font, [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($word)), [float](82 * $S), [float](182 * $S), $mid)
  $tiny = [System.Drawing.Font]::new('Segoe UI', [float](10 * $S), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $spaced = ('ANGELO TSIFLAS'.ToCharArray() -join [char]0x2009)
  $g.DrawString($spaced, $tiny, [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($small)), [float](82 * $S), [float](287 * $S), $mid)
  $g.Dispose(); $c.bmp.Save((Join-Path $here $file), [System.Drawing.Imaging.ImageFormat]::Bmp); $c.bmp.Dispose()
}

# The head of the other pages: the tick at the right, on the colour of the head.
function Save-Head([string]$file, [string]$bg, [string]$ink) {
  $c = New-Canvas 150 57 $bg
  Add-Tick $c.g 100 9.3 0.62 6.5 $ink
  $c.g.Dispose(); $c.bmp.Save((Join-Path $here $file), [System.Drawing.Imaging.ImageFormat]::Bmp); $c.bmp.Dispose()
}

Save-Side 'side-dark.bmp' '#1b1b1b' '#2f2f2f' '#4cc38a' '#dedede' '#6b6b6b'
Save-Side 'side-light.bmp' '#f0eee6' '#d9d6cb' '#2e8c5f' '#141413' '#8a887f'
Save-Head 'head-dark.bmp' '#222222' '#4cc38a'
Save-Head 'head-light.bmp' '#ffffff' '#2e8c5f'
Get-ChildItem $here -Filter *.bmp | ForEach-Object { '{0}  {1:N0} bytes' -f $_.Name, $_.Length }
