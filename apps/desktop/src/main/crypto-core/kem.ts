import { x25519 } from '@noble/curves/ed25519.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { DEVICE_ROOT_SIZE, HIERARCHY_INFO, KEM_CT_SIZE, ML_KEM_768_CT_SIZE, X25519_CT_SIZE } from './constants.js';
import { hkdfSha384 } from './hierarchy.js';
import { zeroize } from './zeroize.js';

export type DeviceHybridIdentity = {
  x25519PublicKey: Uint8Array;
  x25519SecretKey: Uint8Array;
  mlKemPublicKey: Uint8Array;
  mlKemSecretKey: Uint8Array;
};

export type HybridEncapsulated = {
  /** X25519 ephemeral public key || ML-KEM-768 ciphertext */
  kemCt: Uint8Array;
  sharedSecret: Uint8Array;
};

/** Derive deterministic device hybrid identity from DeviceRoot (Phase A). */
export function deriveDeviceIdentity(deviceRoot: Uint8Array): DeviceHybridIdentity {
  if (deviceRoot.length !== DEVICE_ROOT_SIZE) throw new TypeError('Invalid DeviceRoot');
  const salt = new Uint8Array(0);
  const xSk = hkdfSha384(deviceRoot, salt, HIERARCHY_INFO.deviceX25519, 32);
  const mlSeed = hkdfSha384(deviceRoot, salt, HIERARCHY_INFO.deviceMlKemSeed, 64);
  try {
    const x25519PublicKey = x25519.getPublicKey(xSk);
    const { publicKey: mlKemPublicKey, secretKey: mlKemSecretKey } = ml_kem768.keygen(mlSeed);
    return {
      x25519PublicKey,
      x25519SecretKey: new Uint8Array(xSk),
      mlKemPublicKey,
      mlKemSecretKey
    };
  } finally {
    zeroize(xSk, mlSeed);
  }
}

export function wipeDeviceIdentity(identity: DeviceHybridIdentity): void {
  zeroize(identity.x25519SecretKey, identity.mlKemSecretKey);
}

/** Hybrid encapsulate to the device public keys (ML-KEM-768 + X25519). */
export function hybridEncapsulate(identity: Pick<DeviceHybridIdentity, 'x25519PublicKey' | 'mlKemPublicKey'>): HybridEncapsulated {
  const ephSk = x25519.utils.randomSecretKey();
  try {
    const ephPk = x25519.getPublicKey(ephSk);
    const ssX = x25519.getSharedSecret(ephSk, identity.x25519PublicKey);
    const { cipherText, sharedSecret: ssK } = ml_kem768.encapsulate(identity.mlKemPublicKey);
    const kemCt = new Uint8Array(KEM_CT_SIZE);
    kemCt.set(ephPk, 0);
    kemCt.set(cipherText, X25519_CT_SIZE);
    const sharedSecret = new Uint8Array(ssX.length + ssK.length);
    sharedSecret.set(ssX, 0);
    sharedSecret.set(ssK, ssX.length);
    zeroize(ssX, ssK);
    return { kemCt, sharedSecret };
  } finally {
    zeroize(ephSk);
  }
}

/** Hybrid decapsulate with device secret keys. */
export function hybridDecapsulate(identity: DeviceHybridIdentity, kemCt: Uint8Array): Uint8Array {
  if (kemCt.length !== KEM_CT_SIZE) throw new TypeError('Invalid hybrid KEM ciphertext');
  const ephPk = kemCt.subarray(0, X25519_CT_SIZE);
  const mlCt = kemCt.subarray(X25519_CT_SIZE, X25519_CT_SIZE + ML_KEM_768_CT_SIZE);
  const ssX = x25519.getSharedSecret(identity.x25519SecretKey, ephPk);
  const ssK = ml_kem768.decapsulate(mlCt, identity.mlKemSecretKey);
  const sharedSecret = new Uint8Array(ssX.length + ssK.length);
  sharedSecret.set(ssX, 0);
  sharedSecret.set(ssK, ssX.length);
  zeroize(ssX, ssK);
  return sharedSecret;
}
