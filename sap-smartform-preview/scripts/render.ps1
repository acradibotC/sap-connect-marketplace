# Draws one page of a PDF, or a picture, as a PNG small enough for a pane, with
# what Windows brings along (Windows.Data.Pdf, System.Drawing). Prints one line
# of JSON. -Pick asks the person for a file instead.
param(
  [string]$In, [string]$Out, [int]$Page = 1,
  [int]$Zoom = 1, [double]$X = 0, [double]$Y = 0,   # 1 = whole page; X, Y 0..1 say which part
  [int]$Width = 1400, [int]$MaxBytes = 950000,
  [switch]$Pick, [string]$Title = 'Choose the sample'
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Write-Answer($o) { [Console]::Out.WriteLine((ConvertTo-Json $o -Compress)) }
try {
  if ($Pick) {
    Add-Type -AssemblyName System.Windows.Forms
    $d = New-Object System.Windows.Forms.OpenFileDialog
    $d.Title = $Title
    $d.Filter = 'PDF or picture|*.pdf;*.png;*.jpg;*.jpeg;*.bmp;*.gif;*.tif;*.tiff'
    $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
    $ok = $d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK
    $owner.Dispose()
    if ($ok) { Write-Answer @{ path = $d.FileName } } else { Write-Answer @{ path = '' } }
    exit 0
  }
  Add-Type -AssemblyName System.Drawing
  $In = (Get-Item -LiteralPath $In).FullName
  $Zoom = [Math]::Max(1, $Zoom); $X = [Math]::Min(1, [Math]::Max(0, $X)); $Y = [Math]::Min(1, [Math]::Max(0, $Y))
  $isPdf = [IO.Path]::GetExtension($In) -ieq '.pdf'
  if ($isPdf) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    [void][Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
    [void][Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $ext = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
    $asOp = ($ext | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $asAct = ($ext | Where-Object { !$_.IsGenericMethod })[0]
    function Wait-Op($o, $t) { $k = $asOp.MakeGenericMethod($t).Invoke($null, @($o)); $k.Wait(); $k.Result }
    $f = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($In)) ([Windows.Storage.StorageFile])
    $doc = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($f)) ([Windows.Data.Pdf.PdfDocument])
    $pages = [int]$doc.PageCount
    $Page = [Math]::Min($pages, [Math]::Max(1, $Page))
    $pg = $doc.GetPage($Page - 1)
    $pw = $pg.Size.Width; $ph = $pg.Size.Height
  } else {
    # Read through memory, so the file is not held open.
    $src = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, [IO.File]::ReadAllBytes($In))))
    $pages = 1; $Page = 1; $pw = $src.Width; $ph = $src.Height
  }
  $cw = $pw / $Zoom; $ch = $ph / $Zoom
  $cx = ($pw - $cw) * $X; $cy = ($ph - $ch) * $Y
  if (!$isPdf) { $Width = [Math]::Min($Width, [Math]::Max(1, [int]$cw)) }
  # A long page must stay under the 4096 pixels a pane takes.
  $Width = [int][Math]::Min($Width, 4000 * $cw / $ch)
  while ($true) {
    $h = [Math]::Max(1, [int]($Width * $ch / $cw))
    $ms = New-Object IO.MemoryStream
    if ($isPdf) {
      $s = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
      $o = New-Object Windows.Data.Pdf.PdfPageRenderOptions
      $o.DestinationWidth = $Width; $o.DestinationHeight = $h
      if ($Zoom -gt 1) { $o.SourceRect = New-Object Windows.Foundation.Rect $cx, $cy, $cw, $ch }
      $asAct.Invoke($null, @($pg.RenderToStreamAsync($s, $o))).Wait()
      [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($s.GetInputStreamAt(0)).CopyTo($ms)
    } else {
      $bmp = New-Object Drawing.Bitmap $Width, $h
      $g = [Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = 'HighQualityBicubic'; $g.Clear([Drawing.Color]::White)
      $g.DrawImage($src, (New-Object Drawing.Rectangle 0, 0, $Width, $h), [single]$cx, [single]$cy, [single]$cw, [single]$ch, [Drawing.GraphicsUnit]::Pixel)
      $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
    }
    if ($ms.Length -le $MaxBytes -or $Width -le 300) { break }
    $Width = [int]($Width * [Math]::Max(0.5, [Math]::Min(0.9, [Math]::Sqrt($MaxBytes / $ms.Length))))
  }
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Out))
  [IO.File]::WriteAllBytes($Out, $ms.ToArray())
  Write-Answer @{ pages = $pages; page = $Page; width = $Width; height = $h; bytes = $ms.Length }
} catch {
  $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
  Write-Answer @{ error = $e.Message }
  exit 1
}
