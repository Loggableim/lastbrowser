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

1. [x] Pinned Local-AI engines verified (`llama-cpp-b11429`, `sd-cpp-964`).
2. [x] Space runtime staged; Python 3.12 wheelhouse + hash lock on `7d789e77`.
3. [x] Unsigned Store MSIX built:
   - File: `%USERPROFILE%\Documents\lastbrowser-release-artifacts\0.1.64\LastBrowser-0.1.64-store.msix`
   - Package version: `1.1.64.0`
   - Identity: `CIDAPPS.LastBrowserBeta` / `CN=7598CF2E-94F5-4D58-A272-1FEC251CA86E` / CIDAPPS / LastBrowser Beta
   - SHA-256: `F46AFC57CFCAC204D8CCE1E008FCF4636CA09D4F421E27C280BD4BC652ADC799`
4. [x] `npm run verify:store` → 37 PASS, 0 FAIL, 1 WARN (screenshot content provisional).
5. [x] Partner Center **Submission 4** draft created (Packages page open for upload).

## Still manual / gated

1. Drop `LastBrowser-0.1.64-store.msix` into Submission 4 → **Pakete**, then Save. (Browser automation cannot attach local files.)
2. Do **not** click **Zur Zertifizierung übermitteln** until a Daybreak rescan of this commit is accepted.
3. Deploy `lastbrowser.com` from this commit so the four posts and the changelog entry are the public pages.

## Explicit non-goals

- GitHub Actions pinned to full commit SHAs
- End-to-end PyPI hash pins with a secretless signing job
- OS-keyring mail passwords (Fernet on disk is the shipped design)
- Claiming the Store listing is live before the MSIX upload
