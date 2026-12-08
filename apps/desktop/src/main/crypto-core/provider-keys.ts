import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { KIND } from './constants.js';
import type { UnlockedVaultSession } from './device-root.js';
import { openLbv2, sealLbv2 } from './lbv2.js';
import { ensureVaultLayout, providerBlobPath } from './vault-store.js';
import { zeroize } from './zeroize.js';

export type SealedProviderKey = {
  providerId: string;
  keyIdHex: string;
  path: string;
  /** Opaque vault reference safe to persist in Sidekick config (not a raw secret). */
  vaultRef: string;
};

function encodeProviderPayload(apiKey: string, meta?: { baseUrl?: string }): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({
    v: 1,
    api_key: apiKey,
    ...(meta?.baseUrl ? { base_url: meta.baseUrl } : {})
  }));
}

function decodeProviderPayload(plaintext: Uint8Array): { apiKey: string; baseUrl?: string } {
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as {
    v?: number;
    api_key?: string;
    base_url?: string;
  };
  if (parsed.v !== 1 || typeof parsed.api_key !== 'string' || !parsed.api_key) {
    throw new Error('Invalid provider payload');
  }
  return {
    apiKey: parsed.api_key,
    ...(typeof parsed.base_url === 'string' ? { baseUrl: parsed.base_url } : {})
  };
}

/** Seal a provider API key into an LBV2 blob under vault/providers/. */
export async function sealProviderKey(
  session: UnlockedVaultSession,
  vaultRoot: string,
  providerId: string,
  apiKey: string,
  meta?: { baseUrl?: string; profileId?: string }
): Promise<SealedProviderKey> {
  const id = providerId.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(id)) throw new TypeError('Invalid provider id');
  if (!apiKey || apiKey.length > 8192) throw new TypeError('Invalid API key');

  await ensureVaultLayout(vaultRoot);
  const plaintext = encodeProviderPayload(apiKey, meta);
  try {
    const sealed = await sealLbv2({
      kind: KIND.provider,
      identity: session.identity,
      plaintext,
      providerId: id,
      profileId: meta?.profileId
    });
    const target = providerBlobPath(vaultRoot, id);
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      await writeFile(temporary, sealed.bytes, { mode: 0o600, flag: 'wx' });
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    return {
      providerId: id,
      keyIdHex: sealed.aad.key_id,
      path: target,
      vaultRef: `lbv2:provider:${id}:${sealed.aad.key_id}`
    };
  } finally {
    zeroize(plaintext);
  }
}

/**
 * Unseal a provider key into Core memory only.
 * Callers must zeroize the returned secret and must never IPC it to renderer/Sidekick as raw export.
 */
export async function unsealProviderKeyToCore(
  session: UnlockedVaultSession,
  vaultRoot: string,
  providerId: string,
  meta?: { profileId?: string }
): Promise<{ apiKey: string; baseUrl?: string; keyIdHex: string }> {
  const id = providerId.trim().toLowerCase();
  const blob = await readFile(providerBlobPath(vaultRoot, id));
  const opened = await openLbv2(blob, session.identity, {
    providerId: id,
    profileId: meta?.profileId
  });
  try {
    if (opened.aad.kind !== KIND.provider) throw new Error('Not a provider blob');
    const decoded = decodeProviderPayload(opened.plaintext);
    return { ...decoded, keyIdHex: opened.aad.key_id };
  } finally {
    zeroize(opened.plaintext);
  }
}
