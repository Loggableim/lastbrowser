[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$ElectronArchive,
    [ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ElectronArchiveSha256,
    [switch]$VmpSign,
    # Default Store payload is slim: engines download on first Local-AI use (prepare_engine).
    # Pass -IncludeLocalAiEngines only for a fat offline payload. Related-Set optional MSIX is parked (Engage/MSA blocked).
    [switch]$IncludeLocalAiEngines,
    # Backward-compatible alias for slim (now the default when IncludeLocalAiEngines is off).
    [switch]$OmitLocalAiEngines
)
$omitLocalAi = $OmitLocalAiEngines -or -not $IncludeLocalAiEngines

$ErrorActionPreference = 'Stop'
$appDirectory = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$repoDirectory = (Resolve-Path -LiteralPath (Join-Path $appDirectory '../..')).Path
$output = [IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $output) { throw 'Use a new Windows payload output directory' }
$builder = Join-Path $repoDirectory 'node_modules/.bin/electron-builder.cmd'
if (-not (Test-Path -LiteralPath $builder -PathType Leaf)) { throw 'Install the repository npm dependencies first' }

$config = (Get-Content -LiteralPath (Join-Path $appDirectory 'package.json') -Raw | ConvertFrom-Json).build
if ($ElectronArchive) {
    $archive = Get-Item -LiteralPath $ElectronArchive
    if ($archive.PSIsContainer -or $archive.Name -cne "electron-v$($config.electronVersion)-win32-x64.zip") {
        throw 'Supply the verified Windows x64 Electron archive for the pinned version.'
    }
    if (-not $ElectronArchiveSha256 -or (Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash -ine $ElectronArchiveSha256) {
        throw 'The Electron archive must match the official release SHA-256.'
    }
    $config | Add-Member -NotePropertyName electronDist -NotePropertyValue $archive.FullName
}
$config.directories.output = $output
# Electron Builder normalizes the top-level allowlist separately. A Windows list
# containing only exclusions would become a second matcher that includes everything.
$config.files = @($config.files) + @($config.win.files)
$config.win.PSObject.Properties.Remove('files')
$config | Add-Member -NotePropertyName forceCodeSigning -NotePropertyValue $false -Force
$config.win.signAndEditExecutable = $false
$config.win.PSObject.Properties.Remove('azureSignOptions')
$config.afterPack = Join-Path $appDirectory $config.afterPack
$config.afterSign = $null
$configPath = Join-Path ([IO.Path]::GetTempPath()) ("lastbrowser-store-payload-" + [guid]::NewGuid() + '.json')
$config | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath $configPath -Encoding utf8

$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
Push-Location $appDirectory
try {
    $openCodeSource = Join-Path $repoDirectory 'services/sidekick/vendor/opencode/opencode.exe'
    $openCodeStaged = Test-Path -LiteralPath $openCodeSource -PathType Leaf
    & node 'scripts/verify-staged-opencode.mjs' $openCodeSource
    if ($LASTEXITCODE -ne 0) { throw 'The staged OpenCode client failed integrity verification.' }
    if (-not $omitLocalAi) {
        & node scripts/prepare-local-model-engines.mjs --verify $repoDirectory
        if ($LASTEXITCODE -ne 0) { throw 'The staged Local AI engine inventory is incomplete or invalid.' }
    } else {
        $config.extraResources = @($config.extraResources | Where-Object {
            -not ($_.from -eq 'runtime/local-ai' -or $_.to -eq 'apps/desktop/runtime/local-ai')
        })
        $config | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath $configPath -Encoding utf8
        Write-Output 'Store slim payload: Local-AI engines omitted (on-demand prepare_engine).'
    }
    foreach ($step in @('prepare:python', 'prepare:space-runtime', 'build')) {
        & npm.cmd run $step
        if ($LASTEXITCODE -ne 0) { throw "$step failed with exit code $LASTEXITCODE" }
    }
    & $builder --dir --win --x64 --publish never --config $configPath
    if ($LASTEXITCODE -ne 0) { throw "Windows payload build failed with exit code $LASTEXITCODE" }
    $openCodePackaged = Join-Path $output 'win-unpacked/resources/services/sidekick/vendor/opencode/opencode.exe'
    if ($openCodeStaged -and -not (Test-Path -LiteralPath $openCodePackaged -PathType Leaf)) { throw 'The staged OpenCode client is missing from the Windows payload.' }
    & node 'scripts/verify-staged-opencode.mjs' $openCodePackaged
    if ($LASTEXITCODE -ne 0) { throw 'The packaged OpenCode client failed integrity verification.' }
    $packagedResources = Join-Path $output 'win-unpacked/resources'
    if (-not $omitLocalAi) {
        & node scripts/prepare-local-model-engines.mjs --verify $packagedResources
        if ($LASTEXITCODE -ne 0) { throw 'The packaged Local AI engine inventory is incomplete or invalid.' }
    } else {
        $bundledEngines = Join-Path $packagedResources 'apps\desktop\runtime\local-ai'
        if (Test-Path -LiteralPath $bundledEngines) {
            throw 'Store slim payload still contains Local-AI engines under resources.'
        }
        Write-Output 'Store slim payload verified without bundled Local-AI engines.'
    }
    if ($VmpSign) {
        # Electron Builder skips afterSign for this unsigned Windows payload.
        $env:EVS_REQUIRED = '1'
        $env:EVS_NO_ASK = '1'
        & node (Join-Path $PSScriptRoot 'evs-sign.cjs') (Join-Path $output 'win-unpacked')
        if ($LASTEXITCODE -ne 0) { throw "Widevine VMP signing failed with exit code $LASTEXITCODE" }
    }
} finally {
    Pop-Location
    Remove-Item -LiteralPath $configPath -ErrorAction Stop
}
