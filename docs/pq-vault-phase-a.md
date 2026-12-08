# PQ Vault Phase A notes

Binding Zielbild: [`pq-vault-zielbild.md`](./pq-vault-zielbild.md) (`lb-pq-v1`).

## Shipped in Phase A

- `apps/desktop/src/main/crypto-core/` — KEM, dual-AEAD, HKDF hierarchy, LBV2, zeroize, IPC capabilities
- Disk layout: `%APPDATA%\Lastbrowser\vault\` (`meta/`, `providers/*.lbv2`, …)
- Provider keys sealed as LBV2; renderer gets capabilities / vault refs only
- DeviceRoot sealed with Electron `safeStorage` (DPAPI on Windows)

## Explicitly deferred

| Item | Phase |
|---|---|
| TPM-2.0 NV seal of DeviceRoot | B/C — Phase A uses `os-safeStorage` placeholder |
| Password vault → LBV2 migration | B |
| Space-key-envelope v1 → LBV2 | B |
| Idle-lock UX | B |
| Full Sidekick E2E without any in-process key injection | C |
| Backup export `kind=4` UX | C |

Do **not** claim TPM-complete DeviceRoot sealing until Phase B/C lands the TPM path (reusing `windows-space-vault*` hooks where practical).
