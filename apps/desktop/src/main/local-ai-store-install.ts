import { shell } from 'electron';
import { LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY } from './local-ai-optional-package.js';

/**
 * Durable add-on Store ID for the Local-AI optional package.
 * Filled after Partner Center allowlists Optional Packages and the add-on exists.
 */
/** Partner Center Durable add-on for Local-AI engines (created 2026-12-09). */
export const LOCAL_AI_OPTIONAL_ADDON_STORE_ID_DEFAULT = '9PK7QM344RPV';

export const LOCAL_AI_OPTIONAL_ADDON_STORE_ID =
  (process.env.LASTBROWSER_LOCAL_AI_ADDON_STORE_ID || LOCAL_AI_OPTIONAL_ADDON_STORE_ID_DEFAULT).trim();

export type LocalAiStoreInstallResult =
  | { ok: true; method: 'store-protocol'; storeId: string }
  | { ok: false; reason: 'addon_store_id_unconfigured' | 'open_failed'; detail?: string };

/**
 * Open the Microsoft Store product page for the Local-AI engine add-on.
 * After allowlisting, replace with StoreContext.RequestDownloadAndInstallStorePackagesAsync.
 */
export async function openLocalAiOptionalStoreInstall(): Promise<LocalAiStoreInstallResult> {
  if (!LOCAL_AI_OPTIONAL_ADDON_STORE_ID) {
    return {
      ok: false,
      reason: 'addon_store_id_unconfigured',
      detail: `Create the Durable add-on for ${LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY} after Optional Packages permission, then set LASTBROWSER_LOCAL_AI_ADDON_STORE_ID.`
    };
  }
  const url = `ms-windows-store://pdp/?ProductId=${encodeURIComponent(LOCAL_AI_OPTIONAL_ADDON_STORE_ID)}`;
  try {
    await shell.openExternal(url);
    return { ok: true, method: 'store-protocol', storeId: LOCAL_AI_OPTIONAL_ADDON_STORE_ID };
  } catch (error) {
    return {
      ok: false,
      reason: 'open_failed',
      detail: error instanceof Error ? error.message : String(error)
    };
  }
}
