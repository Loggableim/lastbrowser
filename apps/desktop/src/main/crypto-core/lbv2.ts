import { createHash, randomBytes } from 'node:crypto';
import {
  AAD_HASH_SIZE,
  AES_NONCE_SIZE,
  BlobKind,
  KEM_CT_SIZE,
  KEY_ID_SIZE,
  KIND,
  LBV2_MAGIC,
  SUITE_ID,
  TAGS_SIZE,
  XCHACHA_NONCE_SIZE
} from './constants.js';
import { deriveWrapKeys, dualAeadDecrypt, dualAeadEncrypt, wipeWrapKeys } from './aead.js';
import { deriveArgon2id } from './argon2.js';
import {
  DeviceHybridIdentity,
  hybridDecapsulate,
  hybridEncapsulate
} from './kem.js';
import { zeroize } from './zeroize.js';

export type Lbv2Aad = {
  v: 2;
  suite: typeof SUITE_ID;
  kind: BlobKind;
  key_id: string;
  epoch: number;
  space_id?: string;
  provider_id?: string;
  profile_id?: string;
};

export type Lbv2Blob = {
  bytes: Buffer;
  aad: Lbv2Aad;
  mode: 'dual' | 'single:chacha';
};

export type SealOptions = {
  kind: BlobKind;
  identity: DeviceHybridIdentity;
  plaintext: Uint8Array;
  keyId?: Uint8Array;
  epoch?: number;
  spaceId?: string;
  providerId?: string;
  profileId?: string;
  passphrase?: Uint8Array;
  /** Optional YubiKey Modus B share (Phase D); mixed into wrap IKM when present. */
  yubiShare?: Uint8Array;
  /** Fail-closed when unlock-policy requires Modus B and share is missing. */
  requireYubiShare?: boolean;
  preferSingleAead?: boolean;
};

const te = new TextEncoder();

function kindLabel(kind: BlobKind): string {
  switch (kind) {
    case KIND.provider: return 'provider';
    case KIND.space: return 'space';
    case KIND.password: return 'password';
    case KIND.backup: return 'backup';
    case KIND.capability: return 'capability';
    case KIND.unlockPolicy: return 'unlock-policy';
    case KIND.vaultMaster: return 'vaultmaster';
    default: return String(kind);
  }
}

/** Canonical AAD JSON with sorted keys, then SHA-384. */
export function canonicalAad(aad: Lbv2Aad): { json: string; hash: Uint8Array } {
  const entries: Array<[string, string | number]> = [
    ['epoch', aad.epoch],
    ['key_id', aad.key_id],
    ['kind', aad.kind],
    ['suite', aad.suite],
    ['v', aad.v]
  ];
  if (aad.profile_id !== undefined) entries.push(['profile_id', aad.profile_id]);
  if (aad.provider_id !== undefined) entries.push(['provider_id', aad.provider_id]);
  if (aad.space_id !== undefined) entries.push(['space_id', aad.space_id]);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const json = `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',')}}`;
  const hash = new Uint8Array(createHash('sha384').update(json).digest());
  return { json, hash };
}

function writeU16(buf: Buffer, offset: number, value: number): void {
  buf.writeUInt16BE(value, offset);
}

function writeU32(buf: Buffer, offset: number, value: number): void {
  buf.writeUInt32BE(value >>> 0, offset);
}

/**
 * Encode an LBV2 blob:
 * magic|suite|kind|key_id|epoch|kem_ct|nonce_o|nonce_i|aad_hash|ciphertext|tags|[mode]
 */
