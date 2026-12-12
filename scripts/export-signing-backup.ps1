# Portable PKCS12 recovery copy. keytool prompts for the new password in the terminal.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
if ($env:CI) { throw 'Local interactive operation only.' }
$src = Join-Path $env:LOCALAPPDATA 'NurNote\production-20261213'
$folder = (Resolve-Path -LiteralPath $Destination).Path
if (-not (Test-Path -LiteralPath $folder -PathType Container)) { throw 'Select a directory.' }
$root = [IO.Path]::GetFullPath("$PSScriptRoot\..")
if ($folder -eq $root -or $folder.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose an offline location outside the project.'
}
$dest = Join-Path $folder 'NurNote-production-recovery.p12'
if (Test-Path -LiteralPath $dest) { throw 'Recovery file already exists.' }
$certHash = (Get-FileHash -LiteralPath "$src\release.cer").Hash.ToLowerInvariant()
if (-not (Select-String -LiteralPath "$PSScriptRoot\check-release-signer.mjs" -SimpleMatch "const expected = '$certHash';" -Quiet)) {
    throw 'Certificate does not match the pinned production identity.'
}
try {
    $env:NURNOTE_BACKUP_SOURCE = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect(
        [IO.File]::ReadAllBytes("$src\password.dpapi"), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser))
    keytool -importkeystore -srckeystore "$src\nurnote-release.p12" -srcstoretype PKCS12 '-srcstorepass:env' NURNOTE_BACKUP_SOURCE -srcalias nurnote-release -destkeystore $dest -deststoretype PKCS12
    if ($LASTEXITCODE -or !(Test-Path -LiteralPath $dest)) { throw 'Could not create recovery copy.' }
} finally {
    Remove-Item Env:NURNOTE_BACKUP_SOURCE -ErrorAction SilentlyContinue
}
Write-Output 'Re-enter the new password to verify the recovery certificate.'
$verify = Join-Path $env:TEMP "$([Guid]::NewGuid()).cer"
try {
    keytool -exportcert -keystore $dest -alias nurnote-release -file $verify
    if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $verify).Hash.ToLowerInvariant() -ne $certHash) {
        throw 'Recovery certificate verification failed. Do not rely on this copy.'
    }
    Write-Output 'Recovery certificate verified. Store the recovery password separately.'
} finally {
    Remove-Item -LiteralPath $verify -ErrorAction SilentlyContinue
}
