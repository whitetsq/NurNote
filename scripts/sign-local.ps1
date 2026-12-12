# Run from a trusted checkout in PowerShell 7. Never load secrets during the build.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$UnsignedApk,
    [string]$KeyStore = "$env:LOCALAPPDATA\NurNote\production-20261213\nurnote-release.p12",
    [switch]$PromptForPassword
)
$ErrorActionPreference = 'Stop'
if ($env:CI) { throw 'Use only on the local signing workstation.' }
$tools = Join-Path $env:ANDROID_HOME 'build-tools\35.0.0'
$signer = Join-Path $tools 'lib\apksigner.jar'
$inputPath = (Resolve-Path -LiteralPath $UnsignedApk).Path
$badging = & "$tools\aapt.exe" dump badging $inputPath
if ($LASTEXITCODE -or ($badging -match '^application-debuggable') -or
    $badging[0] -notmatch "^package: name='com\.nurnote\.app' versionCode='([1-9][0-9]*)' versionName='([0-9]+\.[0-9]+\.[0-9]+)'") {
    throw 'Only non-debuggable com.nurnote.app builds are eligible.'
}
$name = "NurNote-$($Matches[2])-v$($Matches[1])"
$archive = [IO.Compression.ZipFile]::OpenRead($inputPath)
try {
    $chunks = @($archive.Entries | Where-Object FullName -Match 'nurnote-bundled-knowledge.*\.js$')
    if ($chunks.Count -ne 1 -or $chunks[0].Length -gt 512 -or
        ($archive.Entries.FullName -match '\.private-packs|trial-folder\.txt|nurnote-knowledge-.*\.json')) {
        throw 'Unexpected knowledge package in production APK.'
    }
    $reader = [IO.StreamReader]::new($chunks[0].Open())
    try { $stub = $reader.ReadToEnd() } finally { $reader.Dispose() }
    if ($stub -cnotmatch '^\s*(?:var|const|let) (\w+)=null;export\{\1 as BUNDLED_KNOWLEDGE_PACKAGE_RAW\};\s*$') {
        throw 'Expected the empty production knowledge module.'
    }
} finally { $archive.Dispose() }
$out = Join-Path $PSScriptRoot '..\release-output'
New-Item -ItemType Directory -Force $out | Out-Null
$dest = Join-Path $out "$name.apk"
if (Test-Path -LiteralPath $dest) { throw 'Output already exists. Check version before rebuilding.' }
$tmp = Join-Path $out "$([Guid]::NewGuid()).apk"
try {
    if ($PromptForPassword) {
        $pass = Read-Host 'Recovery password' -AsSecureString
        $env:NURNOTE_LOCAL_PASS = [Net.NetworkCredential]::new('', $pass).Password
    } else {
        $file = Join-Path $env:LOCALAPPDATA 'NurNote\production-20261213\password.dpapi'
        $env:NURNOTE_LOCAL_PASS = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect(
            [IO.File]::ReadAllBytes($file), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser))
    }
    try {
        java -jar $signer sign --ks $KeyStore --ks-key-alias nurnote-release --ks-pass env:NURNOTE_LOCAL_PASS --key-pass env:NURNOTE_LOCAL_PASS --out $tmp $inputPath
        if ($LASTEXITCODE) { throw 'Signing failed.' }
    } finally { Remove-Item Env:NURNOTE_LOCAL_PASS -ErrorAction SilentlyContinue }
    $report = java -jar $signer verify --verbose --print-certs $tmp
    if ($LASTEXITCODE) { throw 'Invalid APK signature.' }
    $report | node "$PSScriptRoot\check-release-signer.mjs"
    if ($LASTEXITCODE) { throw 'Unexpected signer.' }
    Move-Item -LiteralPath $tmp -Destination $dest
    "$((Get-FileHash -LiteralPath $dest).Hash.ToLowerInvariant())  $name.apk" | Set-Content -Encoding ascii "$dest.sha256"
    Write-Output $dest
} finally {
    Remove-Item -LiteralPath $tmp,"$tmp.idsig" -ErrorAction SilentlyContinue
}
