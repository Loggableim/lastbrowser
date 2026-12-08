# ============================================================================
# Sidekick / LastBrowser Windows installer (NEUTRALIZED)
# ============================================================================
# Legacy remote self-bootstrap (irm | iex, mutable-branch re-download, astral
# uv install.ps1 piped to iex) is intentionally disabled.
#
# Supported Windows distribution for LastBrowser is Microsoft Store / MSIX only.
# Do not use this script to provision a production install.
# ============================================================================

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  ============================================================" -ForegroundColor DarkCyan
Write-Host "   LastBrowser / Sidekick Windows installer" -ForegroundColor Cyan
Write-Host "  ============================================================" -ForegroundColor DarkCyan
Write-Host ""
Write-Host "  This legacy PowerShell bootstrap is disabled." -ForegroundColor Yellow
Write-Host ""
Write-Host "  Remote self-install paths are refused:" -ForegroundColor Yellow
Write-Host "    - irm ... | iex network bootstrap" -ForegroundColor Gray
Write-Host "    - mutable-branch re-download + elevation" -ForegroundColor Gray
Write-Host "    - piping astral.sh/uv/install.ps1 to iex" -ForegroundColor Gray
Write-Host ""
Write-Host "  Supported Windows installs:" -ForegroundColor Cyan
Write-Host "    Microsoft Store / MSIX packages only." -ForegroundColor White
Write-Host ""
Write-Host "  Developers: use the in-tree monorepo (apps/desktop) and" -ForegroundColor Gray
Write-Host "  Store packaging scripts. Do not re-enable network self-bootstrap." -ForegroundColor Gray
Write-Host ""

exit 2
