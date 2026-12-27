$ErrorActionPreference = 'Stop'
$artifacts = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../docs/upgrade/phase-03b-01-artifacts')).Path
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
$methods = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$get = $methods | Where-Object { $_.IsGenericMethod -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$complete = $methods | Where-Object { -not $_.IsGenericMethod } | Select-Object -First 1

function Read-Result($operation, $type) {
    $get.MakeGenericMethod($type).Invoke($null, @($operation)).GetAwaiter().GetResult()
}

foreach ($name in @('prescription', 'invoice', 'thermal-receipt')) {
    $stem = "priyopet-$name-sample"
    $file = Read-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Join-Path $artifacts "$stem.pdf"))) ([Windows.Storage.StorageFile])
    $pdf = Read-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
    for ($i = 0; $i -lt $pdf.PageCount; $i++) {
        $page = $pdf.GetPage($i)
        $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
        $options.DestinationWidth = if ($name -eq 'thermal-receipt') { 560 } else { 980 }
        $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
        try {
            $complete.Invoke($null, @($page.RenderToStreamAsync($stream, $options))).GetAwaiter().GetResult() | Out-Null
            $stream.Seek(0)
            $inputStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
            $path = Join-Path $artifacts ('{0}-p{1:00}.png' -f $stem, ($i + 1))
            $outStream = [System.IO.File]::Create($path)
            try { $inputStream.CopyTo($outStream) }
            finally {
                $outStream.Dispose()
                $inputStream.Dispose()
            }
            Write-Output "$stem page $($i + 1) at $([Math]::Round($page.Size.Width / 96 * 25.4, 2)) × $([Math]::Round($page.Size.Height / 96 * 25.4, 2)) mm"
        } finally {
            $page.Dispose()
            $stream.Dispose()
        }
    }
}