export async function sealLbv2(options: SealOptions): Promise<Lbv2Blob> {
  const keyId = options.keyId ? new Uint8Array(options.keyId) : new Uint8Array(randomBytes(KEY_ID_SIZE));
  if (keyId.length !== KEY_ID_SIZE) throw new TypeError('key_id must be 16 bytes');
  const epoch = options.epoch ?? 1;
  const aad: Lbv2Aad = {
    v: 2,
    suite: SUITE_ID,
    kind: options.kind,
    key_id: Buffer.from(keyId).toString('hex'),
    epoch,
    ...(options.spaceId ? { space_id: options.spaceId } : {}),
    ...(options.providerId ? { provider_id: options.providerId } : {}),
    ...(options.profileId ? { profile_id: options.profileId } : {})
  };
  const { hash: aadHash, json } = canonicalAad(aad);
  const aadBytes = te.encode(json);

  const encapsulated = hybridEncapsulate(options.identity);
  let argon2Material: Uint8Array | undefined;
  try {
    if (options.passphrase?.length) {
      argon2Material = await deriveArgon2id(options.passphrase, keyId);
    }
    const wrapKeys = deriveWrapKeys(
      encapsulated.sharedSecret,
      keyId,
      epoch,
      options.kind,
      {
        argon2Material,
        yubiShare: options.yubiShare,
        requireYubiShare: options.requireYubiShare === true
      }
    );
    try {
      const sealed = dualAeadEncrypt(
        wrapKeys,
        options.plaintext,
        aadBytes,
        undefined,
        options.preferSingleAead === true
      );

      // Fixed header + variable ciphertext. Optional trailing mode byte: 0=dual, 1=single:chacha
      const headerSize =
        4 + 2 + 1 + KEY_ID_SIZE + 4 + KEM_CT_SIZE + AES_NONCE_SIZE + XCHACHA_NONCE_SIZE + AAD_HASH_SIZE;
      const modeByte = sealed.mode === 'single:chacha' ? 1 : 0;
      const bytes = Buffer.alloc(headerSize + sealed.ciphertext.length + TAGS_SIZE + 1);
      let o = 0;
      LBV2_MAGIC.copy(bytes, o); o += 4;
      writeU16(bytes, o, SUITE_ID); o += 2;
      bytes[o++] = options.kind & 0xff;
      Buffer.from(keyId).copy(bytes, o); o += KEY_ID_SIZE;
      writeU32(bytes, o, epoch); o += 4;
      Buffer.from(encapsulated.kemCt).copy(bytes, o); o += KEM_CT_SIZE;
      Buffer.from(sealed.nonceOuter).copy(bytes, o); o += AES_NONCE_SIZE;
      Buffer.from(sealed.nonceInner).copy(bytes, o); o += XCHACHA_NONCE_SIZE;
      Buffer.from(aadHash).copy(bytes, o); o += AAD_HASH_SIZE;
      Buffer.from(sealed.ciphertext).copy(bytes, o); o += sealed.ciphertext.length;
      Buffer.from(sealed.tags).copy(bytes, o); o += TAGS_SIZE;
      bytes[o] = modeByte;

      return { bytes, aad, mode: sealed.mode };
    } finally {
      wipeWrapKeys(wrapKeys);
    }
  } finally {
    zeroize(encapsulated.sharedSecret, encapsulated.kemCt, argon2Material);
  }
}

export type OpenedLbv2 = {
  plaintext: Uint8Array;
  aad: Lbv2Aad;
  mode: 'dual' | 'single:chacha';
};

