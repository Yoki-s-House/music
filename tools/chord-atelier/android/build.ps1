param(
  [string]$JdkDirectory,
  [string]$BuildToolsDirectory,
  [string]$AndroidJar,
  [string]$SigningDirectory = (Join-Path $PSScriptRoot 'signing'),
  [string]$OutputApk = (Join-Path $PSScriptRoot 'build/chord-atelier.apk')
)
$ErrorActionPreference = 'Stop'
foreach($value in @($JdkDirectory,$BuildToolsDirectory,$AndroidJar)) { if(-not $value) { throw 'Pass JdkDirectory, BuildToolsDirectory and AndroidJar.' } }
& "$PSScriptRoot/bundle.ps1"
$jdk = (Resolve-Path -LiteralPath $JdkDirectory).Path
$tools = (Resolve-Path -LiteralPath $BuildToolsDirectory).Path
$platform = (Resolve-Path -LiteralPath $AndroidJar).Path
$build = Join-Path $PSScriptRoot 'build'
foreach($folder in @($build,(Join-Path $build 'generated'),(Join-Path $build 'classes'),(Join-Path $build 'dex'),(Join-Path $build 'tests'),$SigningDirectory)) {
  New-Item -ItemType Directory -Force -Path $folder | Out-Null
}
function Invoke-Checked([string]$Program,[string[]]$Arguments) {
  & $Program @Arguments
  if($LASTEXITCODE -ne 0) { throw "Build tool failed: $([IO.Path]::GetFileName($Program)) (exit $LASTEXITCODE)" }
}
$java = Join-Path $jdk 'bin/java.exe'
$javac = Join-Path $jdk 'bin/javac.exe'
$jar = Join-Path $jdk 'bin/jar.exe'
$aapt = Join-Path $tools 'aapt2.exe'
$unsigned = Join-Path $build 'unsigned.apk'
$aligned = Join-Path $build 'aligned.apk'
$compiled = Join-Path $build 'resources.zip'
Invoke-Checked $aapt @('compile','--dir',(Join-Path $PSScriptRoot 'res'),'-o',$compiled)
Invoke-Checked $aapt @('link','-o',$unsigned,'-I',$platform,'--manifest',(Join-Path $PSScriptRoot 'AndroidManifest.xml'),'--java',(Join-Path $build 'generated'),$compiled)
$sources = @(Get-ChildItem (Join-Path $PSScriptRoot 'src') -Filter '*.java' -Recurse) + @(Get-ChildItem (Join-Path $build 'generated') -Filter '*.java' -Recurse)
$sourceList = Join-Path $build 'sources.txt'
($sources | ForEach-Object { '"' + $_.FullName.Replace('\','/') + '"' }) | Set-Content -LiteralPath $sourceList -Encoding utf8NoBOM
Invoke-Checked $javac @('-J-Duser.language=en','-J-Duser.country=US','-Xlint:-options','-encoding','UTF-8','-source','8','-target','8','-bootclasspath',((Join-Path $tools 'core-lambda-stubs.jar')+';'+$platform),'-d',(Join-Path $build 'classes'),('@'+$sourceList))
Invoke-Checked $jar @('cf',(Join-Path $build 'classes.jar'),'-C',(Join-Path $build 'classes'),'.')
Invoke-Checked $java @('-cp',(Join-Path $tools 'lib/d8.jar'),'com.android.tools.r8.D8','--min-api','26','--lib',$platform,'--output',(Join-Path $build 'dex'),(Join-Path $build 'classes.jar'))
# Keep AAPT's APK asset records intact; generic JAR rewriting is not an APK packager.
Push-Location (Join-Path $build 'dex')
try { Invoke-Checked (Join-Path $tools 'aapt.exe') @('add',$unsigned,'classes.dex') }
finally { Pop-Location }
Invoke-Checked (Join-Path $tools 'zipalign.exe') @('-f','-P','16','4',$unsigned,$aligned)

# Keep this private directory for future updates; it is deliberately outside the source bundle.
$signingFile = Join-Path $SigningDirectory 'signing.json'
$keyStore = Join-Path $SigningDirectory 'chord-atelier.p12'
if(-not (Test-Path -LiteralPath $signingFile)) {
  $secret=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  @{password=$secret;alias='chordatelier'} | ConvertTo-Json | Set-Content -LiteralPath $signingFile -Encoding utf8NoBOM
}
$signing = Get-Content -LiteralPath $signingFile -Raw | ConvertFrom-Json
$env:MUSIC_APK_STORE_PASSWORD = $signing.password
try {
  if(-not (Test-Path -LiteralPath $keyStore)) {
    Invoke-Checked (Join-Path $jdk 'bin/keytool.exe') @('-genkeypair','-keystore',$keyStore,'-storetype','PKCS12','-storepass:env','MUSIC_APK_STORE_PASSWORD','-alias',$signing.alias,'-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=Music Atelier, OU=Local Android App, O=Yoki House, C=CN')
  }
  $outputDirectory = [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($OutputApk))
  New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
  Invoke-Checked $java @('-jar',(Join-Path $tools 'lib/apksigner.jar'),'sign','--ks',$keyStore,'--ks-pass','env:MUSIC_APK_STORE_PASSWORD','--ks-key-alias',$signing.alias,'--v4-signing-enabled','false','--out',$OutputApk,$aligned)
} finally { Remove-Item Env:MUSIC_APK_STORE_PASSWORD -ErrorAction SilentlyContinue }
Invoke-Checked $java @('-jar',(Join-Path $tools 'lib/apksigner.jar'),'verify','--verbose','--print-certs',$OutputApk)
Invoke-Checked (Join-Path $tools 'zipalign.exe') @('-c','-P','16','4',$OutputApk)
Write-Output "APK: $OutputApk"
