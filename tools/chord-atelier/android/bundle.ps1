$ErrorActionPreference = 'Stop'
$web = Join-Path $PSScriptRoot '../source'
$html = Get-Content -Raw -LiteralPath "$web/index.html"
$css = Get-Content -Raw -LiteralPath "$web/style.css"
$html = $html.Replace('<link rel="stylesheet" href="style.css">', "<style>$css</style>")
foreach ($name in 'native.js','engine.js','app.js') {
    $script = Get-Content -Raw -LiteralPath "$web/$name"
    $html = $html.Replace(('<script src="{0}"></script>' -f $name), "<script>$script</script>")
}
$dist = Join-Path $PSScriptRoot '..'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
[IO.File]::WriteAllText("$dist/index.html",$html)
$bytes = [Text.Encoding]::UTF8.GetBytes($html)
$stream = [IO.MemoryStream]::new()
$gzip = [IO.Compression.GZipStream]::new($stream,[IO.Compression.CompressionMode]::Compress)
$gzip.Write($bytes,0,$bytes.Length)
$gzip.Dispose()
$data = [Convert]::ToBase64String($stream.ToArray())
$stream.Dispose()
$generated = Join-Path $PSScriptRoot 'build/generated'
New-Item -ItemType Directory -Force -Path $generated | Out-Null
$template = Get-Content -Raw -LiteralPath "$PSScriptRoot/EmbeddedPage.template"
[IO.File]::WriteAllText("$generated/EmbeddedPage.java",$template.Replace('BASE64_PAGE',$data))
