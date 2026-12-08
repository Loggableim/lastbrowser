# Download and install the hash-pinned TrustedSigning module from a verified nupkg.
# Never Install-Module from the live PSGallery inside a job that holds signing credentials.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$ExpectedSha256 = '8E9FBB4791AA85307D819E2C178D2449138893521C5A4FFF3D343AB01DB542D1'
$Version = '0.5.3'
$PackageUrl = "https://www.powershellgallery.com/api/v2/package/TrustedSigning/$Version"
$WorkRoot = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [System.IO.Path]::GetTempPath() }
$Nupkg = Join-Path $WorkRoot "TrustedSigning.$Version.nupkg"
$Zip = Join-Path $WorkRoot "TrustedSigning.$Version.zip"
$ExtractRoot = Join-Path $WorkRoot "TrustedSigning-$Version-extract"
$ModuleRoot = Join-Path $WorkRoot "TrustedSigningModules\TrustedSigning\$Version"

Write-Host "Downloading TrustedSigning $Version for hash verification..."
Invoke-WebRequest -Uri $PackageUrl -OutFile $Nupkg -UseBasicParsing
$Actual = (Get-FileHash -LiteralPath $Nupkg -Algorithm SHA256).Hash
if ($Actual -cne $ExpectedSha256) {
    throw "TrustedSigning $Version nupkg SHA-256 mismatch. Expected $ExpectedSha256, got $Actual."
}

if (Test-Path -LiteralPath $ExtractRoot) {
    Remove-Item -LiteralPath $ExtractRoot -Recurse -Force
}
if (Test-Path -LiteralPath $ModuleRoot) {
    Remove-Item -LiteralPath $ModuleRoot -Recurse -Force
}
Copy-Item -LiteralPath $Nupkg -Destination $Zip -Force
Expand-Archive -LiteralPath $Zip -DestinationPath $ExtractRoot -Force
New-Item -ItemType Directory -Path $ModuleRoot -Force | Out-Null

# NuGet layout: module files live at the package root alongside .nuspec.
Get-ChildItem -LiteralPath $ExtractRoot -Force | Where-Object {
    $_.Name -notin @('_rels', 'package', '[Content_Types].xml') -and $_.Name -notlike '*.nuspec'
} | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $ModuleRoot $_.Name) -Recurse -Force
}

$Manifest = Join-Path $ModuleRoot 'TrustedSigning.psd1'
if (-not (Test-Path -LiteralPath $Manifest)) {
    throw "TrustedSigning manifest missing after extracting the verified nupkg."
}

$env:LASTBROWSER_TRUSTED_SIGNING_MODULE = $Manifest
# Persist for subsequent steps in the same job.
if ($env:GITHUB_ENV) {
    Add-Content -LiteralPath $env:GITHUB_ENV -Value "LASTBROWSER_TRUSTED_SIGNING_MODULE=$Manifest"
}

Write-Host "Pinned TrustedSigning $Version installed at $Manifest"