export async function openLbv2(
  blob: Buffer | Uint8Array,
  identity: DeviceHybridIdentity,
  extras?: {
    passphrase?: Uint8Array;
    yubiShare?: Uint8Array;
    requireYubiShare?: boolean;
    spaceId?: string;
    providerId?: string;
    profileId?: string;
  }
): Promise<OpenedLbv2> {
  const bytes = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  const min = 4 + 2 + 1 + KEY_ID_SIZE + 4 + KEM_CT_SIZE + AES_NONCE_SIZE + XCHACHA_NONCE_SIZE + AAD_HASH_SIZE + TAGS_SIZE + 1;
  if (bytes.length < min) throw new Error('LBV2 blob truncated');
  if (!bytes.subarray(0, 4).equals(LBV2_MAGIC)) throw new Error('LBV2 magic mismatch');

  let o = 4;
  const suite = bytes.readUInt16BE(o); o += 2;
  if (suite !== SUITE_ID) throw new Error('Unsupported LBV2 suite');
  const kind = bytes[o++] as BlobKind;
  const keyId = new Uint8Array(bytes.subarray(o, o + KEY_ID_SIZE)); o += KEY_ID_SIZE;
  const epoch = bytes.readUInt32BE(o); o += 4;
  const kemCt = new Uint8Array(bytes.subarray(o, o + KEM_CT_SIZE)); o += KEM_CT_SIZE;
  const nonceOuter = new Uint8Array(bytes.subarray(o, o + AES_NONCE_SIZE)); o += AES_NONCE_SIZE;
  const nonceInner = new Uint8Array(bytes.subarray(o, o + XCHACHA_NONCE_SIZE)); o += XCHACHA_NONCE_SIZE;
  const aadHash = bytes.subarray(o, o + AAD_HASH_SIZE); o += AAD_HASH_SIZE;
  const modeByte = bytes[bytes.length - 1];
  const mode: 'dual' | 'single:chacha' = modeByte === 1 ? 'single:chacha' : 'dual';
  const bodyEnd = bytes.length - 1 - TAGS_SIZE;
  if (bodyEnd < o) throw new Error('LBV2 ciphertext truncated');
  const ciphertext = new Uint8Array(bytes.subarray(o, bodyEnd));
  const tags = new Uint8Array(bytes.subarray(bodyEnd, bodyEnd + TAGS_SIZE));

  if (kind === KIND.provider && !extras?.providerId) {
    throw new Error('provider_id required to open provider LBV2 blob');
  }
  const aad: Lbv2Aad = {
    v: 2,
    suite: SUITE_ID,
    kind,
    key_id: Buffer.from(keyId).toString('hex'),
    epoch,
    ...(extras?.spaceId ? { space_id: extras.spaceId } : {}),
    ...(extras?.providerId ? { provider_id: extras.providerId } : {}),
    ...(extras?.profileId ? { profile_id: extras.profileId } : {})
  };
  const { hash, json } = canonicalAad(aad);
  if (!Buffer.from(hash).equals(aadHash)) {
    throw new Error('LBV2 AAD hash mismatch');
  }

  const shared = hybridDecapsulate(identity, kemCt);
  let argon2Material: Uint8Array | undefined;
  try {
    if (extras?.passphrase?.length) {
      argon2Material = await deriveArgon2id(extras.passphrase, keyId);
    }
    const wrapKeys = deriveWrapKeys(shared, keyId, epoch, kind, {
      argon2Material,
      yubiShare: extras?.yubiShare,
      requireYubiShare: extras?.requireYubiShare === true
    });
    try {
      const plaintext = dualAeadDecrypt(wrapKeys, ciphertext, tags, nonceOuter, nonceInner, te.encode(json), mode);
      return { plaintext, aad, mode };
    } finally {
      wipeWrapKeys(wrapKeys);
    }
  } finally {
    zeroize(shared, kemCt, argon2Material, extras?.yubiShare);
  }
}

/** Parse LBV2 header fields without decrypting (for vault indexes). */
export function inspectLbv2(blob: Buffer | Uint8Array): {
  suite: number;
  kind: BlobKind;
  keyIdHex: string;
  epoch: number;
  kindLabel: string;
} {
  const bytes = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  if (bytes.length < 4 + 2 + 1 + KEY_ID_SIZE + 4 || !bytes.subarray(0, 4).equals(LBV2_MAGIC)) {
    throw new Error('Not an LBV2 blob');
  }
  const suite = bytes.readUInt16BE(4);
  const kind = bytes[6] as BlobKind;
  const keyIdHex = bytes.subarray(7, 7 + KEY_ID_SIZE).toString('hex');
  const epoch = bytes.readUInt32BE(7 + KEY_ID_SIZE);
  return { suite, kind, keyIdHex, epoch, kindLabel: kindLabel(kind) };
}
