# Reads the words in a picture with Windows' own OCR (Windows.Media.Ocr). Nothing leaves this computer.
# One JSON line in ({"id":1,"file":"C:\\...\\x.jpg"}), one JSON line out: {"id":1,"lines":[[{"t":"word","x":1,"y":2,"w":3,"h":4}, ...], ...]}.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::InputEncoding = [Text.Encoding]::UTF8
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Wait-Op($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) { '{"ready":false,"error":"Windows has no OCR language installed. Add one in Settings, Time and language, Language."}'; exit 0 }
  '{"ready":true,"lang":"' + $engine.RecognizerLanguage.LanguageTag + '"}'
} catch {
  '{"ready":false,"error":' + (ConvertTo-Json ([string]$_.Exception.Message)) + '}'; exit 0
}
while ($null -ne ($in = [Console]::In.ReadLine())) {
  if (-not $in.Trim()) { continue }
  $id = 0
  try {
    $c = $in | ConvertFrom-Json
    $id = [int]$c.id
    $sf = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync([string]$c.file)) ([Windows.Storage.StorageFile])
    $stream = Wait-Op ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    try {
      $decoder = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
      $bitmap = Wait-Op ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
      $r = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    } finally { $stream.Dispose() }
    $lines = New-Object System.Collections.ArrayList
    foreach ($l in $r.Lines) {
      $words = New-Object System.Collections.ArrayList
      foreach ($w in $l.Words) { $b = $w.BoundingRect; [void]$words.Add(@{ t = $w.Text; x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height }) }
      [void]$lines.Add($words.ToArray())
    }
    ConvertTo-Json @{ id = $id; lines = $lines.ToArray() } -Depth 5 -Compress
  } catch {
    $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
    ConvertTo-Json @{ id = $id; error = [string]$e.Message } -Compress
  }
}
