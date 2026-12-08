import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  KIND,
  canonicalAad,
  denyGetRawKey,
  deriveDeviceIdentity,
  deriveDomainKeys,
  deriveWrapKeys,
  dualAeadDecrypt,
  dualAeadEncrypt,
  hybridDecapsulate,
  hybridEncapsulate,
  inspectLbv2,
  openLbv2,
  sealLbv2,
  wipeDeviceIdentity,
  wipeDomainKeys,
  wipeWrapKeys,
  zeroize,
  CryptoCore,
  clearCapabilities,
  assertYubiShare,
  exportYubiShare,
  registerYubikeyB
} from '../src/main/crypto-core/index.js';

function mockSafeStorage() {
  const key = randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    encryptString(plain: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]);
    },
    decryptString(encrypted: Buffer) {
      const iv = encrypted.subarray(0, 12);
      const tag = encrypted.subarray(12, 28);
      const data = encrypted.subarray(28);
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    }
  };
}

const tempDirs: string[] = [];

afterEach(async () => {
  clearCapabilities();
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('crypto-core hybrid wrap + dual-AEAD', () => {
  it('round-trips ML-KEM-768 + X25519 hybrid shared secrets', () => {
    const root = randomBytes(32);
    const identity = deriveDeviceIdentity(root);
    const { kemCt, sharedSecret } = hybridEncapsulate(identity);
    const opened = hybridDecapsulate(identity, kemCt);
    expect(Buffer.from(opened)).toEqual(Buffer.from(sharedSecret));
    wipeDeviceIdentity(identity);
    zeroize(sharedSecret, opened, kemCt, root);
  });

  it('derives domain keys from VaultMaster via HKDF-SHA-384', () => {
    const vm = randomBytes(32);
    const keys = deriveDomainKeys(vm);
    expect(keys.passwords).toHaveLength(32);
    expect(keys.providers).toHaveLength(32);
    expect(keys.capabilities).toHaveLength(32);
    expect(keys.space('space-a')).toHaveLength(32);
    expect(Buffer.from(keys.space('space-a'))).not.toEqual(Buffer.from(keys.space('space-b')));
    wipeDomainKeys(keys);
    zeroize(vm);
  });

  it('encrypts with dual AEAD (inner XChaCha20-Poly1305, outer AES-256-GCM)', () => {
    const shared = randomBytes(64);
    const keyId = randomBytes(16);
    const wrap = deriveWrapKeys(shared, keyId, 1, KIND.provider);
    const aad = new TextEncoder().encode('{"v":2}');
    const plaintext = new TextEncoder().encode('provider-secret-material');
    const sealed = dualAeadEncrypt(wrap, plaintext, aad);
    expect(sealed.mode).toBe('dual');
    const opened = dualAeadDecrypt(wrap, sealed.ciphertext, sealed.tags, sealed.nonceOuter, sealed.nonceInner, aad, 'dual');
    expect(Buffer.from(opened)).toEqual(Buffer.from(plaintext));
    wipeWrapKeys(wrap);
    zeroize(shared, keyId, opened);
  });

  it('supports single:chacha fallback mode when dual is blocked', () => {
    const shared = randomBytes(64);
    const keyId = randomBytes(16);
    const wrap = deriveWrapKeys(shared, keyId, 1, KIND.backup);
    const aad = new TextEncoder().encode('aad');
    const plaintext = new TextEncoder().encode('fallback');
    const sealed = dualAeadEncrypt(wrap, plaintext, aad, undefined, true);
    expect(sealed.mode).toBe('single:chacha');
    const opened = dualAeadDecrypt(wrap, sealed.ciphertext, sealed.tags, sealed.nonceOuter, sealed.nonceInner, aad, 'single:chacha');
    expect(new TextDecoder().decode(opened)).toBe('fallback');
    wipeWrapKeys(wrap);
  });
});

describe('LBV2 encode/decode', () => {
  it('seals and opens provider blobs with stable AAD hash', async () => {
    const identity = deriveDeviceIdentity(randomBytes(32));
    const plaintext = new TextEncoder().encode(JSON.stringify({ v: 1, api_key: 'sk-test-' + 'a'.repeat(20) }));
    const sealed = await sealLbv2({
      kind: KIND.provider,
      identity,
      plaintext,
      providerId: 'openrouter'
    });
    expect(sealed.bytes.subarray(0, 4).toString('ascii')).toBe('LBV2');
    expect(sealed.mode).toBe('dual');
    const info = inspectLbv2(sealed.bytes);
    expect(info.kind).toBe(KIND.provider);
    expect(info.keyIdHex).toBe(sealed.aad.key_id);

    const opened = await openLbv2(sealed.bytes, identity, { providerId: 'openrouter' });
    expect(Buffer.from(opened.plaintext)).toEqual(Buffer.from(plaintext));
    expect(opened.aad.provider_id).toBe('openrouter');

    const { hash } = canonicalAad(sealed.aad);
    expect(hash).toHaveLength(48);

    await expect(openLbv2(sealed.bytes, identity)).rejects.toThrow(/provider_id/);
    wipeDeviceIdentity(identity);
    zeroize(plaintext, opened.plaintext);
  });

  it('fails closed on tampered ciphertext', async () => {
    const identity = deriveDeviceIdentity(randomBytes(32));
    const sealed = await sealLbv2({
      kind: KIND.vaultMaster,
      identity,
      plaintext: randomBytes(32)
    });
    const tampered = Buffer.from(sealed.bytes);
    tampered[tampered.length - 20] ^= 0xff;
    await expect(openLbv2(tampered, identity)).rejects.toThrow();
    wipeDeviceIdentity(identity);
  });
});

describe('CryptoCore provider path + capability denial', () => {
  it('stores provider keys as LBV2 and never exports raw keys', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'lb-vault-'));
    tempDirs.push(dir);
    const core = new CryptoCore(dir, mockSafeStorage());
    const sealed = await core.sealProviderApiKey('openrouter', 'sk-live-' + 'b'.repeat(24));
    expect(sealed.vaultRef.startsWith('lbv2:provider:openrouter:')).toBe(true);

    const cap = await core.useProviderKey({
      providerId: 'openrouter',
      purpose: 'upstream-chat',
      sessionId: 'sess-1',
      ttlMs: 5_000
    });
    expect(cap.capId).toMatch(/^[a-f0-9]{32}$/);
    expect(cap.expiresAt).toBeGreaterThan(Date.now());

    expect(() => core.getRawKey()).toThrow(/forbidden/i);
    expect(() => denyGetRawKey()).toThrow(/forbidden/i);

    const injected = await core.revealProviderKeyForCoreInjection(sealed.providerId, cap.capId, 'upstream-chat');
    expect(injected.apiKey.startsWith('sk-live-')).toBe(true);
    core.lock();
  });

  it('unseal_to_core_only returns metadata without plaintext', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'lb-vault-'));
    tempDirs.push(dir);
    const core = new CryptoCore(dir, mockSafeStorage());
    const plaintext = Buffer.from('only-in-core');
    const sealed = await core.seal({ kind: KIND.backup, plaintext });
    plaintext.fill(0);
    const meta = await core.unsealToCoreOnly(sealed.bytes);
    expect(meta.byteLength).toBe(Buffer.byteLength('only-in-core'));
    expect(meta).not.toHaveProperty('plaintext');
    core.lock();
  });
});

