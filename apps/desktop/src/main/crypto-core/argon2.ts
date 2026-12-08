import * as crypto from 'node:crypto';
import { argon2id } from 'hash-wasm';
import { ARGON2 } from './constants.js';
import { zeroize } from './zeroize.js';

type NativeArgon2 = (
  algorithm: 'argon2id',
  options: {
    message: Uint8Array;
    secret?: Uint8Array;
    nonce: Buffer;
    memory: number;
    passes: number;
    parallelism: number;
    tagLength: number;
  },
  callback: (error: Error | null, key: Buffer) => void
) => void;

/**
 * Argon2id per `lb-pq-v1`: 64 MiB, t=3, p=4, 32-byte tag.
 * Prefers Electron/Node native `crypto.argon2` when present; falls back to hash-wasm.
 */
export async function deriveArgon2id(
  password: Uint8Array,
  salt: Uint8Array,
  secret?: Uint8Array
): Promise<Uint8Array> {
  if (!password.length || password.length > 4096) throw new TypeError('Invalid passphrase');
  if (salt.length < 8 || salt.length > 64) throw new TypeError('Invalid Argon2 salt');

  const native = (crypto as typeof crypto & { argon2?: NativeArgon2 }).argon2;
  if (typeof native === 'function') {
    return new Promise((resolve, reject) => {
      native('argon2id', {
        message: password,
        secret,
        nonce: Buffer.from(salt),
        memory: ARGON2.memoryKiB,
        passes: ARGON2.passes,
        parallelism: ARGON2.parallelism,
        tagLength: ARGON2.tagLength
      }, (error, key) => {
        if (error) reject(error);
        else resolve(new Uint8Array(key));
      });
    });
  }

  // hash-wasm has no associated-data/secret parameter; fold optional secret into the password IKM.
  let passwordIkm = password;
  let owned = false;
  if (secret?.length) {
    passwordIkm = new Uint8Array(password.length + secret.length);
    passwordIkm.set(password, 0);
    passwordIkm.set(secret, password.length);
    owned = true;
  }
  try {
    const derived = await argon2id({
      password: passwordIkm,
      salt,
      parallelism: ARGON2.parallelism,
      iterations: ARGON2.passes,
      memorySize: ARGON2.memoryKiB,
      hashLength: ARGON2.tagLength,
      outputType: 'binary'
    });
    return new Uint8Array(derived);
  } finally {
    if (owned) zeroize(passwordIkm);
  }
}

/** Wipe helper for callers that hold passphrase buffers. */
export function wipePassphrase(password: Uint8Array): void {
  zeroize(password);
}
