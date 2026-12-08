import type { SafeStorage } from 'electron';
import {
  clearCapabilities,
  denyGetRawKey,
  useProviderKeyCapability,
  assertProviderCapability
} from './capabilities.js';
import { DEVICE_ROOT_PHASE_A, lockVaultSession, unlockVaultSession, type UnlockedVaultSession } from './device-root.js';
import { planLegacyMigrations, type LegacyVaultSource } from './migration.js';
import { sealProviderKey, unsealProviderKeyToCore } from './provider-keys.js';
import { ensureVaultLayout, resolveVaultRoot } from './vault-store.js';
import { openLbv2, sealLbv2 } from './lbv2.js';
import { KIND, type BlobKind } from './constants.js';
import { zeroize } from './zeroize.js';

type SafeStorageLike = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>;

/**
 * Crypto Core façade for Electron main.
 * Raw keys never leave this boundary via IPC.
 */
export class CryptoCore {
  private session: UnlockedVaultSession | null = null;
  private readonly vaultRoot: string;

  constructor(
    private readonly userData: string,
    private readonly safeStorage: SafeStorageLike
  ) {
    this.vaultRoot = resolveVaultRoot(userData);
  }

  get root(): string {
    return this.vaultRoot;
  }

  get sealInfo() {
    return this.session?.sealInfo ?? DEVICE_ROOT_PHASE_A;
  }

  async ensureUnlocked(): Promise<UnlockedVaultSession> {
    if (this.session) return this.session;
    await ensureVaultLayout(this.vaultRoot);
    this.session = await unlockVaultSession(this.vaultRoot, this.safeStorage);
    return this.session;
  }

  lock(): void {
    if (!this.session) return;
    lockVaultSession(this.session);
    this.session = null;
    clearCapabilities();
  }

  /** Capability: seal arbitrary plaintext into an LBV2 blob (Core-only). */
  async seal(request: {
    kind: BlobKind;
    plaintext: Uint8Array;
    providerId?: string;
    spaceId?: string;
    profileId?: string;
  }): Promise<{ keyIdHex: string; bytes: Buffer; mode: 'dual' | 'single:chacha' }> {
    const session = await this.ensureUnlocked();
    const sealed = await sealLbv2({
      kind: request.kind,
      identity: session.identity,
      plaintext: request.plaintext,
      providerId: request.providerId,
      spaceId: request.spaceId,
      profileId: request.profileId
    });
    return { keyIdHex: sealed.aad.key_id, bytes: sealed.bytes, mode: sealed.mode };
  }

  /** Capability: unseal into Core memory only — never return plaintext over IPC. */
  async unsealToCoreOnly(blob: Buffer | Uint8Array, extras?: {
    providerId?: string;
    spaceId?: string;
    profileId?: string;
  }): Promise<{ kind: BlobKind; keyIdHex: string; byteLength: number }> {
    const session = await this.ensureUnlocked();
    const opened = await openLbv2(blob, session.identity, extras);
    try {
      return {
        kind: opened.aad.kind,
        keyIdHex: opened.aad.key_id,
        byteLength: opened.plaintext.byteLength
      };
    } finally {
      zeroize(opened.plaintext);
    }
  }

  async sealProviderApiKey(
    providerId: string,
    apiKey: string,
    meta?: { baseUrl?: string; profileId?: string }
  ) {
    const session = await this.ensureUnlocked();
    return sealProviderKey(session, this.vaultRoot, providerId, apiKey, meta);
  }

  /**
   * Use a sealed provider key inside Core (returns capability ids only to callers).
   * For trusted main-process injection, `revealForCoreInjection` may be used separately.
   */
  async useProviderKey(request: {
    providerId: string;
    purpose: string;
    ttlMs?: number;
    sessionId: string;
  }) {
    const session = await this.ensureUnlocked();
    // Ensure the blob exists / is unwrapable before minting a capability.
    const secret = await unsealProviderKeyToCore(session, this.vaultRoot, request.providerId);
    secret.apiKey = '';
    return useProviderKeyCapability(session, {
      providerId: request.providerId,
      purpose: request.purpose,
      ttlMs: request.ttlMs ?? 60_000,
      sessionId: request.sessionId
    });
  }

  /**
   * Main-process-only: reveal API key for one-shot Sidekick injection.
   * Must never be exposed via IPC / preload.
   */
  async revealProviderKeyForCoreInjection(
    providerId: string,
    capId: string,
    purpose: string
  ): Promise<{ apiKey: string; baseUrl?: string }> {
    const session = await this.ensureUnlocked();
    assertProviderCapability(session, capId, providerId, purpose);
    return unsealProviderKeyToCore(session, this.vaultRoot, providerId);
  }

  /** Explicit denial surface used by IPC stubs. */
  getRawKey(): never {
    return denyGetRawKey();
  }

  migrationStatus(sources: LegacyVaultSource[] = []) {
    return {
      phase: 'A' as const,
      deviceRoot: DEVICE_ROOT_PHASE_A,
      plans: planLegacyMigrations(sources)
    };
  }
}

export { KIND };