describe('YubiKey Modus B IKM slot (Phase A planning)', () => {
  it('mixes yubi_share into wrap keys and fails closed when required', () => {
    const shared = randomBytes(64);
    const keyId = randomBytes(16);
    const share = randomBytes(32);
    const withShare = deriveWrapKeys(shared, keyId, 1, KIND.provider, { yubiShare: share });
    const without = deriveWrapKeys(shared, keyId, 1, KIND.provider);
    expect(Buffer.from(withShare.aes)).not.toEqual(Buffer.from(without.aes));
    expect(() => deriveWrapKeys(shared, keyId, 1, KIND.provider, { requireYubiShare: true })).toThrow(/require_yubikey_b/i);
    assertYubiShare(share, true);
    expect(() => assertYubiShare(undefined, true)).toThrow(/require_yubikey_b/i);
    expect(() => registerYubikeyB()).toThrow(/Phase D/i);
    expect(() => exportYubiShare()).toThrow(/forbidden/i);
    wipeWrapKeys(withShare);
    wipeWrapKeys(without);
    zeroize(shared, keyId, share);
  });

  it('seals/opens LBV2 with yubi_share when required', async () => {
    const identity = deriveDeviceIdentity(randomBytes(32));
    const share = randomBytes(32);
    const plaintext = new TextEncoder().encode('yubi-bound-secret');
    const sealed = await sealLbv2({
      kind: KIND.unlockPolicy,
      identity,
      plaintext,
      yubiShare: share,
      requireYubiShare: true
    });
    expect(sealed.aad.kind).toBe(KIND.unlockPolicy);
    await expect(openLbv2(sealed.bytes, identity, { requireYubiShare: true })).rejects.toThrow(/require_yubikey_b/i);
    const opened = await openLbv2(sealed.bytes, identity, { yubiShare: share, requireYubiShare: true });
    expect(new TextDecoder().decode(opened.plaintext)).toBe('yubi-bound-secret');
    wipeDeviceIdentity(identity);
    zeroize(share, plaintext, opened.plaintext);
  });
});
