import { randomBytes } from 'node:crypto';
import { gcm } from '@noble/ciphers/aes.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { extract, expand } from '@noble/hashes/hkdf.js';
import { sha384 } from '@noble/hashes/sha2.js';
import { AEAD_TAG_SIZE, AES_NONCE_SIZE, WRAP_INFO_PREFIX, XCHACHA_NONCE_SIZE } from './constants.js';
import { zeroize } from './zeroize.js';

const te = new TextEncoder();

export type WrapKeys = {
  aes: Uint8Array;
  chacha: Uint8Array;
};

export type WrapIkmOptions = {
  argon2Material?: Uint8Array;
  /** Optional YubiKey Modus B share (32 bytes). Mixed into IKM after Argon2 when present. */
  yubiShare?: Uint8Array;
  /**
   * When true (unlock-policy `require_yubikey_b`), missing/invalid share fails closed.
   * No fallback to “TPM/passphrase only”.
   */
  requireYubiShare?: boolean;
};

/**
 * Derive dual-AEAD keys from hybrid shared secret (+ optional Argon2id / YubiKey share).
 * prk = HKDF-Extract(salt=key_id||epoch, ikm=ss_x||ss_k[||argon2][||yubi_share])
 * k_out = HKDF-Expand(prk, "lb/v1/wrap/"+kind, 64) → k_aes || k_chacha
 */
export function deriveWrapKeys(
  sharedSecret: Uint8Array,
  keyId: Uint8Array,
  epoch: number,
  kind: number,
  argon2MaterialOrOptions?: Uint8Array | WrapIkmOptions
): WrapKeys {
  const opts: WrapIkmOptions =
    argon2MaterialOrOptions instanceof Uint8Array || Buffer.isBuffer(argon2MaterialOrOptions)
      ? { argon2Material: argon2MaterialOrOptions as Uint8Array }
      : (argon2MaterialOrOptions ?? {});
  const argon2Material = opts.argon2Material;
  const yubiShare = opts.yubiShare;

  if (opts.requireYubiShare) {
    if (!yubiShare || yubiShare.length !== 32) {
      throw new Error('YubiKey Modus B share required (require_yubikey_b); unlock refused.');
    }
  } else if (yubiShare && yubiShare.length !== 32) {
    throw new TypeError('yubi_share must be 32 bytes when provided');
  }

  const salt = new Uint8Array(keyId.length + 4);
  salt.set(keyId, 0);
  const view = new DataView(salt.buffer, salt.byteOffset + keyId.length, 4);
  view.setUint32(0, epoch >>> 0, false);

  const parts: Uint8Array[] = [sharedSecret];
  if (argon2Material && argon2Material.length) parts.push(argon2Material);
  if (yubiShare && yubiShare.length) parts.push(yubiShare);

  let ikm = sharedSecret;
  let ownedIkm = false;
  if (parts.length > 1) {
    const total = parts.reduce((n, p) => n + p.length, 0);
    ikm = new Uint8Array(total);
    let o = 0;
    for (const part of parts) {
      ikm.set(part, o);
      o += part.length;
    }
    ownedIkm = true;
  }

  const prk = extract(sha384, ikm, salt);
  try {
    const info = te.encode(`${WRAP_INFO_PREFIX}${kind}`);
    const out = expand(sha384, prk, info, 64);
    return {
      aes: out.subarray(0, 32),
      chacha: out.subarray(32, 64)
    };
  } finally {
    zeroize(prk);
    if (ownedIkm) zeroize(ikm);
  }
}

export function wipeWrapKeys(keys: WrapKeys): void {
  zeroize(keys.aes, keys.chacha);
}

export type DualAeadResult = {
  ciphertext: Uint8Array;
  /** inner Poly1305 tag || outer GCM tag */
  tags: Uint8Array;
  nonceOuter: Uint8Array;
  nonceInner: Uint8Array;
  /** Suite may flag single:chacha when dual is blocked. */
  mode: 'dual' | 'single:chacha';
};

/**
 * Dual-AEAD: inner XChaCha20-Poly1305, outer AES-256-GCM.
 * Falls back to `single:chacha` only when `preferSingle` is set (tests / blocked dual).
 */
