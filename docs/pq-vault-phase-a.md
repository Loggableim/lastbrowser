# PQ Vault Phase A notes

Binding Zielbild: [`pq-vault-zielbild.md`](./pq-vault-zielbild.md) (`lb-pq-v1`).

## Shipped in Phase A

- `apps/desktop/src/main/crypto-core/` — KEM, dual-AEAD, HKDF hierarchy, LBV2, zeroize, IPC capabilities
- Disk layout: `%APPDATA%\Lastbrowser\vault\` (`meta/`, `providers/*.lbv2`, …)
- Provider keys sealed as LBV2; renderer gets capabilities / vault refs only
- DeviceRoot sealed with Electron `safeStorage` (DPAPI on Windows)

## Planned in Phase A (not fully shipped)

- Wrap IKM accepts optional `yubi_share` (32 B); `requireYubiShare` fails closed
- `KIND.unlockPolicy = 6` reserved
- IPC stubs: `register_yubikey_b` / `remove_yubikey_b` / `unlock_with_yubikey_b` / forbid share export

## Explicitly deferred

| Item | Phase |
|---|---|
| TPM-2.0 NV seal of DeviceRoot | B/C — Phase A uses `os-safeStorage` placeholder |
| Password vault → LBV2 migration | B |
| Space-key-envelope v1 → LBV2 | B |
| Idle-lock UX | B |
| Full Sidekick E2E without any in-process key injection | C |
| Backup export `kind=4` UX | C |
| YubiKey Modus B CTAP2 hmac-secret / PIV + Recovery UX | D |

Do **not** claim TPM-complete DeviceRoot sealing until Phase B/C lands the TPM path (reusing `windows-space-vault*` hooks where practical).
Do **not** claim YubiKey Modus B unlock until Phase D.
