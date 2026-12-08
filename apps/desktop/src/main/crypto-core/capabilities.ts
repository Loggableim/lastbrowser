import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { UnlockedVaultSession } from './device-root.js';
import { zeroize } from './zeroize.js';

export type ProviderKeyCapability = {
  capId: string;
  providerId: string;
  purpose: string;
  sessionId: string;
  expiresAt: number;
};

type LiveCap = ProviderKeyCapability & {
  /** HMAC over cap metadata; not a raw key. */
  mac: Buffer;
};

const liveCaps = new Map<string, LiveCap>();

function signCap(session: UnlockedVaultSession, cap: Omit<LiveCap, 'mac'>): Buffer {
  const payload = `${cap.capId}\0${cap.providerId}\0${cap.purpose}\0${cap.sessionId}\0${cap.expiresAt}`;
  return createHmac('sha384', Buffer.from(session.domainKeys.capabilities)).update(payload).digest();
}

/**
 * Mint a short-lived capability to *use* a provider key inside Core.
 * Never returns the raw key material.
 */
export function useProviderKeyCapability(
  session: UnlockedVaultSession,
  request: { providerId: string; purpose: string; ttlMs: number; sessionId: string }
): { capId: string; expiresAt: number } {
  const providerId = request.providerId.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(providerId)) throw new TypeError('Invalid provider id');
  if (!request.purpose || request.purpose.length > 128) throw new TypeError('Invalid purpose');
  if (!request.sessionId || request.sessionId.length > 128) throw new TypeError('Invalid session id');
  const ttl = Math.min(Math.max(1, Math.floor(request.ttlMs || 60_000)), 15 * 60_000);
  const expiresAt = Date.now() + ttl;
  const capId = randomBytes(16).toString('hex');
  const partial = {
    capId,
    providerId,
    purpose: request.purpose,
    sessionId: request.sessionId,
    expiresAt
  };
  const mac = signCap(session, partial);
  liveCaps.set(capId, { ...partial, mac });
  return { capId, expiresAt };
}

export function assertProviderCapability(
  session: UnlockedVaultSession,
  capId: string,
  providerId: string,
  purpose: string
): ProviderKeyCapability {
  const live = liveCaps.get(capId);
  if (!live) throw new Error('Unknown capability');
  if (live.expiresAt < Date.now()) {
    liveCaps.delete(capId);
    throw new Error('Capability expired');
  }
  if (live.providerId !== providerId.trim().toLowerCase() || live.purpose !== purpose) {
    throw new Error('Capability mismatch');
  }
  const expected = signCap(session, live);
  if (expected.length !== live.mac.length || !timingSafeEqual(expected, live.mac)) {
    throw new Error('Capability integrity failure');
  }
  return {
    capId: live.capId,
    providerId: live.providerId,
    purpose: live.purpose,
    sessionId: live.sessionId,
    expiresAt: live.expiresAt
  };
}

/** Forbidden IPC surface — keep as an explicit denial helper for tests and handlers. */
export function denyGetRawKey(): never {
  throw new Error('get_raw_key is forbidden; raw secrets never leave Crypto Core');
}

export function clearCapabilities(): void {
  liveCaps.clear();
}

export function wipeCapabilitySecrets(): void {
  /* caps hold no raw keys; map clear is enough */
  clearCapabilities();
  zeroize();
}
