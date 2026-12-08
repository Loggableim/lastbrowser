export {
  SUITE_ID,
  SUITE_NAME,
  KIND,
  DEVICE_ROOT_SEAL_BACKEND,
  DEVICE_ROOT_TPM_STATUS
} from './constants.js';
export { zeroize, cloneSecret } from './zeroize.js';
export { deriveArgon2id } from './argon2.js';
export { hkdfSha384, deriveDomainKeys, wipeDomainKeys } from './hierarchy.js';
export {
  deriveDeviceIdentity,
  wipeDeviceIdentity,
  hybridEncapsulate,
  hybridDecapsulate
} from './kem.js';
export {
  deriveWrapKeys,
  wipeWrapKeys,
  dualAeadEncrypt,
  dualAeadDecrypt
} from './aead.js';
export { canonicalAad, sealLbv2, openLbv2, inspectLbv2 } from './lbv2.js';
export {
  DEVICE_ROOT_PHASE_A,
  unlockVaultSession,
  lockVaultSession,
  loadOrCreateDeviceRoot
} from './device-root.js';
export { resolveVaultRoot, ensureVaultLayout, providerBlobPath } from './vault-store.js';
export { sealProviderKey, unsealProviderKeyToCore } from './provider-keys.js';
export {
  useProviderKeyCapability,
  assertProviderCapability,
  denyGetRawKey,
  clearCapabilities
} from './capabilities.js';
export { planLegacyMigrations, phaseAMigrationHooks } from './migration.js';
export { CryptoCore } from './core.js';
export { registerVaultIpc } from './ipc.js';
export {
  assertYubiShare,
  registerYubikeyB,
  removeYubikeyB,
  unlockWithYubikeyB,
  exportYubiShare
} from './yubikey-b.js';
export type { UnlockPolicyV1 } from './yubikey-b.js';
export type { WrapIkmOptions } from './aead.js';
export { YUBI_SHARE_SIZE } from './constants.js';
