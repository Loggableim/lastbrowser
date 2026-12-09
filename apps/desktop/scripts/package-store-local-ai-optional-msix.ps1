#requires -Version 5.1
<#
.SYNOPSIS
  Build an unsigned Optional Package MSIX that carries pinned Local-AI engines
  for a Related Set with the main LastBrowser Store package.

.NOTES
  Requires Partner Center Optional Packages / Related Sets allowlisting before
  Store upload. Sideload testing uses the same MakeAppx output.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutputPath,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9.-]{3,50}$')][string]$MainIdentityName,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9.-]{3,50}$')][string]$OptionalIdentityName,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Publisher,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$PublisherDisplayName,
    [string]$EngineInventoryRoot,
    [string]$MakeAppxPath,
    [ValidateNotNullOrEmpty()][string]$ProductDisplayName = 'LastBrowser Local AI Engines',
    [ValidatePattern('^\d+\.\d+\.\d+\.\d+$')][string]$PackageVersion
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'The Local-AI Optional MSIX must be packaged on Windows.' }
$null = [Security.Cryptography.X509Certificates.X500DistinguishedName]::new($Publisher)
if ($Publisher -match 'OID\.2\.25\.311729368913984317654407730594956997722\s*=') {
    throw 'Use the Partner Center publisher without the unsigned sideloading marker.'
}
if ($OptionalIdentityName -ieq $MainIdentityName) {
    throw 'OptionalIdentityName must differ from MainIdentityName.'
}

if (-not $MakeAppxPath) {
    $makeAppx = Get-Command MakeAppx.exe -CommandType Application -ErrorAction SilentlyContinue
    if ($makeAppx) {
        $MakeAppxPath = $makeAppx.Source
    } else {
        $sdkBin = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
        if (Test-Path -LiteralPath $sdkBin -PathType Container) {
            $MakeAppxPath = Get-ChildItem -LiteralPath $sdkBin -Directory |
                Where-Object Name -Match '^\d+\.\d+\.\d+\.\d+$' |
                Sort-Object { [version]$_.Name } -Descending |
                ForEach-Object { Join-Path $_.FullName 'x64\MakeAppx.exe' } |
                Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
                Select-Object -First 1
        }
    }
}
if (-not $MakeAppxPath) { throw 'Install the Windows SDK or pass -MakeAppxPath.' }
$makeAppxFile = Get-Item -LiteralPath $MakeAppxPath
if ($makeAppxFile.PSIsContainer -or $makeAppxFile.Name -ine 'MakeAppx.exe') {
    throw 'MakeAppxPath must point to the Windows SDK MakeAppx.exe.'
}

