import { expand, extract } from '@noble/hashes/hkdf.js';
import { sha384 } from '@noble/hashes/sha2.js';
import { HIERARCHY_INFO, VAULT_MASTER_SIZE } from './constants.js';
import { cloneSecret, zeroize } from './zeroize.js';

const te = new TextEncoder();

export function hkdfSha384(ikm: Uint8Array, salt: Uint8Array, info: string | Uint8Array, length: number): Uint8Array {
  const prk = extract(sha384, ikm, salt);
  try {
    const infoBytes = typeof info === 'string' ? te.encode(info) : info;
    return expand(sha384, prk, infoBytes, length);
  } finally {
    zeroize(prk);
  }
}

export type DomainKeys = {
  passwords: Uint8Array;
  providers: Uint8Array;
  backup: Uint8Array;
  capabilities: Uint8Array;
  space: (spaceId: string) => Uint8Array;
};

/** Derive domain keys from VaultMaster per Zielbild hierarchy. */
export function deriveDomainKeys(vaultMaster: Uint8Array): DomainKeys {
  if (vaultMaster.length !== VAULT_MASTER_SIZE) throw new TypeError('Invalid VaultMaster');
  const salt = new Uint8Array(0);
  return {
    passwords: hkdfSha384(vaultMaster, salt, HIERARCHY_INFO.passwords, 32),
    providers: hkdfSha384(vaultMaster, salt, HIERARCHY_INFO.providers, 32),
    backup: hkdfSha384(vaultMaster, salt, HIERARCHY_INFO.backup, 32),
    capabilities: hkdfSha384(vaultMaster, salt, HIERARCHY_INFO.capabilities, 32),
    space: (spaceId: string) => {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(spaceId)) throw new TypeError('Invalid space id');
      return hkdfSha384(vaultMaster, salt, HIERARCHY_INFO.spaces(spaceId), 32);
    }
  };
}

export function wipeDomainKeys(keys: DomainKeys): void {
  zeroize(keys.passwords, keys.providers, keys.backup, keys.capabilities);
}

export function holdVaultMaster(vaultMaster: Uint8Array): Uint8Array {
  return cloneSecret(vaultMaster);
}
