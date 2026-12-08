# Zielbild: Post-Quantum Vault für LastBrowser

**Status:** Verbindliche Umsetzungsvorgabe an den Hauptagenten  
**Suite:** `lb-pq-v1`  
**Bezieht sich auf:** lokale Secrets (Provider-Keys, Space-Keys, Password-Vault, Backup) — nicht auf selbstgebautes TLS

---

## 1. Leitidee

LastBrowser bekommt einen **TPM-rooted, hybrid-post-quantensicheren Crypto Core**.

- Rohkeys existieren **nur** im Crypto Core (Electron Main / native Helper).
- Renderer und Sidekick sehen **keine Rohsecrets** — nur kurzlebige Capabilities.
- Auf Disk liegen ausschließlich versionierte Ciphertext-Blobs.
- TLS/PQ-TLS bleibt Chromium/Electron; kein eigener TLS-Stack.
- **Optional:** Hardware-Security-Key (YubiKey) im Modus **B** — der Stick trägt einen kryptografischen Schlüsselanteil am Unlock, nicht nur einen Präsenz-Nachweis (Modus A / reine FIDO-Türklingel ist **nicht** Ziel).

---

## 2. Algorithmen (`lb-pq-v1`)

| Rolle | Vorgabe |
|---|---|
| KEM | **ML-KEM-768 + X25519** (hybrid, beide Pflicht) |
| KDF | **HKDF-SHA-384** |
| AEAD | Dual: innen **XChaCha20-Poly1305**, außen **AES-256-GCM** (Suite darf `single:chacha` als Fallback flaggen) |
| Passphrase | **Argon2id** (64 MiB, t=3, p=4) |
| Signaturen (Updates/Skills, separat) | **Ed25519 + ML-DSA-65** hybrid |

Symmetric AEAD bleibt Teil von SOTA. Das PQ-Stück ist der **hybride Wrap/KEM**. Dual-AEAD adressiert Defense-in-Depth / Nation-State-Misstrauen gegenüber einer einzelnen Primitive.

---

## 3. Architektur

```
Renderer / Sidekick          IPC (Capabilities only)         Crypto Core
(untrusted)           ←─────────────────────────────→   Electron main / native
                                                         + TPM seal
                                                              │
                                                              ▼
                                                    %APPDATA%\Lastbrowser\vault\
                                                    (LBV2 blobs only)
```

### Key-Hierarchie

```
DeviceRoot          ← TPM-2.0 sealed (32 bytes)
VaultMaster         ← hybrid HPKE wrap(
                        DeviceRoot
                        [, PassphraseKDF]
                        [, YubiKeyShare]      ← optional, Modus B
                      )
  ├─ k_passwords    = HKDF(VM, "lb/v1/passwords")
  ├─ k_providers    = HKDF(VM, "lb/v1/providers")
  ├─ k_spaces/{id}  = HKDF(VM, "lb/v1/spaces/"+id)
  ├─ k_backup       = HKDF(VM, "lb/v1/backup")
  └─ k_caps         = HKDF(VM, "lb/v1/capabilities")
```

**YubiKeyShare (optional, Modus B):** aus FIDO2 **hmac-secret** (bevorzugt) oder YubiKey **PIV** abgeleiteter 32-Byte-Anteil. Ohne diesen Anteil ist `VaultMaster` kryptografisch nicht entpackbar, sobald der Faktor registriert ist. Reine WebAuthn-Assertion ohne Key-Material (Modus A) ist kein Ersatz.

### Bestehende Anknüpfungspunkte (ersetzen/erweitern, nicht parallel liegen lassen)

- `apps/desktop/src/main/password-vault.ts` (`safeStorage`) → LBV2 + Core
- `apps/desktop/src/main/space-key-envelope.ts` (v1 Argon2id/AES-GCM) → Migration nach LBV2
- Windows Space/TPM-Pfade (`windows-space-vault*`, TPM NV) → DeviceRoot-Anker wiederverwenden
- Sidekick Provider-Credentials / `auth.json`-Nähe → keine Klartext-Keys; nur Blobs + IPC-Broker

---

## 4. Blob-Format (`LBV2`)

```
magic      : "LBV2"                         (4 B)
suite      : u16                            (1 = lb-pq-v1)
kind       : u8                             (1=provider 2=space 3=password 4=backup 5=cap 6=unlock-policy)
key_id     : 16 B
epoch      : u32
kem_ct     : X25519_ct || ML-KEM-768_ct
nonce_o    : 12 B                           (AES-GCM)
nonce_i    : 24 B                           (XChaCha20)
aad_hash   : 48 B                           (SHA-384 over canonical AAD)
ciphertext : bytes
tags       : inner + outer AEAD tags
```

**AAD (canonical JSON, sorted keys):**  
`{v, suite, kind, key_id, epoch, space_id?, provider_id?, profile_id?}`

**Hybrid Wrap:**

```
ss_x = X25519(sk_e, pk_device)
ss_k = ML-KEM-Decaps(sk_device_kem, ct_kem)
prk  = HKDF-Extract(salt=key_id||epoch, ikm=ss_x||ss_k[||argon2][||yubi_share])
k_out = HKDF-Expand(prk, "lb/v1/wrap/"+kind, 64) → k_aes(32) || k_chacha(32)
```

Wenn Unlock-Policy `require_yubikey_b=true`: `yubi_share` ist **Pflicht** im IKM; fehlender/falscher Share → Fail-closed (kein Fallback auf „nur TPM“).

---

## 5. IPC-Capabilities (Vertragsfläche)

Erlaubt u. a.:

