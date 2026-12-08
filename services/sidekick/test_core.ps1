# ============================================================================
# Legacy remote install core test — DISABLED (Daybreak remediation)
# ============================================================================

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  test_core.ps1 is disabled." -ForegroundColor Yellow
Write-Host "  LastBrowser Windows installs are Microsoft Store / MSIX only." -ForegroundColor Cyan
Write-Host "  Refusing remote download of install.ps1 from mutable refs." -ForegroundColor Yellow
Write-Host ""

exit 2
