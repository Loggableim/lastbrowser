#!/usr/bin/env pwsh
# ============================================================================
# Sidekick v0.7.0 — GitHub Recovery Script
# ============================================================================
# Run this from a machine with working internet (Windows/macOS/Linux).
# Assumes you have a clone of Loggableim/sidekick-agent with push access.
#
# Usage:
#   ./scripts/publish-v0.7.0.ps1
# ============================================================================

$ErrorActionPreference = "Stop"

Write-Host "═══ Sidekick v0.7.0 — GitHub Recovery ═══" -ForegroundColor Cyan

# ── 1. Verify we are in the right repo ──
$remote = git remote -v 2>&1
if ($remote -notmatch "Loggableim/sidekick-agent") {
    Write-Error "Wrong repo — expected Loggableim/sidekick-agent"
    exit 1
}
Write-Host "✓ Correct repo: Loggableim/sidekick-agent" -ForegroundColor Green

# ── 2. Fetch and verify local state ──
git fetch origin
git log --oneline v0.5.0..v0.7.0 --left-right

Write-Host "`nReady to push. Review the commits above, then:" -ForegroundColor Yellow

# ── 3. Push all branches and tags ──
git push origin master --tags

if ($LASTEXITCODE -ne 0) {
    Write-Error "Push failed: $LASTEXITCODE"
    exit 1
}
Write-Host "✓ Push successful" -ForegroundColor Green

# ── 4. Verify tags on remote ──
$tags = git ls-remote --tags origin | Select-String "v0.7.0"
if ($tags) {
    Write-Host "✓ v0.7.0 tag verified on remote" -ForegroundColor Green
} else {
    Write-Error "v0.7.0 tag not found on remote"
    exit 1
}

# ── 5. Make repo public ──
gh repo edit Loggableim/sidekick-agent --visibility public

if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to set repo to public"
    exit 1
}
Write-Host "✓ Repo set to public" -ForegroundColor Green

# ── 6. Legacy irm|iex bootstrap is disabled (Daybreak) ──
Write-Host "Legacy install.ps1 remote bootstrap is neutralized (Store/MSIX only)." -ForegroundColor Yellow

# ── 7. Final distribution pointer ──
Write-Host ""
Write-Host "══════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  LASTBROWSER — STORE / MSIX ONLY" -ForegroundColor Cyan
Write-Host "══════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Install:  Microsoft Store / MSIX (legacy irm|iex disabled)" -ForegroundColor Green
Write-Host "  Uninstall: .\uninstall.ps1 [-RemoveUserData] from a local checkout" -ForegroundColor Green
Write-Host "  Repo:     https://github.com/Loggableim/lastbrowser" -ForegroundColor Green
Write-Host ""
