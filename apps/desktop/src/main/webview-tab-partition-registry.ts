import { computeSpacePartition } from './space-partition.js';

/** Renderer tab id → Main-computed session partition for one shell WebContents. */
const bindingsByOwner = new Map<number, Map<string, string>>();

export type WebviewTabPartitionEntry = Readonly<{
  tabId: string;
  profileId: string;
  spacePath?: string | null;
  incognito?: boolean;
}>;

export function syncWebviewTabPartitions(
  ownerWebContentsId: number,
  entries: readonly WebviewTabPartitionEntry[],
  knownSpacePaths?: readonly string[]
): void {
  if (!Number.isSafeInteger(ownerWebContentsId) || ownerWebContentsId <= 0) return;
  const next = new Map<string, string>();
  for (const entry of entries) {
    const tabId = typeof entry.tabId === 'string' ? entry.tabId.trim() : '';
    const profileId = typeof entry.profileId === 'string' ? entry.profileId.trim() : '';
    if (!tabId || !profileId) continue;
    next.set(
      tabId,
      computeSpacePartition(profileId, entry.spacePath ?? null, Boolean(entry.incognito), knownSpacePaths)
    );
  }
  bindingsByOwner.set(ownerWebContentsId, next);
}

export function resolveBoundWebviewPartition(
  ownerWebContentsId: number,
  tabId: string
): string | undefined {
  const owner = bindingsByOwner.get(ownerWebContentsId);
  if (!owner) return undefined;
  return owner.get(tabId);
}

export function ownerHasWebviewTabBindings(ownerWebContentsId: number): boolean {
  return (bindingsByOwner.get(ownerWebContentsId)?.size ?? 0) > 0;
}

export function clearWebviewTabPartitions(ownerWebContentsId: number): void {
  bindingsByOwner.delete(ownerWebContentsId);
}

/** Read tab id from Electron webview attach params (custom attributes are lowercased). */
export function readWebviewTabIdFromAttachParams(params: Record<string, unknown>): string {
  const direct = params.tabid ?? params['data-tab-id'] ?? params.tabId;
  return typeof direct === 'string' ? direct.trim() : '';
}