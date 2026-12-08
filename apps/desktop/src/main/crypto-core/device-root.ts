import { mkdir, readFile, rename, unlink, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  DEVICE_ROOT_SEAL_BACKEND,
  DEVICE_ROOT_SIZE,
  DEVICE_ROOT_TPM_STATUS,
  VAULT_MASTER_SIZE,
  KIND
} from './constants.js';
import { deriveDeviceIdentity, wipeDeviceIdentity, type DeviceHybridIdentity } from './kem.js';
import { holdVaultMaster, deriveDomainKeys, wipeDomainKeys, type DomainKeys } from './hierarchy.js';
import { openLbv2, sealLbv2 } from './lbv2.js';
import { zeroize } from './zeroize.js';

export type DeviceRootSealInfo = {
  backend: typeof DEVICE_ROOT_SEAL_BACKEND;
  tpm: typeof DEVICE_ROOT_TPM_STATUS;
  /** Human-readable Phase A limitation. */
  note: string;
};

export const DEVICE_ROOT_PHASE_A: DeviceRootSealInfo = {
  backend: DEVICE_ROOT_SEAL_BACKEND,
  tpm: DEVICE_ROOT_TPM_STATUS,
  note: 'Phase A seals DeviceRoot with Electron safeStorage (DPAPI on Windows). TPM-2.0 NV seal is deferred to Phase B/C; do not treat this as TPM-complete.'
};

type SafeStorageLike = {
  isEncryptionAvailable: () => boolean;
  encryptString: (plain: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
};

export type UnlockedVaultSession = {
  deviceRoot: Uint8Array;
  identity: DeviceHybridIdentity;
  vaultMaster: Uint8Array;
  domainKeys: DomainKeys;
  sealInfo: DeviceRootSealInfo;
};

function deviceRootPath(vaultRoot: string): string {
  return path.join(vaultRoot, 'meta', 'device-root.osseal');
}

function vaultMasterPath(vaultRoot: string): string {
  return path.join(vaultRoot, 'meta', 'vault-master.lbv2');
}

async function ensureMetaDir(vaultRoot: string): Promise<void> {
  await mkdir(path.join(vaultRoot, 'meta'), { recursive: true, mode: 0o700 });
}

async function pathExists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load or create DeviceRoot bytes sealed at rest via OS crypto (safeStorage/DPAPI).
 * TPM sealing is intentionally not claimed here.
 */
export async function loadOrCreateDeviceRoot(
  vaultRoot: string,
  safeStorage: SafeStorageLike
): Promise<Uint8Array> {
  await ensureMetaDir(vaultRoot);
  const file = deviceRootPath(vaultRoot);
  if (!(await pathExists(file))) {
    return createDeviceRoot(vaultRoot, safeStorage);
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS secret storage is unavailable for DeviceRoot');
  }
  const envelope = JSON.parse(await readFile(file, 'utf8')) as {
    version?: number;
    ciphertext?: string;
  };
  if (envelope.version !== 1 || typeof envelope.ciphertext !== 'string') {
    throw new Error('Invalid DeviceRoot envelope');
  }
  const plain = safeStorage.decryptString(Buffer.from(envelope.ciphertext, 'base64'));
  const root = Buffer.from(plain, 'base64');
  if (root.length !== DEVICE_ROOT_SIZE) throw new Error('Corrupt DeviceRoot');
  return new Uint8Array(root);
}

async function createDeviceRoot(vaultRoot: string, safeStorage: SafeStorageLike): Promise<Uint8Array> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS secret storage is unavailable; cannot seal DeviceRoot');
  }
  await ensureMetaDir(vaultRoot);
  const root = new Uint8Array(randomBytes(DEVICE_ROOT_SIZE));
  const encrypted = safeStorage.encryptString(Buffer.from(root).toString('base64'));
  const envelope = JSON.stringify({
    version: 1,
    backend: DEVICE_ROOT_SEAL_BACKEND,
    tpm: DEVICE_ROOT_TPM_STATUS,
    ciphertext: encrypted.toString('base64')
  });
  const file = deviceRootPath(vaultRoot);
  const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, envelope, { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    zeroize(root);
    throw error;
  }
  return root;
}

async function loadOrCreateVaultMaster(
  vaultRoot: string,
  identity: DeviceHybridIdentity
): Promise<Uint8Array> {
  await ensureMetaDir(vaultRoot);
  const file = vaultMasterPath(vaultRoot);
  if (await pathExists(file)) {
    const blob = await readFile(file);
    const opened = await openLbv2(blob, identity);
    if (opened.aad.kind !== KIND.vaultMaster || opened.plaintext.length !== VAULT_MASTER_SIZE) {
      zeroize(opened.plaintext);
      throw new Error('Invalid VaultMaster blob');
    }
    return opened.plaintext;
  }

  const vaultMaster = new Uint8Array(randomBytes(VAULT_MASTER_SIZE));
  const sealed = await sealLbv2({
    kind: KIND.vaultMaster,
    identity,
    plaintext: vaultMaster
  });
  const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, sealed.bytes, { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } catch (writeError) {
    await unlink(temporary).catch(() => {});
    zeroize(vaultMaster);
    throw writeError;
  }
  return vaultMaster;
}

/** Unlock Core session: DeviceRoot → identity → VaultMaster → domain keys. */
export async function unlockVaultSession(
  vaultRoot: string,
  safeStorage: SafeStorageLike
): Promise<UnlockedVaultSession> {
  const deviceRoot = await loadOrCreateDeviceRoot(vaultRoot, safeStorage);
  const identity = deriveDeviceIdentity(deviceRoot);
  try {
    const vaultMaster = await loadOrCreateVaultMaster(vaultRoot, identity);
    const domainKeys = deriveDomainKeys(vaultMaster);
    return {
      deviceRoot,
      identity,
      vaultMaster: holdVaultMaster(vaultMaster),
      domainKeys,
      sealInfo: DEVICE_ROOT_PHASE_A
    };
  } catch (error) {
    wipeDeviceIdentity(identity);
    zeroize(deviceRoot);
    throw error;
  }
}

export function lockVaultSession(session: UnlockedVaultSession): void {
  wipeDomainKeys(session.domainKeys);
  wipeDeviceIdentity(session.identity);
  zeroize(session.deviceRoot, session.vaultMaster);
}
