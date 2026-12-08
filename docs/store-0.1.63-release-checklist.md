# Microsoft Store — 0.1.63 release checklist

**Branch:** `release/0.1.63` (tip includes #389 PQ Vault + Daybreak, #390 rescan Highs)  
**PR:** https://github.com/Loggableim/lastbrowser/pull/388  
**App version:** `0.1.63` → MSIX package version `1.1.63.0`  
**Product draft:** LastBrowser Beta · [Partner Center](https://partner.microsoft.com/de-de/dashboard/products/9NJX1T2KXDM3/overview)

## Done in repo

- [x] Version bump 0.1.63 (root + desktop + lockfile)
- [x] CHANGELOG 0.1.63 (Store + security + PQ)
- [x] `npm run verify:store` — **36 PASS / 0 FAIL** (2026-12-08)
- [x] Security remediations merged (#389, #390)
- [x] Privacy pages note hybrid PQ at-rest (`lb-pq-v1`)
- [x] Blog deep-dive DE/EN published in tree

## Blocked / human next

1. **Stage Local-AI engines** until `npm --workspace apps/desktop run verify:local-ai` passes  
   (`prepare:local-model-engines -- --source <verified-acquisition-dir>`)
2. **Build payload + MSIX** (Partner Center identity values exact):
   ```powershell
   npm --workspace apps/desktop run package:store:payload -- -OutputDirectory $payloadDirectory
   npm --workspace apps/desktop run package:store:msix -- `
     -AppDirectory (Join-Path $payloadDirectory 'win-unpacked') `
     -OutputPath $outputPath `
     -IdentityName $identityName -Publisher $publisher `
     -PublisherDisplayName $publisherDisplayName `
     -ProductDisplayName 'LastBrowser Beta'
   .\scripts\verify-store-readiness.ps1 -MsixPath $outputPath ...
   ```
3. Fresh-profile smoke + optional WACK on a clean Windows machine  
4. Refresh Store screenshots against this exact build if localization gaps remain  
5. Upload MSIX in Partner Center **Packages**; do not click Submit until Daybreak re-scan on `3fa57c22` (or newer) is accepted  
6. Publish updated public privacy/blog pages with the release

## Explicit non-goals for this candidate

- Claiming TPM-complete DeviceRoot (Phase B/C)
- Claiming YubiKey Mode B hardware UX (Phase D)
- Re-enabling legacy remote install bootstrap
