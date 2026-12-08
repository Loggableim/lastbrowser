import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { KIND } from './constants.js';
import type { CryptoCore } from './core.js';
import { denyGetRawKey } from './capabilities.js';
import {
  exportYubiShare,
  registerYubikeyB,
  removeYubikeyB,
  unlockWithYubikeyB
} from './yubikey-b.js';

export type VaultIpcTrust = {
  /** Recheck that the sender is the trusted shell before mutating vault state. */
  assertTrusted: (event: IpcMainInvokeEvent) => void;
};

/**
 * Register PQ Vault Phase A IPC capabilities.
 * Forbidden: get_raw_key (and any alias that would export raw secrets to renderer).
 */
export function registerVaultIpc(
  ipcMain: IpcMain,
  core: CryptoCore,
  trust: VaultIpcTrust
): void {
  ipcMain.handle('lastbrowser:vault:status', async (event) => {
    trust.assertTrusted(event);
    await core.ensureUnlocked();
    return {
      ok: true,
      suite: 'lb-pq-v1',
      phase: 'A',
      vaultRoot: core.root,
      deviceRoot: core.sealInfo
    };
  });

  ipcMain.handle('lastbrowser:vault:seal', async (event, request: unknown) => {
    trust.assertTrusted(event);
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid seal request');
    const body = request as {
      kind?: number;
      plaintextBase64?: string;
      providerId?: string;
      spaceId?: string;
      profileId?: string;
    };
    if (typeof body.plaintextBase64 !== 'string' || !body.plaintextBase64) throw new Error('plaintext required');
    const kind = typeof body.kind === 'number' ? body.kind : KIND.provider;
    const plaintext = Buffer.from(body.plaintextBase64, 'base64');
    try {
      const sealed = await core.seal({
        kind: kind as typeof KIND.provider,
        plaintext,
        providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
        spaceId: typeof body.spaceId === 'string' ? body.spaceId : undefined,
        profileId: typeof body.profileId === 'string' ? body.profileId : undefined
      });
      // Return ciphertext blob metadata only — plaintext never echoed.
      return {
        ok: true,
        keyIdHex: sealed.keyIdHex,
        mode: sealed.mode,
        ciphertextBase64: sealed.bytes.toString('base64')
      };
    } finally {
      plaintext.fill(0);
    }
  });

  ipcMain.handle('lastbrowser:vault:unseal_to_core_only', async (event, request: unknown) => {
    trust.assertTrusted(event);
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid unseal request');
    const body = request as {
      ciphertextBase64?: string;
      providerId?: string;
      spaceId?: string;
      profileId?: string;
    };
    if (typeof body.ciphertextBase64 !== 'string') throw new Error('ciphertext required');
    const blob = Buffer.from(body.ciphertextBase64, 'base64');
    const meta = await core.unsealToCoreOnly(blob, {
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      spaceId: typeof body.spaceId === 'string' ? body.spaceId : undefined,
      profileId: typeof body.profileId === 'string' ? body.profileId : undefined
    });
    // Intentionally omit plaintext — Core-only.
    return { ok: true, ...meta };
  });

  ipcMain.handle('lastbrowser:vault:use_provider_key', async (event, request: unknown) => {
    trust.assertTrusted(event);
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid capability request');
    const body = request as {
      provider_id?: string;
      providerId?: string;
      purpose?: string;
      ttl_ms?: number;
      ttlMs?: number;
      session_id?: string;
      sessionId?: string;
    };
    const providerId = String(body.provider_id || body.providerId || '').trim();
    const purpose = String(body.purpose || '').trim();
    const sessionId = String(body.session_id || body.sessionId || '').trim();
    const ttlMs = Number(body.ttl_ms ?? body.ttlMs ?? 60_000);
    if (!providerId || !purpose || !sessionId) throw new Error('provider_id, purpose, and session_id are required');
    const cap = await core.useProviderKey({ providerId, purpose, ttlMs, sessionId });
    return { ok: true, cap_id: cap.capId, expires_at: cap.expiresAt };
  });

  ipcMain.handle('lastbrowser:vault:seal_provider_key', async (event, request: unknown) => {
    trust.assertTrusted(event);
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid provider seal request');
    const body = request as { providerId?: string; apiKey?: string; baseUrl?: string; profileId?: string };
    if (typeof body.providerId !== 'string' || typeof body.apiKey !== 'string') {
      throw new Error('providerId and apiKey are required');
    }
    const sealed = await core.sealProviderApiKey(body.providerId, body.apiKey, {
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      profileId: typeof body.profileId === 'string' ? body.profileId : undefined
    });
    // Never return apiKey.
    return {
      ok: true,
      providerId: sealed.providerId,
      keyIdHex: sealed.keyIdHex,
      vaultRef: sealed.vaultRef
    };
  });

  ipcMain.handle('lastbrowser:vault:migration_status', async (event) => {
    trust.assertTrusted(event);
    return { ok: true, ...core.migrationStatus() };
  });

  // Explicit forbidden surface — present so miswired preload calls fail closed.
  ipcMain.handle('lastbrowser:vault:get_raw_key', async () => denyGetRawKey());

  // Phase D stubs (Zielbild): register/remove/unlock Modus B — fail closed in Phase A.
  ipcMain.handle('lastbrowser:vault:register_yubikey_b', async (event) => {
    trust.assertTrusted(event);
    return registerYubikeyB();
  });
  ipcMain.handle('lastbrowser:vault:remove_yubikey_b', async (event) => {
    trust.assertTrusted(event);
    return removeYubikeyB();
  });
  ipcMain.handle('lastbrowser:vault:unlock_with_yubikey_b', async (event) => {
    trust.assertTrusted(event);
    return unlockWithYubikeyB();
  });
  ipcMain.handle('lastbrowser:vault:export_yubi_share', async () => exportYubiShare());
}
