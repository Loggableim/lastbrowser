# Microsoft Store — 0.1.64 release checklist

**Branch:** `release/0.1.64`  
**App version:** `0.1.64` → MSIX package version `1.1.64.0`  
**Product draft:** LastBrowser Beta · [Partner Center](https://partner.microsoft.com/de-de/dashboard/products/9NJX1T2KXDM3/overview)

## Done in repo

- [x] Version bump 0.1.64 (root, desktop, lockfile)
- [x] CHANGELOG + offline What's New in eight UI languages
- [x] Daybreak packages published in the site tree (DE/EN):
  - `/blog/daybreak-loopback-0-1-64/`
  - `/blog/daybreak-secrets-0-1-64/`
  - `/blog/daybreak-agent-0-1-64/`
  - `/blog/daybreak-updates-0-1-64/`
- [x] Changelog and security page point at those posts

## Blocked before Partner Center upload

1. Stage pinned Local-AI engines until `npm --workspace apps/desktop run verify:local-ai` passes.
2. Build payload + MSIX with the existing Store identity:
   ```powershell
   npm --workspace apps/desktop run package:store:payload -- -OutputDirectory $payloadDirectory
   npm --workspace apps/desktop run package:store:msix -- `
     -AppDirectory (Join-Path $payloadDirectory 'win-unpacked') `
     -OutputPath $outputPath `
     -IdentityName $identityName -Publisher $publisher `
     -PublisherDisplayName $publisherDisplayName `
     -ProductDisplayName 'LastBrowser Beta'
   npm run verify:store
   ```
3. Upload the MSIX under Partner Center **Packages**. Do not submit until a Daybreak rescan of this commit is accepted.
4. Deploy `lastbrowser.com` from this commit so the four posts and the changelog entry are the public pages.

## Explicit non-goals

- GitHub Actions pinned to full commit SHAs
- End-to-end PyPI hash pins with a secretless signing job
- OS-keyring mail passwords (Fernet on disk is the shipped design)
- Claiming the Store listing is live before the MSIX upload