export function dualAeadEncrypt(
  keys: WrapKeys,
  plaintext: Uint8Array,
  aad: Uint8Array,
  nonces?: { outer?: Uint8Array; inner?: Uint8Array },
  preferSingle = false
): DualAeadResult {
  const nonceInner = nonces?.inner ? new Uint8Array(nonces.inner) : cryptoGetRandom(XCHACHA_NONCE_SIZE);
  if (nonceInner.length !== XCHACHA_NONCE_SIZE) throw new TypeError('Invalid inner nonce');

  if (preferSingle) {
    const sealed = xchacha20poly1305(keys.chacha, nonceInner, aad).encrypt(plaintext);
    const ciphertext = sealed.subarray(0, sealed.length - AEAD_TAG_SIZE);
    const tag = sealed.subarray(sealed.length - AEAD_TAG_SIZE);
    const tags = new Uint8Array(AEAD_TAG_SIZE * 2);
    tags.set(tag, 0);
    return {
      ciphertext,
      tags,
      nonceOuter: new Uint8Array(AES_NONCE_SIZE),
      nonceInner,
      mode: 'single:chacha'
    };
  }

  const nonceOuter = nonces?.outer ? new Uint8Array(nonces.outer) : cryptoGetRandom(AES_NONCE_SIZE);
  if (nonceOuter.length !== AES_NONCE_SIZE) throw new TypeError('Invalid outer nonce');

  const innerSealed = xchacha20poly1305(keys.chacha, nonceInner, aad).encrypt(plaintext);
  const innerCt = innerSealed.subarray(0, innerSealed.length - AEAD_TAG_SIZE);
  const innerTag = innerSealed.subarray(innerSealed.length - AEAD_TAG_SIZE);

  const outerSealed = gcm(keys.aes, nonceOuter, aad).encrypt(innerCt);
  const outerCt = outerSealed.subarray(0, outerSealed.length - AEAD_TAG_SIZE);
  const outerTag = outerSealed.subarray(outerSealed.length - AEAD_TAG_SIZE);

  const tags = new Uint8Array(AEAD_TAG_SIZE * 2);
  tags.set(innerTag, 0);
  tags.set(outerTag, AEAD_TAG_SIZE);
  return {
    ciphertext: outerCt,
    tags,
    nonceOuter,
    nonceInner,
    mode: 'dual'
  };
}

export function dualAeadDecrypt(
  keys: WrapKeys,
  ciphertext: Uint8Array,
  tags: Uint8Array,
  nonceOuter: Uint8Array,
  nonceInner: Uint8Array,
  aad: Uint8Array,
  mode: 'dual' | 'single:chacha' = 'dual'
): Uint8Array {
  if (tags.length !== AEAD_TAG_SIZE * 2) throw new TypeError('Invalid AEAD tags');
  const innerTag = tags.subarray(0, AEAD_TAG_SIZE);
  const outerTag = tags.subarray(AEAD_TAG_SIZE);

  if (mode === 'single:chacha') {
    const sealed = new Uint8Array(ciphertext.length + AEAD_TAG_SIZE);
    sealed.set(ciphertext, 0);
    sealed.set(innerTag, ciphertext.length);
    return xchacha20poly1305(keys.chacha, nonceInner, aad).decrypt(sealed);
  }

  if (nonceOuter.length !== AES_NONCE_SIZE || nonceInner.length !== XCHACHA_NONCE_SIZE) {
    throw new TypeError('Invalid AEAD nonces');
  }

  const outerSealed = new Uint8Array(ciphertext.length + AEAD_TAG_SIZE);
  outerSealed.set(ciphertext, 0);
  outerSealed.set(outerTag, ciphertext.length);
  const innerCt = gcm(keys.aes, nonceOuter, aad).decrypt(outerSealed);

  const innerSealed = new Uint8Array(innerCt.length + AEAD_TAG_SIZE);
  innerSealed.set(innerCt, 0);
  innerSealed.set(innerTag, innerCt.length);
  try {
    return xchacha20poly1305(keys.chacha, nonceInner, aad).decrypt(innerSealed);
  } finally {
    zeroize(innerCt);
  }
}

function cryptoGetRandom(size: number): Uint8Array {
  return new Uint8Array(randomBytes(size));
}