- `seal` / `unseal_to_core_only`
- `use_provider_key` `{ provider_id, purpose, ttl_ms, session_id }` → `{ cap_id, expires_at }`
- `unlock_space` / `export_backup` / `rotate`
- `register_yubikey_b` / `remove_yubikey_b` / `unlock_with_yubikey_b` (nur Crypto Core; CTAP2/PIV im Main)

**Verboten:** `get_raw_key`, Spiegeln von Keys in den Python-/Sidekick-Prozess, Export von `YubiKeyShare` oder hmac-secret Rohbytes an Renderer/Sidekick.

Core injiziert Upstream-Credentials selbst oder über einen lokalen Proxy mit Einmal-Token.

---

## 6. Unlock & Migration

1. TPM unseal `DeviceRoot`
2. Optional Passphrase → Argon2id → in HKDF-IKM mischen
3. Optional (wenn registriert): YubiKey Modus B → `YubiKeyShare` (hmac-secret oder PIV) → in HKDF-IKM mischen
4. Unwrap `VaultMaster`
5. Domain Keys lazy; Idle-Lock + zeroize (Ziel: ~15 min)

**YubiKey optional:** Ohne Registrierung unverändert TPM (+ Passphrase). Nach Registrierung gilt die gewählte Policy (typisch: Key-Anteil **zusätzlich** zu TPM; Passphrase weiter empfohlen).

**Recovery (Pflicht bei Modus B):** Beim Registrieren Recovery-Passphrase oder Recovery-Codes erzeugen und als `kind=4`-taugliches Backup sichern. Key verloren ohne Recovery → Vault nicht öffnbar (bewusst).

**Migration:** v1 (`safeStorage` / space-envelope v1) bei erfolgreichem Unlock → Re-Seal als `LBV2`; Verify-Roundtrip; erst dann alte Blobs entfernen. Fail-closed wenn Suite/TPM/KEM fehlt.

---

## 7. Umsetzungsphasen (für den Hauptagenten)

### Phase A — Fundament (MVP)
1. `apps/desktop/src/main/crypto-core/` anlegen (KEM, HPKE-Wrap, hierarchy, zeroize)
2. ML-KEM Binding (liboqs / WASM / gepflegte ML-KEM-Lib) im Main-Process
3. LBV2 Blob encode/decode + Testvektoren
4. Provider-Keys über Core statt Klartext/`auth.json`-Rohpfad

### Phase B — Spaces & Passwords
5. `space-key-envelope` v1 → LBV2 Migration
6. `password-vault` auf LBV2 + Core umstellen (Windows weiter TPM/OS-Bindung nutzen)
7. Idle-Lock / unlock UX

### Phase C — Härtung
8. Capability-IPC Ende-zu-Ende (Sidekick ohne Raw Key)
9. Dual-AEAD default, Memory-Härtung (`mlock`/zeroize)
10. Backup-Export `kind=4` (Passphrase + hybrid HPKE)
11. Privacy/Docs: „at-rest hybrid ML-KEM; TLS via Chromium“

### Phase D — Optional: YubiKey Modus B (Schlüsselanteil)
12. CTAP2 **hmac-secret** (bevorzugt) oder PIV-Anbindung im Crypto Core
13. Unlock-Policy-Blob (`kind=6`): Credential-ID, salt/handle, `require_yubikey_b`, Recovery-Hinweis
14. Access-Lock UX: „Security Key registrieren / berühren“; ohne Key unverändert Passwort+TPM
15. Recovery-Passphrase/-Codes **erzwingen** bei Registrierung; Remove-Key nur nach erfolgreichem Re-Wrap ohne Share
16. Tests: ohne Key fail-closed wenn required; mit Key roundtrip; Share nie im Renderer

**Nicht Ziel von Phase D:** Modus A (reine FIDO-Präsenz ohne Key-Material) als Vault-Faktor.

### Explizit nicht in Phase A–D
- Eigenes TLS
- Chromium-Cookie-Store ersetzen
- Cloud-Sync / IdP-Login mit YubiKey
- SECURITY.md-Template-Kosmetik ohne Vault-Lieferung

---

## 8. Done-Kriterien

- [ ] Kein Provider-Key als Klartext auf Disk oder in Sidekick-Memory
- [ ] Compromised Renderer / DNS-Rebinding kann `VaultMaster` nicht exportieren
- [ ] Wrap/Unwrap-, Dual-AEAD- und Migrations-Tests grün
- [ ] `python -m compileall` / relevante Desktop-Tests grün für geänderte Flächen
- [ ] Öffentlicher Privacy-Satz zur at-rest-PQ-Suite dokumentiert
- [ ] (Phase D) Mit registriertem YubiKey B: Unlock ohne Share unmöglich; Recovery dokumentiert und getestet

---

## 9. Arbeitsanweisung an den Hauptagenten

1. Dieses Dokument als verbindliches Zielbild behandeln.
2. Auf aktuellem Release-/Arbeitsbranch umsetzen (nicht gegen veralteten Default divergieren, ohne Abgleich mit Store-Linie).
3. AGENTS.md beachten: Sidekick in-tree editieren; keine externen Sync-/Patch-Skripte.
4. Atomic: Desktop-IPC + Vault + Sidekick-Credential-Pfade zusammen liefern.
5. Zuerst Phase A landbar machen (PR mit Tests), dann B/C; **Phase D optional nach C**, aber Spec jetzt schon einplanen (IKM-Slot `yubi_share`, `kind=6`).

**Quelle der Produktentscheidung:** Side-Chat Spezifikation (SOTA hybrid ML-KEM vault, Dual-AEAD, Capability-IPC, optional YubiKey Modus B), übernommen als Umsetzungs-Zielbild.
