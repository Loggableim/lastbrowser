import path from 'node:path';
import { mkdir } from 'node:fs/promises';

/** `%APPDATA%\Lastbrowser\vault\` (or the active Electron userData vault root). */
export function resolveVaultRoot(userData: string): string {
  return path.join(userData, 'vault');
}

export async function ensureVaultLayout(vaultRoot: string): Promise<void> {
  await mkdir(vaultRoot, { recursive: true, mode: 0o700 });
  await mkdir(path.join(vaultRoot, 'meta'), { recursive: true, mode: 0o700 });
  await mkdir(path.join(vaultRoot, 'providers'), { recursive: true, mode: 0o700 });
  await mkdir(path.join(vaultRoot, 'spaces'), { recursive: true, mode: 0o700 });
  await mkdir(path.join(vaultRoot, 'passwords'), { recursive: true, mode: 0o700 });
  await mkdir(path.join(vaultRoot, 'backup'), { recursive: true, mode: 0o700 });
}

export function providerBlobPath(vaultRoot: string, providerId: string): string {
  const safe = providerId.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_').slice(0, 128);
  if (!safe) throw new TypeError('Invalid provider id');
  return path.join(vaultRoot, 'providers', `${safe}.lbv2`);
}
