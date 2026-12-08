# ============================================================================
# Legacy remote install test — DISABLED (Daybreak remediation)
# ============================================================================
# This script previously downloaded install.ps1 from a mutable GitHub branch
# and executed it. That path is no longer supported.
# ============================================================================

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  test_sidekick_install.ps1 is disabled." -ForegroundColor Yellow
Write-Host "  LastBrowser Windows installs are Microsoft Store / MSIX only." -ForegroundColor Cyan
Write-Host "  Refusing remote irm|iex / mutable-branch install tests." -ForegroundColor Yellow
Write-Host ""

exit 2
