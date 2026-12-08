# ============================================================================
# Sidekick standalone launcher (NEUTRALIZED)
# ============================================================================
# Previously prepared a local venv via unpinned `uv pip install` / `pip install`
# and started a standalone WebUI. Standalone Sidekick is no longer a supported
# product — Sidekick runs only inside LastBrowser (desktop-issued capabilities).
#
# Do not re-enable network dependency installs or standalone WebUI bootstrap.
# ============================================================================

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  ============================================================" -ForegroundColor DarkCyan
Write-Host "   Sidekick standalone launcher" -ForegroundColor Cyan
Write-Host "  ============================================================" -ForegroundColor DarkCyan
Write-Host ""
Write-Host "  This legacy launcher is disabled." -ForegroundColor Yellow
Write-Host ""
Write-Host "  Refused paths:" -ForegroundColor Yellow
Write-Host "    - unpinned uv/pip install of Sidekick extras" -ForegroundColor Gray
Write-Host "    - standalone WebUI / gateway bootstrap" -ForegroundColor Gray
Write-Host ""
Write-Host "  Supported runtime:" -ForegroundColor Cyan
Write-Host "    LastBrowser desktop shell only (in-tree Sidekick)." -ForegroundColor White
Write-Host ""
Write-Host "  Developers: use apps/desktop packaging and the bundled" -ForegroundColor Gray
Write-Host "  Python runtime. Do not re-enable this script." -ForegroundColor Gray
Write-Host ""

exit 2
