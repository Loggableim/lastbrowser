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

## Packaging status (local)

1. [x] Fat unsigned Store MSIX built (engines bundled) — keep as reference only:
   - File: `%USERPROFILE%\Documents\lastbrowser-release-artifacts\0.1.64\LastBrowser-0.1.64-store.msix`
   - SHA-256: `F46AFC57CFCAC204D8CCE1E008FCF4636CA09D4F421E27C280BD4BC652ADC799`
2. [x] Space runtime staged; Python 3.12 wheelhouse + hash lock on `7d789e77`.
3. [x] **Slim Store MSIX** rebuilt (no Local-AI engines; on-demand `prepare_engine`):
   - File: `%USERPROFILE%\Documents\lastbrowser-release-artifacts\0.1.64\LastBrowser-0.1.64-store-slim.msix`
   - Package version: `1.1.64.0`
   - SHA-256: `655C73C152562B9820F0595488407C75A2314E02ECB63DC8EDFAC3BEFF0206D0`
   - Size: ~443.4 MB (fat reference was ~547.9 MB)
4. [x] `npm run verify:store` → 37 PASS, 0 FAIL, 1 WARN (screenshot content provisional).
5. [x] Partner Center **Submission 4** draft created (Packages page open for upload).
6. [x] Optional Packages / Engage Center: **parked** (MSA login/workspace broken). Durable add-on `LocalAiEngines` / `9PK7QM344RPV` reserved; Related-Set upload waits. See `docs/store-optional-local-ai-related-set.md`.

## Still manual / gated

1. Drop `LastBrowser-0.1.64-store-slim.msix` into Submission 4 → **Pakete**, then Save. (Replace the fat package if already attached.)
2. Do **not** click **Zur Zertifizierung übermitteln** until a Daybreak rescan of this commit is accepted.
3. Deploy `lastbrowser.com` from this commit so the four posts and the changelog entry are the public pages.

## Explicit non-goals

- GitHub Actions pinned to full commit SHAs
- End-to-end PyPI hash pins with a secretless signing job
- OS-keyring mail passwords (Fernet on disk is the shipped design)
- Claiming the Store listing is live before the MSIX upload
