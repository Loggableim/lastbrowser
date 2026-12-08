import { isReservedAgentPartition } from './agent-execution-partition.js';
import {
  ownerHasWebviewTabBindings,
  readWebviewTabIdFromAttachParams,
  resolveBoundWebviewPartition
} from './webview-tab-partition-registry.js';

/** Persist partitions minted by Main for Space/profile isolation. */
const SPACE_PARTITION_RE = /^persist:space_[a-z0-9_~.-]+$/i;
const HOME_PARTITION_RE = /^persist:space_home_[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;

const ALWAYS_ALLOWED_PARTITIONS = new Set([
  'in-memory-incognito',
  'lastbrowser-protected-unlock'
]);

/** Main-owned Space partitions that shell webviews may attach to. */
let mainOwnedShellPartitions: ReadonlySet<string> = new Set(ALWAYS_ALLOWED_PARTITIONS);

/**
 * Replace the Main-owned shell partition allowlist. Cross-Space session
 * attachment is denied unless the partition was registered by Main.
 */
export function setMainOwnedShellPartitions(partitions: Iterable<string>): void {
  const next = new Set(ALWAYS_ALLOWED_PARTITIONS);
  for (const partition of partitions) {
    if (typeof partition === 'string' && SPACE_PARTITION_RE.test(partition) && !isReservedAgentPartition(partition)) {
      next.add(partition);
    }
  }
  mainOwnedShellPartitions = next;
}

export function isAllowedShellWebViewPartition(partition: unknown): boolean {
  if (typeof partition !== 'string' || !partition) return false;
  if (isReservedAgentPartition(partition)) return false;
  if (ALWAYS_ALLOWED_PARTITIONS.has(partition)) return true;
  if (!SPACE_PARTITION_RE.test(partition)) return false;
  // When Main has registered Space partitions, enforce membership.
  if (mainOwnedShellPartitions.size > ALWAYS_ALLOWED_PARTITIONS.size) {
    return mainOwnedShellPartitions.has(partition);
  }
  // Before Main registers bindings, only home partitions for well-formed
  // profile ids are accepted — never arbitrary Space session attachment.
  return HOME_PARTITION_RE.test(partition);
}

/**
 * Apply a deny-by-default security policy to WebView guests created by the
 * privileged Lastbrowser shell. Keep navigation attributes intact when the
 * partition is Main-allowed; callers may still adjust `params.src` for
 * controlled tab transfers. Returns false when attachment must be blocked.
 */
export function hardenWebViewAttachment(
  webPreferences: Record<string, unknown>,
  params: Record<string, unknown>,
  context?: Readonly<{ ownerWebContentsId?: number }>
): boolean {
  // Electron documents that WebView preload scripts run with Node integration
  // enabled. Never accept a page-supplied preload in a remote browser guest.
  for (const key of ['preload', 'preloadURL', 'preloadUrl', 'additionalArguments']) {
    delete webPreferences[key];
    delete params[key];
  }

  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInSubFrames = false;
  webPreferences.contextIsolation = true;
  webPreferences.sandbox = true;
  webPreferences.webSecurity = true;
  webPreferences.allowRunningInsecureContent = false;
  // Browser guests do not need to create nested WebViews that would otherwise
  // bypass the shell's attachment policy.
  webPreferences.webviewTag = false;

  const tabId = readWebviewTabIdFromAttachParams(params);
  const ownerId = context?.ownerWebContentsId;
  let partition = String(webPreferences.partition ?? params.partition ?? '');
  if (tabId && ownerId !== undefined && ownerHasWebviewTabBindings(ownerId)) {
    const bound = resolveBoundWebviewPartition(ownerId, tabId);
    if (!bound) {
      delete webPreferences.partition;
      delete params.partition;
      return false;
    }
    // Renderer-supplied partition strings are never trusted once Main bindings exist.
    partition = bound;
  }
  if (!isAllowedShellWebViewPartition(partition)) {
    delete webPreferences.partition;
    delete params.partition;
    return false;
  }
  // Force both preference surfaces to the validated Main-allowed value so a
  // renderer cannot attach one preference while navigating another.
  webPreferences.partition = partition;
  params.partition = partition;
  return true;
}