$desktop = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent (Split-Path -Parent $desktop)
if (-not $EngineInventoryRoot) {
    $EngineInventoryRoot = $repo
}
$inventory = Get-Item -LiteralPath $EngineInventoryRoot
if (-not $inventory.PSIsContainer) { throw 'EngineInventoryRoot must be a directory.' }
$inventoryPrefix = $inventory.FullName.TrimEnd('\') + '\'

& node (Join-Path $PSScriptRoot 'prepare-local-model-engines.mjs') --verify $inventory.FullName
if ($LASTEXITCODE -ne 0) { throw 'Local-AI engine inventory failed verification for the optional package.' }

$app = Get-Content -LiteralPath (Join-Path $desktop 'package.json') -Raw | ConvertFrom-Json
if (-not $PackageVersion) {
    $appVersion = [version]$app.version
    if ($appVersion.Build -lt 0 -or $appVersion.Revision -ge 0 -or $appVersion.Major -ge 65535 -or
        $appVersion.Minor -gt 65535 -or $appVersion.Build -gt 65535) {
        throw 'The app needs a three-part version that fits in the Store package version.'
    }
    $PackageVersion = '{0}.{1}.{2}.0' -f ($appVersion.Major + 1), $appVersion.Minor, $appVersion.Build
}

$output = $PSCmdlet.GetUnresolvedProviderPathFromPSPath($OutputPath)
if ([IO.Path]::GetExtension($output) -ine '.msix' -or (Test-Path -LiteralPath $output)) {
    throw 'OutputPath must name a new .msix file.'
}

$registry = Get-Content -LiteralPath (Join-Path $repo 'services\sidekick\runtime\local_ai\store-runtime-registry.json') -Raw | ConvertFrom-Json
$engineDirs = @()
foreach ($engine in $registry.engines) {
    $relative = [string]$engine.manifest.packageRelativeDir
    if ($relative -notmatch '^apps/desktop/runtime/local-ai/[a-zA-Z0-9._-]+$') {
        throw "Unexpected packageRelativeDir: $relative"
    }
    $dir = Join-Path $inventory.FullName ($relative -replace '/', '\')
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) {
        throw "Missing engine directory for optional package: $relative"
    }
    $engineDirs += [pscustomobject]@{ Relative = $relative; FullName = (Get-Item -LiteralPath $dir).FullName }
}

$displayName = [Security.SecurityElement]::Escape($ProductDisplayName)
$mainName = [Security.SecurityElement]::Escape($MainIdentityName)
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
         xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
         xmlns:uap3="http://schemas.microsoft.com/appx/manifest/uap/windows10/3"
         xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
         IgnorableNamespaces="uap uap3 rescap">
  <Identity Name="$OptionalIdentityName" Publisher="$([Security.SecurityElement]::Escape($Publisher))" Version="$PackageVersion" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>$displayName</DisplayName>
    <PublisherDisplayName>$([Security.SecurityElement]::Escape($PublisherDisplayName))</PublisherDisplayName>
    <Logo>Assets\StoreLogo.png</Logo>
  </Properties>
  <Resources>
    <Resource Language="en-US" />
    <Resource Language="de-DE" />
  </Resources>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19045.0" MaxVersionTested="10.0.19045.0" />
    <uap3:MainPackageDependency Name="$mainName" />
  </Dependencies>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
"@

$outputParent = Split-Path -Parent $output
$null = New-Item -ItemType Directory -Path $outputParent -Force
$temporary = Join-Path $outputParent ('.lastbrowser-local-ai-msix-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $temporary
try {
    $manifestPath = Join-Path $temporary 'AppxManifest.xml'
    $mappingPath = Join-Path $temporary 'mapping.txt'
    $archive = Join-Path $temporary 'Lastbrowser-LocalAI.msix'
    [IO.File]::WriteAllText($manifestPath, $manifest, [Text.UTF8Encoding]::new($false))

    Add-Type -AssemblyName System.Drawing
    $logo = [Drawing.Image]::FromFile((Join-Path $repo 'assets\store\store-logo-1080.png'))
    try {
        $logoPath = Join-Path $temporary 'StoreLogo.png'
        $bitmap = [Drawing.Bitmap]::new(50, 50)
        try {
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            try {
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.DrawImage($logo, 0, 0, 50, 50)
            } finally {
                $graphics.Dispose()
            }
            $bitmap.Save($logoPath, [Drawing.Imaging.ImageFormat]::Png)
        } finally {
            $bitmap.Dispose()
        }
    } finally {
        $logo.Dispose()
    }

    $mapping = [System.Collections.Generic.List[string]]::new()
    [void]$mapping.Add('[Files]')
    [void]$mapping.Add(('"{0}" "AppxManifest.xml"' -f $manifestPath))
    [void]$mapping.Add(('"{0}" "Assets\StoreLogo.png"' -f (Join-Path $temporary 'StoreLogo.png')))

    foreach ($engineDir in $engineDirs) {
        $enginePrefix = $engineDir.FullName.TrimEnd('\') + '\'
        $packagePrefix = ($engineDir.Relative -replace '/', '\')
        foreach ($item in (Get-ChildItem -LiteralPath $engineDir.FullName -Recurse -Force | Sort-Object FullName)) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Unexpected link in optional package: $($item.FullName)"
            }
            if ($item.PSIsContainer) { continue }
            if ($item.Extension -ieq '.sys') { throw "Drivers cannot be shipped in the optional MSIX: $($item.FullName)" }
            $relative = $item.FullName.Substring($enginePrefix.Length)
            [void]$mapping.Add(('"{0}" "{1}\{2}"' -f $item.FullName, $packagePrefix, $relative))
        }
    }

    [IO.File]::WriteAllLines($mappingPath, $mapping.ToArray(), [Text.Encoding]::Unicode)
    & $makeAppxFile.FullName pack /f $mappingPath /p $archive /h SHA256 | Select-Object -Last 15
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with exit code $LASTEXITCODE." }
    [IO.File]::Move($archive, $output)
    Write-Output "Unsigned Local-AI Optional MSIX $PackageVersion created at $output"
    Write-Output "MainPackageDependency=$MainIdentityName OptionalIdentity=$OptionalIdentityName"
} finally {
    foreach ($name in @('AppxManifest.xml', 'mapping.txt', 'Lastbrowser-LocalAI.msix', 'StoreLogo.png')) {
        $temporaryFile = Join-Path $temporary $name
        if (Test-Path -LiteralPath $temporaryFile -PathType Leaf) { Remove-Item -LiteralPath $temporaryFile }
    }
    if ((Test-Path -LiteralPath $temporary) -and -not (Get-ChildItem -LiteralPath $temporary -Force)) {
        Remove-Item -LiteralPath $temporary
    }
}
