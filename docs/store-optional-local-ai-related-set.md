# Store Local-AI size: slim main + on-demand engines

## Active path (2026-12-09)

Engage Center / Optional Packages allowlisting is **blocked for this MSA**
(Login Engage Center / workspace access does not complete). Do not block Store
shipping on Related Sets.

**Ship a slim main MSIX** (~278 MB Local-AI engines **not** bundled). First Local-AI
use downloads pinned engines via existing `prepare_engine()` (GitHub allowlist +
SHA-256 + VC++ CRT) into `%APPDATA%\...\local-ai\cache\engines\` after the same
consent already used for model downloads.

```powershell
# Slim is the default for package:store:payload / package:store:msix
npm --workspace apps/desktop run package:store:payload -- -OutputDirectory <new-dir>
npm --workspace apps/desktop run package:store:msix -- `
  -AppDirectory <win-unpacked> -OutputPath <new-slim.msix> `
  -IdentityName CIDAPPS.LastBrowserBeta `
  -Publisher "CN=7598CF2E-94F5-4D58-A272-1FEC251CA86E" `
  -PublisherDisplayName CIDAPPS

# Fat offline payload only if explicitly needed:
npm --workspace apps/desktop run package:store:payload:full -- -OutputDirectory <new-dir>
```

Runtime resolution order ([`store_engines.py`](../services/sidekick/runtime/local_ai/store_engines.py)):

1. Bundled `resources/apps/desktop/runtime/local-ai/...` (fat builds)
2. Optional package `LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT` (parked Related-Set)
3. User cache via `prepare_engine`

## Parked: Related-Set Optional Package

Scaffolding remains for when Microsoft allowlists Optional Packages:

- Optional identity: `CIDAPPS.LastBrowserBeta.LocalAiEngines`
- Durable add-on: product ID `LocalAiEngines` · Store ID **`9PK7QM344RPV`**
- Build: `npm --workspace apps/desktop run package:store:local-ai-optional -- ...`
- Ticket draft: `%USERPROFILE%\Documents\lastbrowser-release-artifacts\0.1.64\optional-packages-support-ticket.txt`
- MSA support URL (often broken):  
  `https://engagecenter.microsoft.com/f8cdef31-a31e-4b4a-93e4-5f571e91255a/#view/Microsoft_AzureCXP_EngageHub/EngageHubMenu.MenuView/targetExperience/sfb/sapId/bc9d4067-7218-61b9-1d2c-68ae591acf9d`

Do not upload an optional engine MSIX until Partner Center shows **Enable package upload**.
