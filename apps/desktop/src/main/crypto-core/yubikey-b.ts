import { YUBI_SHARE_SIZE } from './constants.js';

/**
 * YubiKey Modus B (Schlüsselanteil) — Phase D implementation surface.
 * Phase A only plans the IKM slot + fail-closed policy helpers.
 * CTAP2 hmac-secret / PIV live in Main during Phase D; shares never leave Core.
 */

export type UnlockPolicyV1 = {
  v: 1;
  require_yubikey_b: boolean;
  /** Opaque credential id / handle; never a raw hmac-secret. */
  credential_id_b64?: string;
  salt_b64?: string;
  recovery_hint?: string;
};

export function assertYubiShare(share: Uint8Array | undefined, required: boolean): void {
  if (required) {
    if (!share || share.length !== YUBI_SHARE_SIZE) {
      throw new Error('YubiKey Modus B share required (require_yubikey_b); unlock refused.');
    }
    return;
  }
  if (share && share.length !== YUBI_SHARE_SIZE) {
    throw new TypeError('yubi_share must be 32 bytes when provided');
  }
}

/** Phase D entry points — fail closed until CTAP2/PIV wiring ships. */
export function registerYubikeyB(): never {
  throw new Error('YubiKey Modus B registration is Phase D; not available in Phase A.');
}

export function removeYubikeyB(): never {
  throw new Error('YubiKey Modus B removal is Phase D; not available in Phase A.');
}

export function unlockWithYubikeyB(): never {
  throw new Error('YubiKey Modus B unlock is Phase D; not available in Phase A.');
}

/** Forbidden: never export hmac-secret / PIV material to renderer or Sidekick. */
export function exportYubiShare(): never {
  throw new Error('Export of YubiKeyShare is forbidden.');
}
