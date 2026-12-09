# Store Optional Package: Local-AI Related Set

## Goal

Keep the main LastBrowser Store MSIX slim by shipping pinned Local-AI engines
(~278 MB unpacked) in a Related-Set optional package that users install on demand
from the Microsoft Store after consent.

## Permission gate

Optional packages / Related Sets with executable code require Microsoft allowlisting.

- Ticket draft: `%USERPROFILE%\Documents\lastbrowser-release-artifacts\0.1.64\optional-packages-support-ticket.txt`
- Product: LastBrowser · Store ID `9NJX1T2KXDM3` · Identity `CIDAPPS.LastBrowserBeta`
- Optional package identity (planned): `CIDAPPS.LastBrowserBeta.LocalAiEngines`
- Durable add-on product ID: `LocalAiEngines` · Store ID: **`9PK7QM344RPV`**
- Support entry: Partner Center → KI-Assistent → Support ticket / [aka.ms/storedevsupport](https://aka.ms/storedevsupport)

Do not upload the optional package until Partner Center shows Durable add-on
**Enable package upload** / a Packages section for this add-on (not present as of 2026-12-09).

## Build commands

Main slim payload (no bundled engines):

```powershell
npm --workspace apps/desktop run package:store:payload -- `
  -OutputDirectory <new-dir> -OmitLocalAiEngines
# or
npm --workspace apps/desktop run package:store:payload:slim -- -OutputDirectory <new-dir>
```

Slim main MSIX:

```powershell
npm --workspace apps/desktop run package:store:msix -- `
  -AppDirectory <win-unpacked> `
  -OutputPath <new.msix> `
  -IdentityName CIDAPPS.LastBrowserBeta `
  -Publisher "CN=7598CF2E-94F5-4D58-A272-1FEC251CA86E" `
  -PublisherDisplayName CIDAPPS `
  -OmitLocalAiEngines
```

Optional Local-AI MSIX (engines still staged under `apps/desktop/runtime/local-ai`):

```powershell
npm --workspace apps/desktop run package:store:local-ai-optional -- `
  -OutputPath <new-local-ai.msix> `
  -MainIdentityName CIDAPPS.LastBrowserBeta `
  -OptionalIdentityName CIDAPPS.LastBrowserBeta.LocalAiEngines `
  -Publisher "CN=7598CF2E-94F5-4D58-A272-1FEC251CA86E" `
  -PublisherDisplayName CIDAPPS
```

## Runtime resolution

1. Packaged engines under `resources/apps/desktop/runtime/local-ai/...` (legacy full builds)
2. Optional package `InstallLocation` via `LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT`
3. User cache download via `prepare_engine` (non-Store / fallback)

Electron discovers the optional package with `Get-AppxPackage` and injects the
env var before spawning Sidekick (`apps/desktop/src/main/local-ai-optional-package.ts`).

## After allowlist

1. Create a free Durable add-on with package upload enabled.
2. Upload the optional Local-AI MSIX; record the add-on Store ID.
3. Wire `StoreContext.RequestDownloadAndInstallStorePackagesAsync` for in-app install.
4. Ship slim main + optional package as a Related Set on the next Store line (not blocking 0.1.64 certification).
