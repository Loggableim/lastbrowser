/** Suite identifier for LastBrowser hybrid post-quantum vault (`lb-pq-v1`). */
export const SUITE_ID = 1 as const;
export const SUITE_NAME = 'lb-pq-v1' as const;
export const LBV2_MAGIC = Buffer.from('LBV2', 'ascii');

export const KIND = {
  provider: 1,
  space: 2,
  password: 3,
  backup: 4,
  capability: 5,
  /** Unlock-policy blob (YubiKey Modus B registration / require flags). Phase D fills it. */
  unlockPolicy: 6,
  /** Internal meta: VaultMaster sealed to device identity (not a public kind). */
  vaultMaster: 0
} as const;

export type BlobKind = (typeof KIND)[keyof typeof KIND];

export const KEY_ID_SIZE = 16;
export const EPOCH_SIZE = 4;
export const X25519_CT_SIZE = 32;
export const ML_KEM_768_CT_SIZE = 1088;
export const KEM_CT_SIZE = X25519_CT_SIZE + ML_KEM_768_CT_SIZE;
export const AES_NONCE_SIZE = 12;
export const XCHACHA_NONCE_SIZE = 24;
export const AAD_HASH_SIZE = 48;
export const AEAD_TAG_SIZE = 16;
export const TAGS_SIZE = AEAD_TAG_SIZE * 2;
export const DEVICE_ROOT_SIZE = 32;
export const VAULT_MASTER_SIZE = 32;
/** Optional YubiKey Modus B key share mixed into wrap IKM (Zielbild Phase D). */
export const YUBI_SHARE_SIZE = 32;

export const ARGON2 = {
  memoryKiB: 64 * 1024,
  passes: 3,
  parallelism: 4,
  tagLength: 32
} as const;

export const WRAP_INFO_PREFIX = 'lb/v1/wrap/';
export const HIERARCHY_INFO = {
  passwords: 'lb/v1/passwords',
  providers: 'lb/v1/providers',
  spaces: (id: string) => `lb/v1/spaces/${id}`,
  backup: 'lb/v1/backup',
  capabilities: 'lb/v1/capabilities',
  deviceX25519: 'lb/v1/device/x25519',
  deviceMlKemSeed: 'lb/v1/device/mlkem-seed'
} as const;

/** Phase A DeviceRoot seal backend — OS crypto, not TPM-complete. */
export const DEVICE_ROOT_SEAL_BACKEND = 'os-safeStorage' as const;
export const DEVICE_ROOT_TPM_STATUS = 'deferred-phase-b' as const;
