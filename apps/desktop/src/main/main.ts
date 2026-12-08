import { PasswordVault } from './password-vault.js';
import { passwordContextMenu } from './password-autofill.js';
import { discoverBrowserImport, importBrowserData } from './browser-import.js';
import { BrowserHistoryStorage } from './browser-history-storage.js';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, Notification, powerMonitor, safeStorage, screen, shell, session, webContents, type MessageBoxOptions, type Session } from 'electron';
import { getChatCompletionNotification, shouldNotifyChatCompletion } from './chat-notifications.js';
import { detachRequestKey, ensureDetachedPageReady, isGuestOwnedByRenderer, normalizeRestoredNavigationHistory, parseDetachTabPayload, prepareDetachedWebviewSource, PendingTabDetachRegistry, serializeNavigationHistory } from './window-tab-transfer.js';
import { clearDeletedProfilePartitions } from './profile-partition-cleanup.js';
import { registerBrowserDataCleanupIpc } from './browser-data-cleanup.js';
import { createDownloadOriginTracker } from './download-origin.js';
import { broadcastDownloadSnapshot, createDownloadTracker } from './downloads.js';
import { ExtensionManager } from './extensions.js';
import { isCdpEnabled, resolveCdpPort, setPersistedCdpEnabled } from './cdp.js';
import { loadCdpPreference, saveCdpPreference } from './cdp-settings.js';
import { moduleDirname } from './module-path.js';
import { isAccessAuthPreflightCurrent, readAccessAuthStartupPolicy, type AccessAuthPreflightContext } from './access-auth-preflight.js';
import { SidecarServices, appResourcesDir, checkWebuiHealth, getSidecarStateDirectory, resolveServiceLayout } from './services.js';
import { getStartupLaunchIcon } from './startup-launch-state.js';
import { loadSetupState, saveSetupState } from './setup-store.js';
import {
  addSupermemoryDocument,
  activateAgent,
  addSpace,
  answerAgentSplashQuestion,
  applyCloudSetup,
  banDiscordMember,
  cancelChatStream,
  cancelOnboardingOAuth,
  createAgent,
  completeAgentSplash,
  completeCloudSetup,
  configureDiscord,
  createCron,
  createGmailTask,
  createKanbanTask,
  createProfile,
  createWorkspaceDirectory,
  createWorkspaceFile,
  createSidekickSession,
  deleteAgent,
  deleteCron,
  deleteGmailMessage,
  deleteProfile,
  deleteSkill,
  deleteSession,
  deleteWorkspaceEntry,
  duplicateSession,
  forgetSupermemoryDocument,
  getActivatedAgents,
  getAgent,
  getAgentActivities,
  getAgentMemory,
  getAgentProfiles,
  getAgentSession,
  getAgentSoul,
  getAgentSplashStatus,
  getAgentStats,
  getAgentWorkspaces,
  getAppstoreUpdates,
  getAppstoreSdk,
  getChatStreamStatus,
  getCurrentAgent,
  getDesktopSession,
  getDiscordBotInfo,
  getDiscordGuild,
  getDiscordMember,
  getDiscordStats,
  getDiscordWarns,
  getInsights,
  getActiveDispatches,
  getKanbanBoard,
  getLogs,
  getMemory,
  getMemoryPolicy,
  setMemoryPolicy,
  scopedAgentOperation,
  getOnboardingStatus,
  getSessionDraft,
  getSettings,
  getSkillContent,
  getSupermemoryStatus,
  getSupermemoryDocument,
  getWikiStatus,
  hybridMemorySearch,
  installAppstoreApp,
  kickDiscordMember,
  listAgents,
  listAgentSessions,
  listAgentWorkspace,
  listAppstore,
  listCrons,
  listDiscordChannels,
  listDiscordChannelsTree,
  listDiscordMembers,
  listDiscordMessages,
  listDiscordRoles,
  listGmailAccounts,
  listGmailFolders,
  listGmailMessages,
  listProfiles,
  listSkills,
  listSpaces,
  listSessions,
  listSupermemoryDocuments,
  reindexSupermemory,
  dumpSupermemory,
  listMcpServers,
  saveMcpServers,
  listMcpTools,
  callMcpTool,
  listWorkspace,
  moveGmailMessage,
  pauseCron,
  pollOnboardingOAuth,
  purgeDiscordChannel,
  readGmailMessage,
  readWorkspaceFile,
  removeSpace,
  requestWebui,
  getAccessAuthStatus,
  loginAccessPassword,
  setAccessAuthRequiredHandler,
  getAccessAuthCookie,
  renameSpace,
  renameWorkspaceEntry,
  reorderSpaces,
  renameSession,
  runDispatchOnce,
  resumeCron,
  runCron,
  saveSettings,
  saveAgentProfile,
  saveSkill,
  saveSessionDraft,
  saveWorkspaceFile,
  searchGmailMessages,
  searchSupermemory,
  sendAgentWorkspaceCommand,
  sendDiscordMessage,
  sendGmailMessage,
  sendSidekickMessage,
  setCurrentAgent,
  setDefaultModel,
  startAgentChat,
  startAgentWorkspaceProcess,
  startSidekickChat,
  startQuickChat,
  stopQuickChat,
  cancelQuickChat,
  controlChatMode,
  controlGrill,
  type GrillRequest,
  controlGoalMigration,
  type GoalMigrationRequest,
  type ChatModeRequest,
  controlModelPolicy,
  type ModelPolicyRequest,
  controlNativeChat,
  type NativeChatControlRequest,
  readNativeChatContext,
  nativeChatReadHeaders,
  controlPersistentGoal,
  type PersistentGoalRequest,
  readChildHistory,
  type ChildHistoryRequest,
  startOnboardingOAuth,
  stopAgentWorkspace,
  submitAppstoreApp,
  summarizeGmailThread,
  draftGmailReply,
  getRelatedGmailMessages,
  switchProfile,
  timeoutDiscordMember,
  uninstallAppstoreApp,
  unbanDiscordMember,
  untimeoutDiscordMember,
  updateAgent,
  updateAllAppstore,
  updateCron,
  updateKanbanTask,
  warnDiscordMember,
  writeMemory,
  ensureWebuiAuth,
  getWebuiSessionToken,
  setWebuiBridgeToken,
  getFallbackModel,
  setFallbackModel
} from './sidekick-api.js';
import { installDownloadedUpdateForAppRestart, registerUpdateIpc, startAutoUpdateChecks } from './updates.js';
import { createCdpRestartHandler } from './cdp-restart-flow.js';
import { createAdblockController } from './adblock.js';
import { createSidekickUpdater } from './sidekick-updater.js';
import { subscribeChatStream } from './chat-stream.js';
import { ChatStreamRegistry } from './chat-stream-registry.js';
import { NativeChatStreamController } from './native-chat-stream-controller.js';
import { QuickChatController } from './quick-chat-controller.js';
import type { BrowserScope } from './independent-browser-host.js';
import { createPermissionController, loadTrustedOrigins, resolvePermissionRequest, saveTrustedOrigins, trustedNotificationOriginsFileName, trustedOriginsFileName } from './permissions.js';
import { configureDrmWidevine, initializeCastlabsWidevine, type WidevineReadiness } from './drm.js';
import { appRendererUrl, installAppProtocolHandler, registerAppScheme } from './app-protocol.js';
import { registerWindowControlIpc } from './window-controls.js';
import { startPrimaryInstanceStartup } from './app-startup.js';
import { hardenWebViewAttachment, setMainOwnedShellPartitions } from './webview-security.js';
import {
  clearWebviewTabPartitions,
  syncWebviewTabPartitions,
  type WebviewTabPartitionEntry
} from './webview-tab-partition-registry.js';
import { computeSpacePartition } from './space-partition.js';
import { IndependentController, independentIpcRequest } from './independent-controller.js';
import { installSessionRequestPolicy } from './session-request-policy.js';
import { independentApiRequest } from './sidekick-api.js';
import { assertTrustedShellSender, captureTrustedShellSender } from './ipc-sender.js';
import { CryptoCore, registerVaultIpc } from './crypto-core/index.js';
import { requestScopedWebui } from './scoped-webui-request.js';
import { isReservedAgentPartition } from './agent-execution-partition.js';
import { capturePageDataUrl, normalizeCapturePageRect } from './capture-page.js';
import { createOpenUrlLifecycle } from './open-url-lifecycle.js';
import { registerDefaultSidekickMigrationIpc } from './sidekick-migration.js';
import { describeSidekickAuthStatusFailure, withSidekickWebuiReady } from './sidekick-readiness.js';
import { startTerminal, writeTerminal, resizeTerminal, closeTerminal, getTerminalIds, closeAllTerminals } from './terminal-process.js';
import { createAppTray, setupMinimizeToTray, type TrayController } from './tray.js';
import { createMainWindowOptions, installBrowserChrome } from './window-chrome.js';
import { appendWindowsFirstPaintSwitches, installWindowsFirstPaintNudge } from './windows-presentation.js';
import { registerBrowserContextMenu } from './browser-context-menu.js';
import { defaultSearchEngineId, searchEngineById } from './browser-search.js';
import { registerBrowserNavigationCommands, registerBrowserShortcuts } from './shortcuts.js';
import { openAuthConnectWindow, isStreamingLoginUrl, openExternalUrl } from './auth-window.js';
import { synthesizeTabs, extractActiveWebview, type TabSynthesisOptions } from './tab-intelligence.js';
import { configureProfileDirectory, defaultBrowserProfileDirectory } from './profile-directory.js';
import { loadProtectedRendererSeed } from './protected-renderer-seed.js';
import { resolveSpaceMigrationLayout } from './space-migration-layout.js';
import { spaceMigrationPrerequisite } from './windows-space-runtime.js';
import { encodeWindowsSpaceMigrationRequest } from './windows-space-migration-request.js';
import { launchWindowsSpaceMigration } from './windows-space-migration-launch.js';
import { protectedSpaceLinksSwitch, readProtectedSpaceLinks } from './protected-space-process.js';

const protectedProfileStartup = configureProfileDirectory(app);

process.on('uncaughtException', (err, origin) => {
  console.error('[lastbrowser uncaughtException]', origin, err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[lastbrowser unhandledRejection]', reason);
});
app.on('render-process-gone', (_event, _contents, details) => {
  console.error('[lastbrowser render-process-gone]', details);
});
app.on('child-process-gone', (_event, details) => {
  console.error('[lastbrowser child-process-gone]', details);
});

const mainDir = moduleDirname(import.meta.url);
const cdpPreference = protectedProfileStartup ? { enabled: false } : loadCdpPreference(app.getPath('userData'));
setPersistedCdpEnabled(cdpPreference.enabled);
let mainWindow: BrowserWindow | null = null;
let appReady = false;
const secondaryWindows = new Set<BrowserWindow>();
type DetachedTabTransfer = {
  transferId: string;
  payload: { tab: any; spacePath?: string; navigationHistory?: ReturnType<typeof serializeNavigationHistory> };
  resolve: (acknowledged: boolean) => void;
  timeout: NodeJS.Timeout;
  historyRestorePromise?: Promise<boolean>;
  acknowledgePromise?: Promise<boolean>;
};
const detachedWindowWebContents = new Set<number>();
const detachedTabTransfers = new Map<number, DetachedTabTransfer>();
const pendingTabDetaches = new PendingTabDetachRegistry<unknown>();

async function restoreDetachedNavigationHistory(
  guest: Electron.WebContents,
  history: NonNullable<DetachedTabTransfer['payload']['navigationHistory']>
): Promise<boolean> {
  try {
    await guest.navigationHistory.restore(history);
  } catch (error) {
    console.warn('[lastbrowser] Could not restore detached tab navigation history:', error);
    return false;
  }

  const activeEntry = history.entries[history.index];
  if (!activeEntry) return false;
  const matchesSource = await normalizeRestoredNavigationHistory(
    history,
    guest.navigationHistory,
    (index) => new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        guest.removeListener('did-finish-load', onFinished);
        guest.removeListener('did-fail-load', onFailed);
      };
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve();
      };
      const onFinished = () => {
        if (guest.navigationHistory.getActiveIndex() === index
          && guest.getURL() === activeEntry.url) finish();
      };
      const onFailed = (_event: Electron.Event, errorCode: number, errorDescription: string, validatedURL: string, isMainFrame: boolean) => {
        if (isMainFrame && validatedURL === activeEntry.url) {
          finish(new Error(`Could not load restored history entry (${errorCode}): ${errorDescription}`));
        }
      };
      const timeout = setTimeout(() => finish(new Error('Timed out loading the restored history entry.')), 15_000);
      guest.on('did-finish-load', onFinished);
      guest.on('did-fail-load', onFailed);
      guest.navigationHistory.goToIndex(index);
      onFinished();
    })
  );
  if (matchesSource && guest.getURL() === activeEntry.url) return true;
  console.warn('[lastbrowser] Could not verify detached tab navigation history after restore.');
  return false;
}

let services: SidecarServices | null = null;
const accessAuthPreflightScopeId = randomUUID();
const latestAccessAuthPreflightRequestBySender = new WeakMap<Electron.WebContents, number>();
let appTray: TrayController | null = null;
let isQuitting = false;
let widevineReadiness: WidevineReadiness = { status: 'pending', reason: 'initializing' };
let quitCleanupComplete = false;
let protectedSpaceMigrationStarting = false;
let quitCleanupStarted = false;
let independentController: IndependentController | null = null;
let quickChatController: QuickChatController | null = null;
function isTrustedShell(contents: Electron.WebContents): boolean {
  return Boolean((mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents === contents)
    || [...secondaryWindows].some(window => !window.isDestroyed() && window.webContents === contents));
}
async function boundChatRequest(event: Electron.IpcMainInvokeEvent, raw: unknown, workspaceField: 'workspace' | 'workspacePath', includeScope = false): Promise<Record<string, any>> {
  const recheck = captureTrustedShellSender(event, isTrustedShell);
  if (raw !== undefined && (!raw || typeof raw !== 'object' || Array.isArray(raw))) throw new Error('Invalid chat request');
  const request = { ...(raw as Record<string, any> | undefined) };
  if ('spaceScope' in request || 'space_scope' in request || 'nativeBridgeNonce' in request)
    throw new Error('Renderer cannot choose the native chat scope');
  const selectedProfile = request.profile ?? 'default', workspace = request[workspaceField] ?? null;
  if (typeof selectedProfile !== 'string' || (workspace !== null && typeof workspace !== 'string')) throw new Error('Invalid chat Space');
  const backendProfileName = typeof request.backendProfileName === 'string' ? request.backendProfileName : undefined;
  const binding = await independentController?.lookupBinding(selectedProfile, workspace, backendProfileName);
  recheck();
  if (!binding) return request; // existing, unresolved chats retain their legacy route
  return { ...request, profile: binding.backendProfileName,
    ...(includeScope ? { spaceScope: binding.scope, nativeBridgeNonce: services?.getLayout().bridgeToken } : {}) };
}
async function boundPurposeChatRequest(event: Electron.IpcMainInvokeEvent, raw: unknown): Promise<Record<string, any>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid chat command');
  const request = { ...(raw as Record<string, any>) };
  if (request.browserProfileId !== undefined) {
    if (typeof request.browserProfileId !== 'string' || !request.browserProfileId.trim()) throw new Error('Invalid browser profile');
    request.profile = request.browserProfileId;
  }
  return boundChatRequest(event, request, 'workspacePath', true);
}
function quitIfLastShellClosed(): void {
  if (!isQuitting && process.platform !== 'darwin' && !mainWindow && secondaryWindows.size === 0) app.quit();
}
const adblockPreferencePath = path.join(app.getPath('userData'), 'adblock-preference');
let adblockEnabled = true;
try { adblockEnabled = readFileSync(adblockPreferencePath, 'utf8') !== 'disabled'; } catch {}
const adblock = createAdblockController({ enabled: adblockEnabled });
const sidekickUpdater = createSidekickUpdater();
const agentWorkspaceStreams = new Map<string, AbortController>();
const chatStreams = new ChatStreamRegistry();
const nativeChatStreams = new NativeChatStreamController({
  isShell: isTrustedShell,
  registry: chatStreams,
  readContext: binding => readNativeChatContext(requireWebuiUrl(), { ...binding,
    workspacePath: binding.workspacePath ?? undefined, nativeBridgeNonce: services?.getLayout().bridgeToken }),
  subscribeTransport: (binding, onEvent) => subscribeChatStream(requireWebuiUrl(), binding.streamId,
    getWebuiSessionToken(), onEvent, undefined, getAccessAuthCookie(), nativeChatReadHeaders({
      profile: binding.profile, workspacePath: binding.workspacePath ?? undefined,
      nativeBridgeNonce: binding.nativeChat ? services?.getLayout().bridgeToken : undefined })),
  statusTransport: binding => getChatStreamStatus(requireWebuiUrl(), binding.streamId, undefined,
    nativeChatReadHeaders({ profile: binding.profile, workspacePath: binding.workspacePath ?? undefined,
      nativeBridgeNonce: binding.nativeChat ? services?.getLayout().bridgeToken : undefined })),
  cancelTransport: binding => cancelChatStream(requireWebuiUrl(), binding.streamId, undefined, binding.profile)
});
const downloadOrigins = createDownloadOriginTracker();
const downloads = createDownloadTracker({ resolveOrigin: (contents, urls) => downloadOrigins.resolve(contents, urls), denyDownload: contents => {
  const id = (contents as { id?: number } | null)?.id;
  return typeof id === 'number' && Boolean(independentController?.ownsWebContents(id));
} });
// Trusted origins live next to the app's other settings so a video-call site the
// user allowed once does not have to be allowed again after a restart.
const trustedOriginsPath = path.join(app.getPath('userData'), trustedOriginsFileName);
const trustedNotificationOriginsPath = path.join(app.getPath('userData'), trustedNotificationOriginsFileName);
const trustedOriginsFs = { existsSync, readFileSync, writeFileSync };
const permissions = createPermissionController(
  loadTrustedOrigins(trustedOriginsPath, trustedOriginsFs),
  loadTrustedOrigins(trustedNotificationOriginsPath, trustedOriginsFs)
);
permissions.onTrustedChange((origins) => saveTrustedOrigins(trustedOriginsPath, origins, trustedOriginsFs));
permissions.onNotificationTrustedChange((origins) => saveTrustedOrigins(trustedNotificationOriginsPath, origins, trustedOriginsFs));
const pendingNotificationPrompts = new Map<string, Promise<boolean>>();

async function promptForWebsiteNotifications(contents: Electron.WebContents, requestingUrl: string): Promise<boolean> {
  let origin: string;
  try {
    origin = new URL(requestingUrl).origin;
  } catch {
    return false;
  }
  const pending = pendingNotificationPrompts.get(origin);
  if (pending) return pending;

  const prompt = (async () => {
    const hostContents = contents.hostWebContents ?? contents;
    const owner = BrowserWindow.fromWebContents(hostContents);
    const hostname = new URL(origin).host;
    const options: MessageBoxOptions = {
      type: 'question',
      title: 'Website notifications',
      message: `Allow ${hostname} to send desktop notifications?`,
      detail: 'An allow choice is remembered for this website. Blocking keeps notifications disabled.',
      buttons: ['Allow', 'Block'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    };
    const result = owner && !owner.isDestroyed()
      ? await dialog.showMessageBox(owner, options)
      : await dialog.showMessageBox(options);
    if (result.response !== 0) return false;
    permissions.trustNotificationOrigin(origin);
    return true;
  })();

  pendingNotificationPrompts.set(origin, prompt);
  try {
    return await prompt;
  } finally {
    if (pendingNotificationPrompts.get(origin) === prompt) pendingNotificationPrompts.delete(origin);
  }
}
let currentAssistantName = 'Nova';
let currentLocale = 'en';
let currentSearchEngineId = defaultSearchEngineId;
const activeSessions = new Set<Session>();
const extensionManager = new ExtensionManager(app.getPath('userData'), () => Array.from(activeSessions));

import { extractUrlFromArgs } from './url-dispatch.js';
export { extractUrlFromArgs };

export function dispatchOpenUrl(targetUrl: string, onDelivered?: () => void): void {
  openUrlLifecycle.dispatchOpenUrl(targetUrl, onDelivered);
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow(createMainWindowOptions(mainDir, screen.getPrimaryDisplay().workAreaSize));
  registerBrowserNavigationCommands(window);
  installWindowsFirstPaintNudge(window);
  mainWindow = window;

  const rendererStartedAt = Date.now();
  const logRendererLifecycle = (event: string, detail?: Record<string, unknown>): void => {
    console.info('[lastbrowser startup-renderer]', {
      event,
      elapsedMs: Date.now() - rendererStartedAt,
      mainFrameLoading: window.webContents.isLoadingMainFrame(),
      ...detail
    });
  };
  window.webContents.on('dom-ready', () => logRendererLifecycle('dom-ready'));
  window.webContents.on('console-message', (details) => {
    if (details.message === '[lastbrowser react-root-committed]' && details.frame === window.webContents.mainFrame) {
      logRendererLifecycle('react-root-committed');
    }
  });
  window.webContents.on('did-start-loading', () => logRendererLifecycle('did-start-loading'));
  window.webContents.on('did-stop-loading', () => logRendererLifecycle('did-stop-loading'));
  window.webContents.on('did-finish-load', () => logRendererLifecycle('did-finish-load'));
  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
    if (isMainFrame) logRendererLifecycle('did-fail-load', { errorCode, errorDescription });
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    logRendererLifecycle('render-process-gone', { reason: details.reason, exitCode: details.exitCode });
    openUrlLifecycle.onWindowNavigating(window);
  });
  window.webContents.on('unresponsive', () => logRendererLifecycle('unresponsive'));
  window.webContents.on('responsive', () => logRendererLifecycle('responsive'));
  window.once('ready-to-show', () => logRendererLifecycle('ready-to-show'));

  window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) openUrlLifecycle.onWindowNavigating(window);
  });
  window.webContents.on('ipc-message', (event, channel) => {
    if (channel !== 'lastbrowser:browser:openTabReady') return;
    try {
      assertTrustedShellSender(event, contents => contents === window.webContents);
    } catch {
      return;
    }
    openUrlLifecycle.onWindowReady(window);
  });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
    quitIfLastShellClosed();
  });

  window.on('maximize', () => {
    if (!window.isDestroyed()) {
      window.webContents.send('lastbrowser:window:maximizeChanged', true);
    }
  });

  window.on('unmaximize', () => {
    if (!window.isDestroyed()) {
      window.webContents.send('lastbrowser:window:maximizeChanged', false);
    }
  });

  window.on('enter-full-screen', () => {
    if (!window.isDestroyed()) {
      window.webContents.send('lastbrowser:window:fullScreenChanged', true);
    }
  });

  window.on('leave-full-screen', () => {
    if (!window.isDestroyed()) {
      window.webContents.send('lastbrowser:window:fullScreenChanged', false);
    }
  });

  setupMinimizeToTray(window, () => {
    if (protectedProfileStartup || isQuitting || process.platform === 'darwin' || !appTray?.tray || appTray.tray.isDestroyed()) return false;
    return true;
  });

  const rendererUrl = process.env.LASTBROWSER_RENDERER_URL;
  if (rendererUrl) {
    void window.loadURL(rendererUrl);
  } else {
    // app:// (not file://) so localStorage persists — see app-protocol.ts.
    void window.loadURL(appRendererUrl());
  }

  // Handle cold-start URL (e.g. launched by clicking link in an external app)
  const initialUrl = extractUrlFromArgs(process.argv);
  if (initialUrl) {
    dispatchOpenUrl(initialUrl);
  }
  return window;
}

const openUrlLifecycle = createOpenUrlLifecycle({
  getMainWindow: () => mainWindow,
  createMainWindow: createWindow,
  isAppReady: () => appReady
});

let passwordAccessEpoch = 0;
type PasswordDestination = { profileId: string; epoch: number };
let passwordDestinations = new WeakMap<Electron.WebContents, PasswordDestination>();
let passwordHumanGuests = new WeakMap<Electron.WebContents, { guest: Electron.WebContents; targetSession: Electron.Session }>();
const passwordVault = new PasswordVault(() => app.getPath('userData'));
const cryptoCore = new CryptoCore(app.getPath('userData'), safeStorage);
async function authorizePasswordAccess(): Promise<() => void> {
  const epoch = passwordAccessEpoch;
  const check = () => { if (passwordAccessEpoch !== epoch) throw new Error('Unlock LastBrowser before accessing passwords.'); };
  try {
    const auth = await getAccessAuthStatus(requireWebuiUrl());
    check();
    if (!(auth.auth_enabled === false || auth.auth_enabled === true && auth.logged_in === true)) throw new Error('Locked');
    return check;
  } catch { throw new Error('Unlock LastBrowser before accessing passwords.'); }
}
function broadcastAccessAuthLocked(): void {
  passwordAccessEpoch++;
  passwordDestinations = new WeakMap();
  passwordHumanGuests = new WeakMap();
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
    try { window.webContents.send('lastbrowser:access-auth-locked'); } catch { /* Window closed during broadcast. */ }
  }
}

function isHumanPasswordGuest(guest: Electron.WebContents): boolean {
  const owner = guest.hostWebContents;
  return !guest.isDestroyed() && guest.getType() === 'webview' && Boolean(owner && !owner.isDestroyed() && isTrustedShell(owner)
    && isGuestOwnedByRenderer(guest, owner.id) && !independentController?.ownsWebContents(guest.id));
}
async function observePasswordGuestFocus(guest: Electron.WebContents): Promise<void> {
  if (!isHumanPasswordGuest(guest) || !guest.isFocused()) return;
  const owner = guest.hostWebContents!;
  const captured = { guest, targetSession: guest.session };
  passwordHumanGuests.set(owner, captured);
  passwordDestinations.delete(owner);
  guest.once('destroyed', () => { if (passwordHumanGuests.get(owner) === captured) { passwordHumanGuests.delete(owner); passwordDestinations.delete(owner); } });
  const epoch = passwordAccessEpoch;
  try {
    const profileId = await independentController?.browserProfileForSession(captured.targetSession);
    if (profileId && epoch === passwordAccessEpoch && passwordHumanGuests.get(owner) === captured && isHumanPasswordGuest(guest)
      && guest.isFocused() && guest.session === captured.targetSession && !passwordDestinations.has(owner))
      passwordDestinations.set(owner, { profileId, epoch });
  } catch { /* Unknown or agent sessions never establish password authority. */ }
}
async function passwordDestination(event: Electron.IpcMainInvokeEvent, requested: unknown, mayConfirm: boolean): Promise<{ profileId: string; check: () => void } | null> {
  const recheck = captureTrustedShellSender(event, isTrustedShell);
  const owner = recheck();
  if (typeof requested !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(requested)) throw new Error('Invalid browser profile.');
  const epoch = passwordAccessEpoch;
  let binding = passwordDestinations.get(owner);
  if (!binding || binding.epoch !== epoch || binding.profileId !== requested) {
    const observed = passwordHumanGuests.get(owner);
    if ((!binding || binding.epoch !== epoch) && observed && isHumanPasswordGuest(observed.guest) && observed.guest.session === observed.targetSession) {
      const mainProfile = await independentController?.browserProfileForSession(observed.targetSession);
      recheck();
      if (epoch !== passwordAccessEpoch || passwordHumanGuests.get(owner) !== observed) throw new Error('Password destination changed.');
      const currentBinding = passwordDestinations.get(owner);
      if (currentBinding !== binding) {
        if (currentBinding?.profileId !== requested || currentBinding.epoch !== epoch) throw new Error('Password destination changed.');
        binding = currentBinding;
      }
      if (!binding && mainProfile === requested) { binding = { profileId: mainProfile, epoch }; passwordDestinations.set(owner, binding); }
    }
  }
  if (!binding || binding.epoch !== epoch || binding.profileId !== requested) {
    if (!mayConfirm) return null;
    const parent = BrowserWindow.fromWebContents(owner);
    if (!parent || parent.isDestroyed()) throw new Error('Password access needs a browser window.');
    const prior = passwordDestinations.get(owner);
    const de = currentLocale.startsWith('de');
    const answer = await dialog.showMessageBox(parent, { type: 'question', title: de ? 'Passwortspeicher freigeben' : 'Authorize password vault',
      message: de ? 'Passwortspeicher für dieses Browserprofil öffnen?' : 'Open the password vault for this browser profile?',
      detail: (de ? 'Browserprofil-ID: ' : 'Browser profile ID: ') + requested + (de
        ? '\n\nPasswörter und Kontodaten werden ausschließlich diesem Profil zugeordnet. Bestätige das Ziel, bevor du Metadaten siehst oder eine Exportdatei importierst.'
        : '\n\nPasswords and account metadata belong only to this profile. Confirm the destination before viewing metadata or importing an export file.'),
      buttons: de ? ['Speicher öffnen', 'Abbrechen'] : ['Open vault', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
    recheck();
    if (epoch !== passwordAccessEpoch || passwordDestinations.get(owner) !== prior) throw new Error('Password destination changed.');
    if (answer.response !== 0) return null;
    const checkAuth = await authorizePasswordAccess(); recheck(); checkAuth();
    if (epoch !== passwordAccessEpoch || passwordDestinations.get(owner) !== prior) throw new Error('Password destination changed.');
    binding = { profileId: requested, epoch }; passwordDestinations.set(owner, binding);
  }
  if (!binding || binding.epoch !== epoch || binding.profileId !== requested) throw new Error('Authorize the exact requested password profile.');
  const capturedBinding = binding;
  const check = () => { recheck(); if (epoch !== passwordAccessEpoch || passwordDestinations.get(owner) !== capturedBinding || capturedBinding.profileId !== requested) throw new Error('Password destination changed.'); };
  check();
  return { profileId: capturedBinding.profileId, check };
}

async function resolveSetupProfile(event: Electron.IpcMainInvokeEvent, selected: unknown): Promise<string> {
  const recheck = captureTrustedShellSender(event, isTrustedShell);
  if (!selected || typeof selected !== 'object' || Array.isArray(selected)) throw new Error('Invalid setup Space');
  const value = selected as Record<string, unknown>;
  if (Object.keys(value).some(key => !['browserProfileId', 'workspacePath', 'backendProfileName'].includes(key))
    || typeof value.browserProfileId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value.browserProfileId)
    || !(value.workspacePath === null || typeof value.workspacePath === 'string' && value.workspacePath.length <= 2048 && !/[\x00-\x1f]/.test(value.workspacePath))
    || typeof value.backendProfileName !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value.backendProfileName)) throw new Error('Invalid setup Space');
  const binding = await independentController?.lookupBinding(value.browserProfileId, value.workspacePath as string | null, value.backendProfileName);
  recheck();
  if (!binding || binding.scope.browserProfileId !== value.browserProfileId || binding.backendProfileName !== value.backendProfileName)
    throw new Error('The selected Space has no matching backend profile binding');
  return binding.backendProfileName;
}

function registerIpc(): void {
  ipcMain.handle('lastbrowser:protected-space-selection', async (event, selection: unknown) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    recheck();
    if (process.platform !== 'win32' || protectedProfileStartup || !independentController) return null;
    const auth = await authorizePasswordAccess();
    const bindings = await independentController.protectedSpaceBindings();
    recheck(); auth();
    if (selection === undefined) {
      const counts = new Map<string, number>();
      for (const { spaceId } of bindings) counts.set(spaceId, (counts.get(spaceId) ?? 0) + 1);
      const [unavailable, hardwareUnavailable] = path.relative(app.getPath('userData'), defaultBrowserProfileDirectory(app))
        ? ['runtime', 'runtime'] as const
        : await Promise.all([
          spaceMigrationPrerequisite(process.resourcesPath, 'local'),
          spaceMigrationPrerequisite(process.resourcesPath, 'tpm')
        ]);
      recheck(); auth();
      return { unavailable, hardwareUnavailable, spaces: bindings.filter(record => counts.get(record.spaceId) === 1)
        .map(({ spaceId, name, browserProfileId, workspacePath, partitionKey }) => ({
          spaceId, name, profileId: browserProfileId, spacePath: workspacePath ?? '',
          sessionKey: `${browserProfileId}::${partitionKey.slice('persist:space_'.length, -browserProfileId.length - 1)}`
        })) };
    }
    if (!Array.isArray(selection) || selection.length !== 2
      || !selection.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128)) {
      throw new Error('Invalid protected Space selection');
    }
    resolveSpaceMigrationLayout(app.getPath('userData'), bindings, selection[0], selection[1]);
    return { valid: true };
  });
  ipcMain.handle('lastbrowser:configure-protected-spaces', async (event, proposal: unknown, primary: unknown, emergency: unknown) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    recheck();
    if (process.platform !== 'win32' || protectedProfileStartup || !independentController || !services || isQuitting
      || protectedSpaceMigrationStarting || !(primary instanceof Uint8Array) || !(emergency instanceof Uint8Array)
      || path.relative(app.getPath('userData'), defaultBrowserProfileDirectory(app))) throw new Error('Space migration is unavailable');
    protectedSpaceMigrationStarting = true;
    let frame: Buffer | undefined;
    try {
      const auth = await authorizePasswordAccess();
      const bindings = await independentController.protectedSpaceBindings();
      recheck(); auth();
      frame = encodeWindowsSpaceMigrationRequest(proposal, primary, emergency);
      primary.fill(0);
      emergency.fill(0);
      const selected = proposal as { primarySpaceId: string; decoySpaceId: string; protection?: 'local' | 'tpm' };
      if (await spaceMigrationPrerequisite(process.resourcesPath, selected.protection)) throw new Error('A protected Space prerequisite is unavailable');
      recheck(); auth();
      resolveSpaceMigrationLayout(app.getPath('userData'), bindings, selected.primarySpaceId, selected.decoySpaceId);
      await independentController.shutdown();
      await services.stopForProfileMigration();
      recheck(); auth();
      await launchWindowsSpaceMigration(process.execPath, app.isPackaged ? [] : [app.getAppPath()], frame);
      quitCleanupComplete = true;
      setImmediate(() => app.quit());
      return true;
    } catch (error) {
      protectedSpaceMigrationStarting = false;
      throw error;
    } finally {
      primary.fill(0);
      emergency.fill(0);
      frame?.fill(0);
    }
  });
  ipcMain.handle('lastbrowser:protected-renderer-seed', async event => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    recheck();
    if (!protectedProfileStartup) return null;
    const result = await loadProtectedRendererSeed(app.getPath('userData'));
    recheck();
    return result;
  });
  const browserHistoryStorage = new BrowserHistoryStorage(app.getPath('userData'));
  for (const operation of ['load', 'merge', 'replace'] as const) {
    ipcMain.handle(`lastbrowser:history:${operation}`, async (event, request: unknown) => {
      const recheck = captureTrustedShellSender(event, isTrustedShell);
      recheck();
      if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid history request.');
      const value = request as { profileId?: unknown; entries?: unknown };
      if (typeof value.profileId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value.profileId)) throw new Error('Invalid history profile.');
      const result = operation === 'load' ? await browserHistoryStorage.load(value.profileId)
        : operation === 'merge' ? await browserHistoryStorage.merge(value.profileId, value.entries)
          : await browserHistoryStorage.replace(value.profileId, value.entries);
      recheck();
      return result;
    });
  }
  setAccessAuthRequiredHandler(broadcastAccessAuthLocked);
  ipcMain.handle('lastbrowser:independent:request', (event, request) => {
    return independentIpcRequest(independentController, event, request);
  });
  ipcMain.handle('lastbrowser:system:getCursorPosition', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window.isDestroyed()) return null;
    const cursor = screen.getCursorScreenPoint();
    const content = window.getContentBounds();
    return { x: cursor.x - content.x, y: cursor.y - content.y, visible: window.isVisible() };
  });
  ipcMain.handle('lastbrowser:system:captureWindowRect', async (event, value: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window.isDestroyed() || !value || typeof value !== 'object') return null;
    const rect = value as Record<string, unknown>;
    const numbers = [rect.x, rect.y, rect.width, rect.height].map(Number);
    if (!numbers.every(Number.isFinite) || numbers[2] <= 0 || numbers[3] <= 0) return null;
    const [contentWidth, contentHeight] = window.getContentSize();
    const width = Math.min(256, Math.round(numbers[2]), contentWidth);
    const height = Math.min(256, Math.round(numbers[3]), contentHeight);
    const x = Math.max(0, Math.min(contentWidth - width, Math.round(numbers[0])));
    const y = Math.max(0, Math.min(contentHeight - height, Math.round(numbers[1])));
    if (width <= 0 || height <= 0) return null;
    return capturePageDataUrl(() => window.webContents.capturePage({ x, y, width, height }));
  });
  ipcMain.handle('lastbrowser:system:captureGuestRect', async (event, guestWebContentsId: unknown, value: unknown) => {
    const guestId = Number(guestWebContentsId);
    if (!Number.isInteger(guestId) || guestId <= 0) return null;
    const guest = webContents.fromId(guestId);
    const rect = normalizeCapturePageRect(value);
    if (!guest || guest.isDestroyed() || !rect || !isGuestOwnedByRenderer(guest, event.sender.id)) return null;
    return capturePageDataUrl(() => guest.capturePage(rect));
  });
  ipcMain.handle('lastbrowser:passwords:open', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    const checkAuth = await authorizePasswordAccess(); recheck(); checkAuth();
    const destination = await passwordDestination(event, request?.profileId, true); checkAuth();
    if (!destination) return false;
    destination.check(); return true;
  });
  ipcMain.handle('lastbrowser:passwords:list', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    const checkAuth = await authorizePasswordAccess(); recheck(); checkAuth();
    const destination = await passwordDestination(event, request?.profileId, false); checkAuth();
    if (!destination) return { available: passwordVault.available(), entries: [], authorizationRequired: true };
    const result = await passwordVault.list(destination.profileId); destination.check(); checkAuth();
    return { ...result, authorizationRequired: false };
  });
  ipcMain.handle('lastbrowser:passwords:importCsv', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    const checkAuth = await authorizePasswordAccess(); const owner = recheck(); checkAuth();
    const destination = await passwordDestination(event, request?.profileId, true); checkAuth();
    if (!destination) return { cancelled: true, imported: 0, duplicates: 0, conflicts: 0, invalid: 0 };
    destination.check();
    if (!passwordVault.available()) throw new Error('Operating system password encryption is unavailable. Nothing was imported.');
    const parent = BrowserWindow.fromWebContents(owner);
    if (!parent) throw new Error('Password import needs a browser window.');
    const result = await dialog.showOpenDialog(parent, { title: currentLocale.startsWith('de') ? 'Passwörter aus Browser-CSV importieren' : 'Import passwords from browser CSV', properties: ['openFile'], filters: [{ name: 'Browser password CSV', extensions: ['csv'] }] });
    destination.check(); checkAuth();
    if (result.canceled || result.filePaths.length !== 1) return { cancelled: true, imported: 0, duplicates: 0, conflicts: 0, invalid: 0 };
    const checkFreshAuth = await authorizePasswordAccess(); destination.check(); checkAuth(); checkFreshAuth();
    return passwordVault.importFile(destination.profileId, result.filePaths[0], () => { destination.check(); checkAuth(); checkFreshAuth(); });
  });
  ipcMain.handle('lastbrowser:passwords:remove', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    const checkAuth = await authorizePasswordAccess(); recheck(); checkAuth();
    const destination = await passwordDestination(event, request?.profileId, false); checkAuth();
    if (!destination) throw new Error('Authorize the password vault for this browser profile first.');
    return passwordVault.remove(destination.profileId, request?.id, () => { destination.check(); checkAuth(); });
  });
  ipcMain.handle('lastbrowser:system:discoverBrowserImport', (event) => {
    if (!isTrustedShell(event.sender)) throw new Error('Untrusted import caller.');
    return discoverBrowserImport();
  });
  ipcMain.handle('lastbrowser:system:importBrowserData', (event, value: unknown) => {
    if (!isTrustedShell(event.sender)) throw new Error('Untrusted import caller.');
    return importBrowserData(value, resolveServiceLayout(appResourcesDir(), undefined, process.env, process.platform, app.isPackaged).pythonExe);
  });
  ipcMain.handle('lastbrowser:system:isDefaultBrowser', (event) => {
    if (!isTrustedShell(event.sender)) return false;
    if (typeof app?.isDefaultProtocolClient !== 'function') return false;
    return app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https');
  });
  ipcMain.handle('lastbrowser:system:setDefaultBrowser', async (event) => {
    if (!isTrustedShell(event.sender)) return false;
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:defaultapps');
      return true; // Settings opened; only isDefaultBrowser confirms the OS choice.
    }
    if (typeof app?.setAsDefaultProtocolClient !== 'function') return false;
    return app.setAsDefaultProtocolClient('http') && app.setAsDefaultProtocolClient('https');
  });
  ipcMain.handle('lastbrowser:system:openExternal', (_event, url: string) => openExternalUrl(url, {
    platform: process.platform,
    shellOpenExternal: (targetUrl) => shell.openExternal(targetUrl)
  }));

  ipcMain.handle('lastbrowser:notifications:chatCompleted', (event, enabled: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || !shouldNotifyChatCompletion(enabled, window.isFocused()) || !Notification.isSupported()) return false;
    new Notification(getChatCompletionNotification(currentLocale)).show();
    return true;
  });
  ipcMain.handle('lastbrowser:i18n:setLocale', (_event, locale: unknown) => {
    if (typeof locale === 'string' && locale.trim()) {
      currentLocale = locale.trim();
      appTray?.updateMenu();
    }
    return true;
  });
  ipcMain.handle('lastbrowser:browser:setSearchEngine', (event, id: unknown) => {
    if (!isTrustedShell(event.sender) || typeof id !== 'string' || searchEngineById(id).id !== id) return false;
    currentSearchEngineId = id;
    return true;
  });
  registerBrowserDataCleanupIpc(ipcMain, () => {
    const targets = Array.from(activeSessions);
    if (!targets.includes(session.defaultSession)) targets.push(session.defaultSession);
    return targets;
  });
  ipcMain.handle('lastbrowser:browser:syncWebviewTabPartitions', (event, payload: unknown) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false };
    const request = payload as { entries?: unknown; knownSpacePaths?: unknown };
    if (!Array.isArray(request.entries)) return { ok: false };
    const entries: WebviewTabPartitionEntry[] = [];
    for (const item of request.entries) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const row = item as Record<string, unknown>;
      if (typeof row.tabId !== 'string' || typeof row.profileId !== 'string') continue;
      entries.push({
        tabId: row.tabId,
        profileId: row.profileId,
        spacePath: typeof row.spacePath === 'string' ? row.spacePath : null,
        incognito: row.incognito === true
      });
    }
    const knownSpacePaths = Array.isArray(request.knownSpacePaths)
      ? request.knownSpacePaths.filter((value): value is string => typeof value === 'string' && value.length <= 2048)
      : undefined;
    syncWebviewTabPartitions(event.sender.id, entries, knownSpacePaths);
    recheck();
    return { ok: true };
  });
  ipcMain.handle('lastbrowser:browser:clearDeletedProfileData', async (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, cleared: 0, error: 'Invalid browser profile cleanup request.' };
    }
    const request = payload as { profileId?: unknown; spacePaths?: unknown };
    if (typeof request.profileId !== 'string' || !Array.isArray(request.spacePaths)) {
      return { ok: false, cleared: 0, error: 'Invalid browser profile cleanup request.' };
    }
    const spacePaths = (request.spacePaths as unknown[]).filter((value): value is string => typeof value === 'string' && value.length <= 2048);
    return clearDeletedProfilePartitions(request.profileId, spacePaths, (partition) => session.fromPartition(partition));
  });
  ipcMain.handle('lastbrowser:services:status', () => {
    const status = services?.getStatus();
    return status ? { ...status, desktopVersion: app.getVersion(), drm: widevineReadiness } : status;
  });
    ipcMain.handle('lastbrowser:services:start', async () => {
      try {
        await services?.start();
        await ensureSidecarAuth();
        await independentController?.start();
      } catch (error) {
        console.error('[lastbrowser] Failed to start services:', error);
      }
      return services?.getStatus();
    });
  ipcMain.handle('lastbrowser:services:stop', () => {
    return (independentController?.disconnect('services_stopped') ?? Promise.resolve()).then(() => {
      services?.stop(); return services?.getStatus();
    });
  });
  ipcMain.handle('lastbrowser:setup:load', async () => {
    const state = await loadSetupState(app.getPath('userData'));
    if (state.botName) currentAssistantName = state.botName;
    return state;
  });
  ipcMain.handle('lastbrowser:setup:save', async (_event, state) => {
    const saved = await saveSetupState(app.getPath('userData'), state);
    if (saved.botName) currentAssistantName = saved.botName;
    return saved;
  });
  registerDefaultSidekickMigrationIpc(ipcMain, requireWebuiUrl);
  registerVaultIpc(ipcMain, cryptoCore, {
    assertTrusted: (event) => { captureTrustedShellSender(event, isTrustedShell)(); }
  });
  ipcMain.handle('lastbrowser:sidekick:onboardingStatus', () => getOnboardingStatus(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:applyCloudSetup', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid setup request');
    const apiKey = typeof request.apiKey === 'string' ? request.apiKey.trim() : '';
    let vaultRef: string | undefined;
    if (apiKey && typeof request.provider === 'string' && request.provider.trim()) {
      try {
        const sealed = await cryptoCore.sealProviderApiKey(request.provider, apiKey, {
          baseUrl: typeof request.baseUrl === 'string' ? request.baseUrl.trim() || undefined : undefined
        });
        vaultRef = sealed.vaultRef;
      } catch (error) {
        throw new Error(
          `Could not seal the provider key in the vault: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    if (apiKey && !vaultRef) {
      throw new Error('Provider key must be sealed in the vault before setup can continue.');
    }
    // Existing callers retain their route; the first-run activation explicitly binds its selected Space.
    if (request.scopeSelection === undefined) {
      const result = await applyCloudSetup(requireWebuiUrl(), {
        provider: String(request.provider || ''),
        model: String(request.model || ''),
        ...(apiKey ? { apiKey } : {}),
        ...(vaultRef ? { vaultRef } : {}),
        ...(typeof request.baseUrl === 'string' ? { baseUrl: request.baseUrl } : {}),
        ...(request.confirmOverwrite === true ? { confirmOverwrite: true } : {})
      });
      recheck();
      return result;
    }
    const profile = await resolveSetupProfile(event, request.scopeSelection);
    recheck();
    if (typeof request.provider !== 'string' || !request.provider.trim() || typeof request.model !== 'string' || !request.model.trim())
      throw new Error('Select a provider and model before setup');
    const result = await requestWebui(requireWebuiUrl(), { method: 'POST', path: '/api/onboarding/setup', profile,
      body: { provider: request.provider, model: request.model,
        ...(apiKey ? { api_key: apiKey } : {}),
        ...(vaultRef ? { vault_ref: vaultRef } : {}),
        ...(typeof request.baseUrl === 'string' && request.baseUrl.trim() ? { base_url: request.baseUrl.trim() } : {}),
        ...(request.confirmOverwrite === true ? { confirm_overwrite: true } : {}) } });
    recheck();
    return result;
  });
  ipcMain.handle('lastbrowser:sidekick:setDefaultModel', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    if (request?.scopeSelection === undefined) return setDefaultModel(requireWebuiUrl(), String(request?.model || ''));
    const profile = await resolveSetupProfile(event, request.scopeSelection);
    recheck();
    if (typeof request.model !== 'string' || !request.model.trim()) throw new Error('Select a model');
    const result = await requestWebui(requireWebuiUrl(), { method: 'POST', path: '/api/default-model', profile, body: { model: request.model } });
    recheck();
    return result;
  });
  ipcMain.handle('lastbrowser:sidekick:getFallbackModel', () => getFallbackModel(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:setFallbackModel', (_event, request) => setFallbackModel(requireWebuiUrl(), {
    model: String(request?.model || ''),
    provider: request?.provider ? String(request.provider) : undefined,
    baseUrl: request?.baseUrl ? String(request.baseUrl) : undefined
  }));
  ipcMain.handle('lastbrowser:sidekick:completeCloudSetup', () => completeCloudSetup(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:startOAuth', (_event, request) => startOnboardingOAuth(requireWebuiUrl(), String(request?.provider || 'openai-codex')));
  ipcMain.handle('lastbrowser:sidekick:pollOAuth', (_event, flowId) => pollOnboardingOAuth(requireWebuiUrl(), String(flowId || '')));
  ipcMain.handle('lastbrowser:sidekick:cancelOAuth', (_event, request) => cancelOnboardingOAuth(
    requireWebuiUrl(),
    String(request?.flowId || ''),
    String(request?.provider || 'openai-codex')
  ));
  ipcMain.handle('lastbrowser:auth:openConnectWindow', (event, url: string) => {
    captureTrustedShellSender(event, isTrustedShell)();
    openAuthConnectWindow({ url: String(url || ''), parentWindow: mainWindow });
    return true;
  });
  ipcMain.handle('lastbrowser:sidekick:requestWebui', (event, request) => requestScopedWebui(event, request, {
    isShell: isTrustedShell,
    lookupBinding: async (browserProfileId, workspacePath, backendProfileName) =>
      await independentController?.lookupBinding(browserProfileId, workspacePath, backendProfileName) ?? null,
    request: boundRequest => requestWebui(requireWebuiUrl(), boundRequest)
  }));
  ipcMain.handle('lastbrowser:sidekick:listSessions', async (event, request) => listSessions(requireWebuiUrl(), await boundChatRequest(event, request, 'workspacePath')));
  ipcMain.handle('lastbrowser:sidekick:listSpaces', () => listSpaces(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:createSession', async (event, request) => createSidekickSession(requireWebuiUrl(), await boundChatRequest(event, request, 'workspace', true)));
  ipcMain.handle('lastbrowser:sidekick:getSession', async (event, request) => {
    const scoped = await boundChatRequest(event, typeof request === 'string' ? { sessionId: request } : request, 'workspacePath', true);
    const captured = nativeChatStreams.beginCapture(event, scoped);
    const result = await getDesktopSession(requireWebuiUrl(), scoped as { sessionId: string });
    await nativeChatStreams.captureSession(captured, result);
    return result;
  });
  ipcMain.handle('lastbrowser:sidekick:renameSession', async (event, request) => renameSession(requireWebuiUrl(), await boundChatRequest(event, request, 'workspacePath') as { sessionId: string; title: string }));
  ipcMain.handle('lastbrowser:sidekick:deleteSession', async (event, request) => {
    const scoped = await boundChatRequest(event, request, 'workspacePath') as { sessionId: string };
    try {
      return await deleteSession(requireWebuiUrl(), scoped);
    } catch (error) {
      // A refused or failed deletion is an answer the sidebar shows on its own row, not an IPC fault.
      return { ok: false, deleted: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle('lastbrowser:sidekick:duplicateSession', async (event, request) => duplicateSession(requireWebuiUrl(), await boundChatRequest(event, request, 'workspacePath') as { sessionId: string }));
  ipcMain.handle('lastbrowser:sidekick:getDraft', async (event, request) => {
    const scoped = await boundChatRequest(event, typeof request === 'string' ? { sessionId: request } : request, 'workspacePath');
    return getSessionDraft(requireWebuiUrl(), scoped as { sessionId: string });
  });
  ipcMain.handle('lastbrowser:sidekick:saveDraft', async (event, request) => saveSessionDraft(requireWebuiUrl(), await boundChatRequest(event, request, 'workspacePath') as { sessionId: string }));
  ipcMain.handle('lastbrowser:sidekick:startChat', async (event, request) => {
    const scoped = await boundChatRequest(event, request, 'workspace', true);
    if (scoped.spaceScope) await independentController?.prepareLocalModelsForTurn(event, scoped.spaceScope);
    const captured = nativeChatStreams.beginCapture(event, scoped);
    const result = await startSidekickChat(requireWebuiUrl(), scoped as { message: string });
    await nativeChatStreams.captureStart(captured, result);
    return result;
  });
  ipcMain.handle('lastbrowser:quickchat:start', (event, request) => {
    if (!quickChatController) throw new Error('Quickchat is unavailable');
    return quickChatController.start(event, request);
  });
  ipcMain.handle('lastbrowser:quickchat:stop', (event, request) => {
    if (!quickChatController) throw new Error('Quickchat stop failed [quickchat_ipc_unavailable]');
    return quickChatController.stop(event, request);
  });
  ipcMain.handle('lastbrowser:quickchat:cancel', (event, request) => {
    if (!quickChatController) throw new Error('Quickchat cancel failed [quickchat_ipc_unavailable]');
    return quickChatController.cancel(event, request);
  });
  ipcMain.handle('lastbrowser:sidekick:chatMode', async (event, request) => controlChatMode(requireWebuiUrl(), await boundPurposeChatRequest(event, request) as ChatModeRequest));
  ipcMain.handle('lastbrowser:sidekick:grill', async (event, request) => controlGrill(requireWebuiUrl(), await boundPurposeChatRequest(event, request) as GrillRequest));
  ipcMain.handle('lastbrowser:sidekick:goalMigration', async (event, request) => controlGoalMigration(requireWebuiUrl(), await boundPurposeChatRequest(event, request) as GoalMigrationRequest));
  ipcMain.handle('lastbrowser:sidekick:modelPolicy', async (event, request) => controlModelPolicy(requireWebuiUrl(), await boundPurposeChatRequest(event, request) as ModelPolicyRequest));
  ipcMain.handle('lastbrowser:sidekick:controlChat', async (event, request) => controlNativeChat(requireWebuiUrl(), await boundPurposeChatRequest(event, request) as NativeChatControlRequest));
  ipcMain.handle('lastbrowser:sidekick:goalCommand', async (event, request) => {
    const scoped = await boundPurposeChatRequest(event, request);
    const captured = nativeChatStreams.beginCapture(event, scoped);
    const result = await controlPersistentGoal(requireWebuiUrl(), scoped as PersistentGoalRequest);
    if (typeof result.session_id === 'string' && typeof result.stream_id === 'string') {
      await nativeChatStreams.captureStart(captured, { sessionId: result.session_id, streamId: result.stream_id,
        ...(Object.hasOwn(result, 'space_scope') ? { spaceScope: result.space_scope as BrowserScope | null } : {}) });
    }
    return result;
  });
  ipcMain.handle('lastbrowser:sidekick:childHistory', async (event, request) => readChildHistory(requireWebuiUrl(), await boundPurposeChatRequest(event, request) as ChildHistoryRequest));
  ipcMain.handle('lastbrowser:sidekick:getStreamStatus', (event, streamId) => nativeChatStreams.status(event, streamId));
  // Live chat stream: subscribe over SSE and push each event to the renderer.
  // Polling `/api/chat/stream/status` on a timer costs a round-trip per tick and
  // makes the transcript feel laggy; SSE delivers each delta as it happens.
  ipcMain.handle('lastbrowser:sidekick:subscribeChatStream', (event, request) => nativeChatStreams.subscribe(event, request));
  ipcMain.handle('lastbrowser:sidekick:unsubscribeChatStream', (event, request) => nativeChatStreams.unsubscribe(event, request));
  ipcMain.handle('lastbrowser:sidekick:cancelStream', (event, streamId) => nativeChatStreams.cancel(event, streamId));
  ipcMain.handle('lastbrowser:sidekick:listWorkspace', (_event, request) => listWorkspace(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:readWorkspaceFile', (_event, request) => readWorkspaceFile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:createWorkspaceFile', (_event, request) => createWorkspaceFile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:saveWorkspaceFile', (_event, request) => saveWorkspaceFile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:renameWorkspaceEntry', (_event, request) => renameWorkspaceEntry(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:createWorkspaceDirectory', (_event, request) => createWorkspaceDirectory(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:deleteWorkspaceEntry', (_event, request) => deleteWorkspaceEntry(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:addSpace', async (_event, request) => {
    const sidecar = services;
    if (!sidecar) throw new Error('Sidekick service is not available yet. Try again shortly.');
    await sidecar.start();
    return withSidekickWebuiReady(
      () => sidecar.getStatus(),
      (webuiUrl) => addSpace(webuiUrl, request)
    );
  });
  ipcMain.handle('lastbrowser:sidekick:removeSpace', async (event, request) => {
    if (!independentController) throw new Error('Independent Space mapping is unavailable');
    const bound = await independentController.bindSpaceRemoval(event, request);
    bound.recheck();
    const result = await removeSpace(requireWebuiUrl(), { ...bound.request,
      ...(bound.request.spaceScope ? { nativeBridgeNonce: services?.getLayout().bridgeToken } : {}) });
    bound.recheck();
    return result;
  });
  ipcMain.handle('lastbrowser:sidekick:renameSpace', (_event, request) => renameSpace(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:reorderSpaces', (_event, request) => reorderSpaces(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:listCrons', () => listCrons(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:createCron', (_event, request) => createCron(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:updateCron', (_event, request) => updateCron(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:deleteCron', (_event, request) => deleteCron(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:runCron', (_event, request) => runCron(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:pauseCron', (_event, request) => pauseCron(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:resumeCron', (_event, request) => resumeCron(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getKanbanBoard', (_event, request) => getKanbanBoard(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:createKanbanTask', (_event, request) => createKanbanTask(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:updateKanbanTask', (_event, request) => updateKanbanTask(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:runDispatchOnce', (_event, request) => runDispatchOnce(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:getActiveDispatches', () => getActiveDispatches(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:listSkills', () => listSkills(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getSkillContent', (_event, request) => getSkillContent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:saveSkill', (_event, request) => saveSkill(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:deleteSkill', (_event, request) => deleteSkill(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:listAgents', () => listAgents(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getActivatedAgents', () => getActivatedAgents(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getCurrentAgent', () => getCurrentAgent(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:setCurrentAgent', (_event, request) => setCurrentAgent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getAgentSplashStatus', () => getAgentSplashStatus(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:completeAgentSplash', (_event, request) => completeAgentSplash(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:answerAgentSplashQuestion', (_event, request) => answerAgentSplashQuestion(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:getAgentStats', () => getAgentStats(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getAgentActivities', (_event, request) => getAgentActivities(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:getAgentProfiles', () => getAgentProfiles(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getAgentWorkspaces', () => getAgentWorkspaces(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getAgent', (_event, request) => getAgent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getAgentMemory', (_event, request) => getAgentMemory(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getAgentSoul', (_event, request) => getAgentSoul(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:saveAgentProfile', (_event, request) => saveAgentProfile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:activateAgent', (_event, request) => activateAgent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:listAgentSessions', (_event, request) => listAgentSessions(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getAgentSession', (_event, request) => getAgentSession(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:startAgentChat', (_event, request) => startAgentChat(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:listAgentWorkspace', (_event, request) => listAgentWorkspace(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:startAgentWorkspaceProcess', (_event, request) => startAgentWorkspaceProcess(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:sendAgentWorkspaceCommand', (_event, request) => sendAgentWorkspaceCommand(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:stopAgentWorkspace', (_event, request) => stopAgentWorkspace(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:createAgent', (_event, request) => createAgent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:updateAgent', (_event, request) => updateAgent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:deleteAgent', (_event, request) => deleteAgent(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:startAgentWorkspaceStream', async (event, request) => {
    const sessionId = String(request?.sessionId || '');
    const profile = String(request?.profile || '');
    if (!sessionId) throw new Error('Agent workspace stream needs a session id.');
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(profile)) throw new Error('Agent workspace stream needs an active profile.');
    const streamId = `agent-workspace-${profile}-${sessionId}`;
    agentWorkspaceStreams.get(streamId)?.abort();
    const controller = new AbortController();
    agentWorkspaceStreams.set(streamId, controller);
    void runAgentWorkspaceStream(requireWebuiUrl(), sessionId, streamId, controller, profile, (payload) => {
      event.sender.send('lastbrowser:sidekick:agentWorkspaceEvent', payload);
    });
    return { streamId };
  });
  ipcMain.handle('lastbrowser:sidekick:stopAgentWorkspaceStream', (_event, request) => {
    const streamId = String(request?.streamId || '');
    agentWorkspaceStreams.get(streamId)?.abort();
    agentWorkspaceStreams.delete(streamId);
    return { ok: true, streamId };
  });
  ipcMain.handle('lastbrowser:sidekick:listProfiles', () => listProfiles(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:switchProfile', (_event, request) => switchProfile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:createProfile', (_event, request) => createProfile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:deleteProfile', (_event, request) => deleteProfile(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getMemory', (_event, request) => getMemory(requireWebuiUrl(), undefined, request || {}));
  ipcMain.handle('lastbrowser:sidekick:getMemoryPolicy', (_event, request) => getMemoryPolicy(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:scopedAgentOperation', (_event, request) => scopedAgentOperation(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:setMemoryPolicy', (_event, request) => setMemoryPolicy(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:writeMemory', (_event, request) => writeMemory(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getSupermemoryStatus', (_event, request) => getSupermemoryStatus(requireWebuiUrl(), undefined, request || {}));
  ipcMain.handle('lastbrowser:sidekick:listSupermemoryDocuments', (_event, request) => listSupermemoryDocuments(requireWebuiUrl(), undefined, request || {}));
  ipcMain.handle('lastbrowser:sidekick:getSupermemoryDocument', (_event, request) => getSupermemoryDocument(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:searchSupermemory', (_event, request) => searchSupermemory(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:addSupermemoryDocument', (_event, request) => addSupermemoryDocument(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:forgetSupermemoryDocument', (_event, request) => forgetSupermemoryDocument(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:reindexSupermemory', () => reindexSupermemory(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:dumpSupermemory', () => dumpSupermemory(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:hybridMemorySearch', (_event, request) => hybridMemorySearch(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:mcp:listServers', () => listMcpServers(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:mcp:saveServers', (_event, request) => saveMcpServers(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:mcp:listTools', () => listMcpTools(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:mcp:callTool', (_event, request) => callMcpTool(requireWebuiUrl(), request || { server: '', tool: '' }));
  ipcMain.handle('lastbrowser:sidekick:getInsights', (_event, request) => getInsights(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:getWikiStatus', () => getWikiStatus(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getLogs', (_event, request) => getLogs(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:listAppstore', (_event, request) => listAppstore(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:getAppstoreUpdates', () => getAppstoreUpdates(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getAppstoreSdk', () => getAppstoreSdk(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:installAppstoreApp', (_event, request) => installAppstoreApp(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:uninstallAppstoreApp', (_event, request) => uninstallAppstoreApp(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:updateAllAppstore', () => updateAllAppstore(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:submitAppstoreApp', (_event, request) => submitAppstoreApp(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getSettings', (_event, request) => getSettings(requireWebuiUrl(), undefined, request || {}));
  ipcMain.handle('lastbrowser:sidekick:getAccessAuthStartupPolicy', async (event, rawRequestId: unknown) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    const sender = recheck();
    const requestId = typeof rawRequestId === 'number' && Number.isSafeInteger(rawRequestId) && rawRequestId >= 0
      ? rawRequestId
      : -1;
    if (requestId < 0) return { policy: 'unknown' as const, requestId, scopeId: accessAuthPreflightScopeId };
    latestAccessAuthPreflightRequestBySender.set(sender, requestId);

    const layout = services?.getLayout();
    if (!layout) return { policy: 'unknown' as const, requestId, scopeId: accessAuthPreflightScopeId };
    const stateDirectory = getSidecarStateDirectory(layout);
    const policy = await readAccessAuthStartupPolicy({
      runtimeStateDirectory: stateDirectory,
      sidecarStateDirectory: stateDirectory,
      passwordEnvironmentConfigured: [
        process.env.SIDEKICK_WEBUI_PASSWORD,
        process.env.HERMES_WEBUI_PASSWORD
      ].some((value) => typeof value === 'string' && value.trim().length > 0)
    });
    recheck();

    const resultContext: AccessAuthPreflightContext = { requestId, scopeId: accessAuthPreflightScopeId };
    const currentContext: AccessAuthPreflightContext = {
      requestId: latestAccessAuthPreflightRequestBySender.get(sender) ?? -1,
      scopeId: accessAuthPreflightScopeId
    };
    return {
      policy: isAccessAuthPreflightCurrent(resultContext, currentContext) ? policy : 'unknown',
      requestId,
      scopeId: accessAuthPreflightScopeId
    };
  });
  ipcMain.handle('lastbrowser:sidekick:getAccessAuthStatus', () => getStartupAccessAuthStatus());
  ipcMain.handle('lastbrowser:sidekick:loginAccessPassword', (_event, request) => loginAccessPassword(requireWebuiUrl(), String(request?.password || '')));
  ipcMain.handle('lastbrowser:sidekick:lockAccessWindows', () => {
    broadcastAccessAuthLocked();
    return { ok: true };
  });
  ipcMain.handle('lastbrowser:sidekick:saveSettings', async (event, request) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    if (request?.scopeSelection === undefined) return saveSettings(requireWebuiUrl(), request);
    const profile = await resolveSetupProfile(event, request.scopeSelection);
    recheck();
    if (!request.settings || typeof request.settings !== 'object' || Array.isArray(request.settings)) throw new Error('Invalid settings');
    const result = await requestWebui(requireWebuiUrl(), { method: 'POST', path: '/api/settings', profile, body: request.settings });
    recheck();
    return result;
  });
  ipcMain.handle('lastbrowser:sidekick:listGmailAccounts', () => listGmailAccounts(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:listGmailMessages', (_event, request) => listGmailMessages(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:readGmailMessage', (_event, request) => readGmailMessage(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:searchGmailMessages', (_event, request) => searchGmailMessages(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:listGmailFolders', () => listGmailFolders(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:summarizeGmailThread', (_event, request) => summarizeGmailThread(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:draftGmailReply', (_event, request) => draftGmailReply(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getRelatedGmailMessages', (_event, request) => getRelatedGmailMessages(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:sendGmailMessage', (_event, request) => sendGmailMessage(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:deleteGmailMessage', (_event, request) => deleteGmailMessage(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:moveGmailMessage', (_event, request) => moveGmailMessage(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:createGmailTask', (_event, request) => createGmailTask(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getDiscordGuild', () => getDiscordGuild(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:listDiscordChannels', () => listDiscordChannels(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:listDiscordRoles', () => listDiscordRoles(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getDiscordStats', () => getDiscordStats(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getDiscordMember', (_event, request) => getDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:getDiscordBotInfo', () => getDiscordBotInfo(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:getDiscordWarns', () => getDiscordWarns(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:listDiscordChannelsTree', () => listDiscordChannelsTree(requireWebuiUrl()));
  ipcMain.handle('lastbrowser:sidekick:listDiscordMembers', (_event, request) => listDiscordMembers(requireWebuiUrl(), request || {}));
  ipcMain.handle('lastbrowser:sidekick:listDiscordMessages', (_event, request) => listDiscordMessages(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:sendDiscordMessage', (_event, request) => sendDiscordMessage(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:warnDiscordMember', (_event, request) => warnDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:timeoutDiscordMember', (_event, request) => timeoutDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:kickDiscordMember', (_event, request) => kickDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:banDiscordMember', (_event, request) => banDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:purgeDiscordChannel', (_event, request) => purgeDiscordChannel(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:untimeoutDiscordMember', (_event, request) => untimeoutDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:unbanDiscordMember', (_event, request) => unbanDiscordMember(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:configureDiscord', (_event, request) => configureDiscord(requireWebuiUrl(), request));
  ipcMain.handle('lastbrowser:sidekick:sendMessage', async (event, request) => {
    const scoped = await boundChatRequest(event, request, 'workspace', true);
    if (scoped.spaceScope) await independentController?.prepareLocalModelsForTurn(event, scoped.spaceScope);
    return sendSidekickMessage(requireWebuiUrl(), scoped as { message: string });
  });
  ipcMain.handle('lastbrowser:terminal:start', (_event, request) => {
    captureTrustedShellSender(_event, isTrustedShell);
    const webContents = _event.sender;
    const reqObj = typeof request === 'string' ? { cwd: request } : (request || {});
    const cwd = String(reqObj.cwd || '');
    const mode = reqObj.mode === 'tui' || reqObj.mode === 'codex' ? reqObj.mode : 'shell';
    const layout = services?.getLayout();
    const result = startTerminal(
      cwd,
      (id, data) => {
        try { webContents.send('lastbrowser:terminal:data', { id, data }); } catch (_) {}
      },
      {
        mode,
        pythonExe: layout?.pythonExe,
        sidekickDir: layout?.sidekickDir,
        cols: reqObj.cols,
        rows: reqObj.rows,
        onExit: (id, exitCode) => {
          try { webContents.send('lastbrowser:terminal:data', { id, exitCode }); } catch {}
        }
      }
    );
    return result;
  });
  ipcMain.handle('lastbrowser:terminal:write', (_event, request) => writeTerminal(String(request?.id || ''), String(request?.data || '')));
  ipcMain.handle('lastbrowser:terminal:resize', (_event, request) =>
    resizeTerminal(String(request?.id || ''), Number(request?.cols || 120), Number(request?.rows || 30))
  );
  ipcMain.handle('lastbrowser:terminal:close', (_event, id) => closeTerminal(String(id || '')));
  ipcMain.handle('lastbrowser:terminal:list', () => getTerminalIds());

  // Multi-Platform Messaging Gateway Daemon handlers
  ipcMain.handle('lastbrowser:gateway:status', () => {
    return services?.getGatewayStatus() ?? { running: false, pid: null, lastError: null, startedAt: null };
  });
  ipcMain.handle('lastbrowser:gateway:start', async () => {
    const status = await services?.startGateway();
    appTray?.updateMenu();
    return status;
  });
  ipcMain.handle('lastbrowser:gateway:stop', async () => {
    const status = await services?.stopGateway();
    appTray?.updateMenu();
    return status;
  });
  ipcMain.handle('lastbrowser:gateway:restart', async () => {
    const status = await services?.restartGateway();
    appTray?.updateMenu();
    return status;
  });
  ipcMain.handle('lastbrowser:gateway:platforms', () => {
    return [
      { id: 'telegram', name: 'Telegram', protocol: 'MTProto / Bot API', icon: 'send', status: 'available' },
      { id: 'whatsapp', name: 'WhatsApp', protocol: 'Web Multi-Device & Cloud API', icon: 'message-circle', status: 'available' },
      { id: 'signal', name: 'Signal', protocol: 'Signal-CLI Daemon', icon: 'shield', status: 'available' },
      { id: 'discord', name: 'Discord', protocol: 'Gateway WebSocket v10', icon: 'message-square', status: 'available' },
      { id: 'slack', name: 'Slack', protocol: 'Socket Mode & Events API', icon: 'hash', status: 'available' },
      { id: 'matrix', name: 'Matrix', protocol: 'Matrix Client-Server API', icon: 'globe', status: 'available' },
      { id: 'bluebubbles', name: 'iMessage / Apple', protocol: 'BlueBubbles REST / Socket', icon: 'smartphone', status: 'available' },
      { id: 'homeassistant', name: 'Home Assistant', protocol: 'WebSocket & REST API', icon: 'home', status: 'available' },
      { id: 'email', name: 'Email / IMAP', protocol: 'IMAP / SMTP Relay', icon: 'mail', status: 'available' }
    ];
  });
  ipcMain.handle('lastbrowser:doctor:run', (_event, options?: { fix?: boolean }) => {
    return services?.runDoctor(options);
  });
  // Cross-Tab Context Synthesis & Intelligence (Phase 10.1 & 10.6)
  ipcMain.handle('lastbrowser:tabs:synthesizeContext', async (event, options?: TabSynthesisOptions) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell), owner = recheck().id;
    const result = await synthesizeTabs(options, { allowNetworkFetch: false,
      isAllowed: contents => isGuestOwnedByRenderer(contents, owner) && !independentController?.ownsWebContents(contents.id) });
    recheck(); return result;
  });
  ipcMain.handle('lastbrowser:tabs:extractActive', async (event, maxChars?: number) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell), owner = recheck().id;
    const result = await extractActiveWebview(maxChars, { allowNetworkFetch: false,
      isAllowed: contents => isGuestOwnedByRenderer(contents, owner) && !independentController?.ownsWebContents(contents.id) });
    recheck(); return result;
  });
  registerWindowControlIpc(
    ipcMain,
    () => mainWindow,
    (sender) => BrowserWindow.fromWebContents(sender as Electron.WebContents) ?? null
  );
  ipcMain.handle('lastbrowser:window:getStartupState', (event) => {
    const contentsId = event.sender.id;
    const transfer = detachedTabTransfers.get(contentsId);
    return {
      isDetachedWindow: detachedWindowWebContents.has(contentsId),
      transfer: transfer ? { transferId: transfer.transferId, ...transfer.payload } : null,
      launchIcon: getStartupLaunchIcon()
    };
  });
  ipcMain.handle('lastbrowser:window:ackDetachedTab', async (event, transferId: string, tabId: string, guestWebContentsId?: number) => {
    const transfer = detachedTabTransfers.get(event.sender.id);
    if (!transfer || transfer.transferId !== transferId || transfer.payload.tab?.id !== tabId) return false;
    const destinationGuest = typeof guestWebContentsId === 'number' && Number.isInteger(guestWebContentsId)
      ? webContents.fromId(guestWebContentsId)
      : undefined;
    if (!destinationGuest || !isGuestOwnedByRenderer(destinationGuest, event.sender.id)) return false;
    const acknowledgePromise = transfer.acknowledgePromise ?? (async () => {
      let restored = false;
      try {
        if (transfer.payload.navigationHistory) {
          restored = await (transfer.historyRestorePromise
            ?? restoreDetachedNavigationHistory(destinationGuest, transfer.payload.navigationHistory));
        }
      } catch (error) {
        console.warn('[lastbrowser] Could not restore detached tab navigation history:', error);
      }
      const pageReady = await ensureDetachedPageReady(restored, async () => {
        if (!transfer.payload.tab?.url) throw new Error('Detached tab has no fallback URL.');
        await destinationGuest.loadURL(transfer.payload.tab.url);
      });
      if (!pageReady) {
        console.warn('[lastbrowser] Could not load detached tab after history restoration failed.');
        return false;
      }
      // The window may have closed while Chromium was restoring the page.
      if (detachedTabTransfers.get(event.sender.id) !== transfer) return false;
      clearTimeout(transfer.timeout);
      detachedTabTransfers.delete(event.sender.id);
      transfer.resolve(true);
      return true;
    })();
    transfer.acknowledgePromise = acknowledgePromise;
    const restored = await acknowledgePromise;
    if (!restored && detachedTabTransfers.get(event.sender.id) === transfer) {
      transfer.acknowledgePromise = undefined;
    }
    return restored;
  });
  ipcMain.handle('lastbrowser:window:detachTab', async (event, rawPayload: unknown) => {
    const payload = parseDetachTabPayload(rawPayload);
    if (!payload) {
      return { success: false, error: 'A tab with an id and URL, a source webview, and valid screen coordinates are required.' };
    }
    const sourceGuest = webContents.fromId(payload.guestWebContentsId);
    if (!sourceGuest || !isGuestOwnedByRenderer(sourceGuest, event.sender.id)) {
      return { success: false, error: 'The source webview does not belong to this browser window.' };
    }
    // Never inspect a guest webContents until ownership has been established.
    const navigationHistory = serializeNavigationHistory(sourceGuest.navigationHistory);
    const requestKey = detachRequestKey(event.sender.id, payload.tab.id);
    return pendingTabDetaches.run(requestKey, async () => {
      let newWin: BrowserWindow | null = null;
      try {
        const targetDisplay = screen.getDisplayNearestPoint({ x: payload.screenX, y: payload.screenY });
        const workArea = targetDisplay.workArea;
        const width = Math.min(1440, Math.max(900, Math.round(workArea.width * 0.85)));
        const height = Math.min(920, Math.max(600, Math.round(workArea.height * 0.85)));
        const x = Math.max(workArea.x, Math.min(workArea.x + workArea.width - width, payload.screenX - 100));
        const y = Math.max(workArea.y, Math.min(workArea.y + workArea.height - height, payload.screenY - 30));

        const detachedWindow = new BrowserWindow({
          ...createMainWindowOptions(mainDir),
          x,
          y,
          width,
          height
        });
        newWin = detachedWindow;
        registerBrowserNavigationCommands(detachedWindow);

        secondaryWindows.add(detachedWindow);
        detachedWindowWebContents.add(detachedWindow.webContents.id);
        let resolveTransfer!: (acknowledged: boolean) => void;
        const acknowledged = new Promise<boolean>((resolve) => { resolveTransfer = resolve; });
        const contentsId = detachedWindow.webContents.id;
        const transferId = randomUUID();
        const timeout = setTimeout(() => {
          detachedTabTransfers.delete(contentsId);
          resolveTransfer(false);
        }, 20_000);
        detachedTabTransfers.set(contentsId, {
          transferId,
          payload: { tab: payload.tab, spacePath: payload.spacePath, navigationHistory },
          resolve: resolveTransfer,
          timeout
        });
        detachedWindow.webContents.on('will-attach-webview', (_event, _webPreferences, params) => {
          const transfer = detachedTabTransfers.get(contentsId);
          if (transfer) prepareDetachedWebviewSource(params, transfer.payload.tab.url, Boolean(transfer.payload.navigationHistory));
        });
        detachedWindow.webContents.on('did-attach-webview', (_event, guest) => {
          const transfer = detachedTabTransfers.get(contentsId);
          if (!transfer?.payload.navigationHistory || transfer.historyRestorePromise
            || !isGuestOwnedByRenderer(guest, contentsId)) return;
          transfer.historyRestorePromise = restoreDetachedNavigationHistory(guest, transfer.payload.navigationHistory).catch((error) => {
            console.warn('[lastbrowser] Could not restore detached tab navigation history:', error);
            return false;
          });
        });
        detachedWindow.on('closed', () => {
          secondaryWindows.delete(detachedWindow);
          detachedWindowWebContents.delete(contentsId);
          const pending = detachedTabTransfers.get(contentsId);
          if (pending) {
            clearTimeout(pending.timeout);
            detachedTabTransfers.delete(contentsId);
            pending.resolve(false);
          }
          quitIfLastShellClosed();
        });

        setupMinimizeToTray(detachedWindow, () => {
          if (protectedProfileStartup || isQuitting || process.platform === 'darwin' || !appTray?.tray || appTray.tray.isDestroyed()) return false;
          return true;
        });

        const rendererUrl = process.env.LASTBROWSER_RENDERER_URL;
        await detachedWindow.loadURL(rendererUrl || appRendererUrl());
        if (!await acknowledged) {
          // Detached windows minimize to tray on close. A failed transfer must
          // never leave a hidden orphan window that looks like a successful drop.
          if (!detachedWindow.isDestroyed()) detachedWindow.destroy();
          return { success: false, error: 'The new window did not confirm the tab transfer.' };
        }
        return { success: true, windowId: detachedWindow.id };
      } catch (err) {
        if (newWin && !newWin.isDestroyed()) {
          const contentsId = newWin.webContents.id;
          const pending = detachedTabTransfers.get(contentsId);
          if (pending) {
            clearTimeout(pending.timeout);
            detachedTabTransfers.delete(contentsId);
            pending.resolve(false);
          }
          detachedWindowWebContents.delete(contentsId);
          newWin.destroy();
        }
        console.error('[lastbrowser] Failed to detach tab to window:', err);
        return { success: false, error: String(err) };
      }
    });
  });

  ipcMain.handle('lastbrowser:window:getDisplays', () => {
    try {
      return screen.getAllDisplays().map((d) => ({
        id: d.id,
        bounds: d.bounds,
        workArea: d.workArea,
        scaleFactor: d.scaleFactor
      }));
    } catch {
      return [];
    }
  });
  registerUpdateIpc(() => mainWindow);
  ipcMain.handle('lastbrowser:adblock:status', () => adblock.getStatus());
  ipcMain.handle('lastbrowser:adblock:setEnabled', (event, enabled: unknown) => {
    captureTrustedShellSender(event, isTrustedShell);
    if (typeof enabled !== 'boolean') throw new Error('Invalid ad blocker preference');
    writeFileSync(adblockPreferencePath, enabled ? 'enabled' : 'disabled', { mode: 0o600 });
    adblock.setEnabled(enabled);
    return adblock.getStatus();
  });
  // Download tracking: the renderer polls the list and gets pushed updates.
  ipcMain.handle('lastbrowser:downloads:list', () => downloads.list());
  ipcMain.handle('lastbrowser:downloads:cancel', (_event, id: unknown) => {
    const target = String(id || '');
    return target ? downloads.cancel(target) : false;
  });
  ipcMain.handle('lastbrowser:downloads:clear', (_event, id: unknown) => {
    const target = String(id || '');
    if (target) downloads.clear(target);
    else downloads.clearFinished();
    return downloads.list();
  });
    downloads.subscribeStarted((entry, source) => {
      const contents = source as Electron.WebContents | undefined;
      const owner = contents?.hostWebContents ?? contents;
      if (owner && !owner.isDestroyed()) owner.send('lastbrowser:downloads:started', entry);
    });
    downloads.subscribe((entries) => {
        broadcastDownloadSnapshot(BrowserWindow.getAllWindows(), entries);
    });
  // Per-site permission trust: the renderer lists trusted origins and can add
  // or revoke one. Without this the deny-by-default policy would be unusable —
  // a video-call site could never be allowed to use the camera.
  ipcMain.handle('lastbrowser:permissions:trustedOrigins', () => permissions.trustedOrigins());
  ipcMain.handle('lastbrowser:permissions:trust', (_event, origin: unknown) => {
    permissions.trustOrigin(String(origin || ''));
    return permissions.trustedOrigins();
  });
  ipcMain.handle('lastbrowser:permissions:revoke', (_event, origin: unknown) => {
    permissions.revokeOrigin(String(origin || ''));
    permissions.revokeNotificationOrigin(String(origin || ''));
    return permissions.trustedOrigins();
  });
  ipcMain.handle('lastbrowser:permissions:notificationOrigins', () => permissions.notificationOrigins());
  ipcMain.handle('lastbrowser:permissions:revokeNotifications', (_event, origin: unknown) => {
    permissions.revokeNotificationOrigin(String(origin || ''));
    return permissions.notificationOrigins();
  });
  ipcMain.handle('lastbrowser:permissions:decide', (_event, request: unknown) => {
    const payload = (request || {}) as { permission?: string; origin?: string };
    return permissions.decide(String(payload.permission || ''), String(payload.origin || ''));
  });
  ipcMain.handle('lastbrowser:sidekick-update:status', () => sidekickUpdater.getStatus());
  ipcMain.handle('lastbrowser:sidekick-update:check', () => sidekickUpdater.check());
  ipcMain.handle('lastbrowser:sidekick-update:apply', () => sidekickUpdater.apply());
  ipcMain.handle('lastbrowser:extensions:list', () => extensionManager.list());
  ipcMain.handle('lastbrowser:extensions:presets', () => extensionManager.getPresets());
  ipcMain.handle('lastbrowser:extensions:installUnpacked', async (_event, dirPath: unknown) => {
    return extensionManager.installFromDirectory(String(dirPath || ''));
  });
  ipcMain.handle('lastbrowser:extensions:installCws', async (_event, idOrUrl: unknown) => {
    return extensionManager.installFromCws(String(idOrUrl || ''));
  });
  ipcMain.handle('lastbrowser:extensions:toggle', async (_event, request: unknown) => {
    const payload = (request || {}) as { id?: string; enabled?: boolean };
    return extensionManager.toggle(String(payload.id || ''), Boolean(payload.enabled));
  });
  ipcMain.handle('lastbrowser:extensions:toggleIncognito', async (_event, request: unknown) => {
    const payload = (request || {}) as { id?: string; allow?: boolean };
    return extensionManager.toggleIncognito(String(payload.id || ''), Boolean(payload.allow));
  });
  ipcMain.handle('lastbrowser:extensions:remove', async (_event, id: unknown) => {
    return extensionManager.remove(String(id || ''));
  });
  ipcMain.handle('lastbrowser:extensions:chooseDir', async () => {
    return extensionManager.chooseDirectory(mainWindow || undefined);
  });
  ipcMain.handle('lastbrowser:cdp:getPreference', async () => ({
    enabled: !protectedProfileStartup && loadCdpPreference(app.getPath('userData')).enabled,
    active: isCdpEnabled()
  }));
  ipcMain.handle('lastbrowser:cdp:savePreference', async (_event, value: unknown) => {
    if (protectedProfileStartup) return { ok: false, error: 'Remote debugging is unavailable for the protected profile.' };
    if (!value || typeof value !== 'object' || typeof (value as { enabled?: unknown }).enabled !== 'boolean') {
      return { ok: false, error: 'A boolean enabled value is required.' };
    }
    const saved = saveCdpPreference(app.getPath('userData'), { enabled: (value as { enabled: boolean }).enabled });
    return { ok: true, enabled: saved.enabled, active: isCdpEnabled(), restartRequired: saved.enabled !== isCdpEnabled() };
  });
  ipcMain.handle('lastbrowser:cdp:restart', createCdpRestartHandler({
    installDownloadedUpdate: installDownloadedUpdateForAppRestart,
    relaunch: () => app.relaunch(),
    quit: () => app.quit(),
  }));
  ipcMain.handle('lastbrowser:cdp:status', async () => {
    if (!isCdpEnabled()) {
      return { available: false, enabled: false, port: null, url: null, wsUrl: null, browser: null };
    }
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      const data = (await res.json()) as { webSocketDebuggerUrl?: string; Browser?: string };
      return {
        available: true,
        enabled: true,
        port: cdpPort,
        url: `http://127.0.0.1:${cdpPort}`,
        wsUrl: data.webSocketDebuggerUrl ?? null,
        browser: data.Browser ?? null
      };
    } catch {
      return {
        available: false,
        enabled: true,
        port: cdpPort,
        url: `http://127.0.0.1:${cdpPort}`,
        wsUrl: null,
        browser: null
      };
    }
  });
  ipcMain.handle('lastbrowser:cdp:execute', async (event, request: unknown) => {
    const recheck = captureTrustedShellSender(event, isTrustedShell);
    if (!isCdpEnabled()) return { ok: false, error: 'CDP debugging is disabled.' };
    const payload = (request || {}) as { targetUrl?: string; method?: string; params?: Record<string, unknown> };
    try {
      const listRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const targets = (await listRes.json()) as Array<{ id: string; url: string; webSocketDebuggerUrl?: string; type: string }>;
      recheck();
      const independentTargets = new Set(independentController?.browserTargets() ?? []);
      const ordinaryTargets = targets.filter(target => !independentTargets.has(target.id));
      const guestTarget = payload.targetUrl
        ? ordinaryTargets.find((t) => t.url.includes(payload.targetUrl!))
        : ordinaryTargets.find((t) => t.type === 'webview' || (t.type === 'page' && !t.url.includes('index.html')));

      return {
        ok: true,
        targetsCount: ordinaryTargets.length,
        matchedTarget: guestTarget ? { id: guestTarget.id, url: guestTarget.url } : null
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

async function runAgentWorkspaceStream(
  webuiUrl: string,
  sessionId: string,
  streamId: string,
  controller: AbortController,
  profile: string,
  emit: (payload: Record<string, unknown>) => void
): Promise<void> {
  try {
    const endpoint = new URL(`/api/agents/workspace/stream/${encodeURIComponent(sessionId)}`, webuiUrl).toString();
    await ensureWebuiAuth(webuiUrl, '', fetch, services?.getLayout().bridgeToken);
    const sessionToken = getWebuiSessionToken();
    const scopedHeaders = nativeChatReadHeaders({ profile });
    const cookie = [getAccessAuthCookie(), scopedHeaders.cookie].filter(Boolean).join('; ');
    const response = await fetch(endpoint, { signal: controller.signal, headers: {
      ...scopedHeaders, ...(cookie ? { cookie } : {}),
      ...(sessionToken ? { 'X-Sidekick-Session-Token': sessionToken } : {})
    } });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() || '';
      for (const part of parts) {
        const data = part
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n');
        if (!data) continue;
        emit({
          streamId,
          sessionId,
          event: JSON.parse(data)
        });
      }
    }
    emit({ streamId, sessionId, event: { type: 'closed' } });
  } catch (error) {
    if (!controller.signal.aborted) {
      emit({
        streamId,
        sessionId,
        event: { type: 'error', message: error instanceof Error ? error.message : String(error) }
      });
    }
  } finally {
    agentWorkspaceStreams.delete(streamId);
  }
}

function requireWebuiUrl(): string {
  const status = services?.getStatus();
  if (!status?.webuiUrl) throw new Error('Sidekick service is not ready yet.');
  return status.webuiUrl;
}

/**
 * Access-auth status for the startup gate. When the request fails, probe
 * /health so the error names the real cause: a backend that does not answer
 * health is reported as "not responding on port N" and restarted in the
 * background (cooldown-guarded); a backend that answers health keeps its
 * request error.
 */
async function getStartupAccessAuthStatus(): Promise<{ auth_enabled: boolean; logged_in: boolean }> {
  const webuiUrl = requireWebuiUrl();
  try {
    return await getAccessAuthStatus(webuiUrl);
  } catch (requestError) {
    const health = await checkWebuiHealth(webuiUrl, fetch, 2_000);
    if (!health.ok) {
      void services?.restartIfUnresponsive().catch(() => false);
    }
    throw describeSidekickAuthStatusFailure({ webuiUrl, health, requestError });
  }
}

/**
 * Authenticate against the sidecar when it requires a password.
 *
 * The shell owns the sidecar process, so it can pass the password in the
 * environment and log in once. Without this, every native panel call fails
 * with HTTP 401 as soon as the user enables WebUI auth.
 */
async function ensureSidecarAuth(): Promise<void> {
  try {
    const status = services?.getStatus();
    if (!status?.webuiUrl) return;
    const bridgeToken = services?.getLayout().bridgeToken ?? null;
    setWebuiBridgeToken(bridgeToken);
    const password = process.env.SIDEKICK_WEBUI_PASSWORD || process.env.HERMES_WEBUI_PASSWORD || '';
    await ensureWebuiAuth(status.webuiUrl, password, fetch, bridgeToken);
  } catch {
    // Auth is optional — a failure must not block the shell.
  }
}

export const cdpPort = resolveCdpPort();
if (isCdpEnabled() && !process.argv.some((a) => a.startsWith('--remote-debugging-port'))) {
  app.commandLine.appendSwitch('remote-debugging-port', String(cdpPort));
}
// Enable Widevine DRM feature flag in Chromium
app.commandLine.appendSwitch('enable-features', 'WidevineCdm');
appendWindowsFirstPaintSwitches(app.commandLine);

// Enforce single instance lock: prevent port collisions and handle incoming external URLs
const gotSingleInstanceLock = typeof app?.requestSingleInstanceLock === 'function' ? app.requestSingleInstanceLock() : true;
if (gotSingleInstanceLock && typeof app?.on === 'function') {
  app.on('open-url', (event, url) => {
    openUrlLifecycle.handleOpenUrl(event, url);
  });
  app.on('second-instance', (_event, commandLine) => {
    openUrlLifecycle.handleSecondInstance(commandLine);
  });
  if (protectedProfileStartup && app.commandLine.hasSwitch(protectedSpaceLinksSwitch)) {
    app.once('will-quit', readProtectedSpaceLinks(dispatchOpenUrl));
  }
}

// Auto-detect and register system Widevine CDM before app is ready (Ansatz 3)
configureDrmWidevine(app);

// A secondary process must not continue into service/window initialization even
// if Electron resolves whenReady after the initial quit request.
startPrimaryInstanceStartup(gotSingleInstanceLock, registerAppScheme, () => app.whenReady(), async () => {
  if (protectedProfileStartup) {
    powerMonitor.on('lock-screen', () => app.quit());
    powerMonitor.on('suspend', () => app.quit());
  }
  // DRM readiness affects protected playback, not ordinary browser startup.
  void initializeCastlabsWidevine(undefined, {
    componentUpdatesDisabled: app.commandLine.hasSwitch('disable-component-update'),
    isActive: () => !isQuitting,
    onStatus: (status) => { widevineReadiness = status; }
  });

  // Register HTTP/HTTPS only through the user's explicit Settings action.
  // Starting the browser (including portable previews) must not change OS defaults.

  // Serve the renderer over app:// so localStorage/IndexedDB persist to disk.
  // Under file:// Chromium uses an opaque origin and every setting is lost on
  // restart (verified: tabs, bookmarks and history all vanished).
  installAppProtocolHandler(path.join(mainDir, '..', 'renderer'));
  installBrowserChrome(Menu);
  registerBrowserContextMenu({
    app,
    Menu,
    clipboard,
    shell,
    getWindow: () => mainWindow,
    getPasswordItems: passwordContextMenu({ vault: passwordVault, authorize: authorizePasswordAccess,
      profileForSession: target => independentController?.browserProfileForSession(target) ?? Promise.resolve(null),
      isHumanGuest: isHumanPasswordGuest, locale: () => currentLocale }),
    getAssistantName: () => currentAssistantName,
    getLocale: () => currentLocale,
    getSearchEngine: () => {
      const engine = searchEngineById(currentSearchEngineId);
      return { label: engine.label, search: (query: string) => engine.template.replace('%s', encodeURIComponent(query)) };
    }
  });
  registerBrowserShortcuts({
    app,
    getWindow: (contents) => {
      const source = contents as Electron.WebContents;
      const owner = source.hostWebContents ?? source;
      return isTrustedShell(owner) ? BrowserWindow.fromWebContents(owner) : null;
    }
  });
  services = new SidecarServices(resolveServiceLayout(appResourcesDir(), undefined, process.env, process.platform, app.isPackaged));
  independentController = new IndependentController({
    onShellPartitions: partitions => setMainOwnedShellPartitions(partitions),
    userDataDir: app.getPath('userData'),
    isShell: isTrustedShell,
    apiRequest: (operation, scope, payload, profile) => independentApiRequest(requireWebuiUrl(), operation,
      scope, payload, profile, services!.getLayout().bridgeToken),
    attachSession: attachSessionHandlers
  });
  quickChatController = new QuickChatController({
    isShell: isTrustedShell,
    resolveBinding: (browserProfileId, workspacePath, backendProfileName) =>
      independentController!.lookupBinding(browserProfileId, workspacePath, backendProfileName),
    start: async (request) => {
      const response = await startQuickChat(requireWebuiUrl(), { quickChatId: request.quickChatId, scope: request.scope,
        profile: request.profile, workspacePath: request.workspacePath, nativeBridgeNonce: services!.getLayout().bridgeToken,
        prompt: request.prompt, ...(request.context ? { context: { ...request.context } } : {}),
        ...(request.companion ? { companion: request.companion } : {}),
        ...(request.reasoningEffort ? { reasoningEffort: request.reasoningEffort } : {}),
        ...(request.model ? { model: request.model } : {}), ...(request.modelProvider ? { modelProvider: request.modelProvider } : {}) });
      const scopeValue = (response.space_scope ?? response.scope) as BrowserScope;
      if (response.ok !== true || response.quick_chat_id !== request.quickChatId || typeof response.session_id !== 'string'
        || typeof response.stream_id !== 'string' || !scopeValue) throw new Error('Quickchat backend did not accept the scoped stream');
      return { quickChatId: request.quickChatId, streamId: response.stream_id as string,
        sessionId: response.session_id as string, scope: scopeValue };
    },
    stop: (request) => stopQuickChat(requireWebuiUrl(), { quickChatId: request.quickChatId, streamId: request.streamId,
      scope: request.scope, profile: request.profile, workspacePath: request.workspacePath,
      nativeBridgeNonce: services!.getLayout().bridgeToken }),
    cancel: (request) => cancelQuickChat(requireWebuiUrl(), { quickChatId: request.quickChatId, streamId: request.streamId,
      scope: request.scope, profile: request.profile, workspacePath: request.workspacePath,
      nativeBridgeNonce: services!.getLayout().bridgeToken }),
    subscribe: (streamId, binding, onEvent) => subscribeChatStream(requireWebuiUrl(), streamId, getWebuiSessionToken(), onEvent,
      undefined, getAccessAuthCookie(), nativeChatReadHeaders({ profile: binding.profile, workspacePath: binding.workspacePath ?? undefined,
        nativeBridgeNonce: services!.getLayout().bridgeToken }))
  });
  services.onRuntimeReady(() => {
    void (async () => {
      await ensureSidecarAuth();
      await independentController?.rebind();
    })().catch((error) => console.warn('[independent] Bridge rebind failed:', error));
  });
  void services.start().then(async () => { await ensureSidecarAuth();
    try { await independentController?.start(); } catch (error) { console.warn('[independent] Browser bridge unavailable:', error); }
  });
  registerIpc();
  attachSessionHandlers(session.defaultSession);
  // Prime the official filter/scriptlet preload before the first browser tab.
  // A cold/offline filter download must not hold the first window indefinitely.
  await Promise.race([adblock.attach(session.defaultSession), new Promise<void>(resolve => setTimeout(resolve, 1500))]);
  appReady = true;
  createWindow();
  startAutoUpdateChecks();
  void extensionManager.init();
  appTray = createAppTray({
    getMainWindow: () => mainWindow,
    getWindows: () => BrowserWindow.getAllWindows(),
    getServices: () => services,
    getLocale: () => currentLocale,
    protectedSpace: protectedProfileStartup,
    resourcesDir: appResourcesDir(),
    onQuit: () => {
      isQuitting = true;
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}, () => app.quit());

function attachSessionHandlers(targetSession: Session): void {
  if (activeSessions.has(targetSession)) return;
  activeSessions.add(targetSession);
  // Retain the broker's closed gate during quit even after the global reference is cleared.
  let policyController = independentController;
  installSessionRequestPolicy(targetSession, details => {
    policyController ??= independentController;
    return policyController?.requestPolicy(details, targetSession) ?? { owned: false, allowed: true };
  });
  // Strip X-Frame-Options and CSP frame-ancestors only on top-level streaming login pages.
  // Disney+ (sso.id.bamgrid.com), Amazon, HBO/Max and others send these headers to
  // prevent embedding — but Electron interprets them the same way a browser does and
  // refuses to load the page inside the webview, resulting in a blank login screen.
  // Embedded responses retain their provider framing protections, even on these hosts.
  targetSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame' || !isStreamingLoginUrl(details.url)) {
      callback({});
      return;
    }
    const responseHeaders = { ...details.responseHeaders };
    for (const key of Object.keys(responseHeaders)) {
      const lower = key.toLowerCase();
      if (lower === 'x-frame-options') {
        delete responseHeaders[key];
      } else if (lower === 'content-security-policy' || lower === 'content-security-policy-report-only') {
        // Remove only the frame-ancestors directive; keep everything else intact.
        responseHeaders[key] = responseHeaders[key].map((v: string) =>
          v.replace(/frame-ancestors[^;]*(;|$)/gi, '').trim()
        );
      }
    }
    callback({ responseHeaders });
  });

  void adblock.attach(targetSession);
  const downloadDirectory = protectedProfileStartup ? app.getPath('downloads')
    : process.env.LASTBROWSER_DOWNLOADS_DIR || app.getPath('downloads');
  downloads.attach(targetSession, downloadDirectory);
  const isIncognito = (targetSession as unknown as { isInMemory?: () => boolean }).isInMemory?.() ?? false;
  void extensionManager.attachToSession(targetSession, isIncognito);
  // Deny-by-default with whitelist (permissions.ts): Electron grants every permission silently
  // otherwise, which would hand any website the camera, microphone, and location.
  targetSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    if (_contents && independentController?.ownsWebContents(_contents.id)) { callback(false); return; }
    const requestingUrl = String((details as { requestingUrl?: string })?.requestingUrl || '');
    if (permission === 'notifications') {
      const isMainFrame = (details as { isMainFrame?: boolean })?.isMainFrame === true;
      void resolvePermissionRequest(permissions, permission, isMainFrame, requestingUrl,
        (origin) => promptForWebsiteNotifications(_contents, origin))
        .then(callback)
        .catch((error) => {
          console.warn('[permissions] Website notification prompt failed:', error);
          callback(false);
        });
      return;
    }
    callback(permissions.decide(String(permission), requestingUrl) === 'allow');
  });
  targetSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    if (_contents && independentController?.ownsWebContents(_contents.id)) return false;
    return permissions.decide(String(permission), String(requestingOrigin || '')) === 'allow';
  });
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('focus', () => { void observePasswordGuestFocus(contents); });
  downloadOrigins.observe(contents);
  // Shell windows are privileged renderers and host remote browser WebViews.
  // Harden guest preferences before any renderer-controlled attachment. This
  // policy intentionally leaves src/partition/plugins alone; the detached-tab
  // handler below may still set src to about:blank during history restoration.
  if (contents.getType() === 'window') {
    contents.on('destroyed', () => {
      clearWebviewTabPartitions(contents.id);
    });
    contents.on('will-attach-webview', (attachEvent, webPreferences, params) => {
      if (isReservedAgentPartition(webPreferences.partition) || isReservedAgentPartition(params.partition)) {
        attachEvent.preventDefault(); return;
      }
      const allowed = hardenWebViewAttachment(
        webPreferences as unknown as Record<string, unknown>,
        params as Record<string, unknown>,
        { ownerWebContentsId: contents.id }
      );
      if (!allowed) {
        attachEvent.preventDefault();
      }
    });
  }
});

// Attach ad blocking, download tracking and permission handling to every
// browser session (webviews use per-profile `persist:` partitions, so each
// profile gets its own).
app.on('session-created', (sess) => {
  // Only attach browser features to persistent profile sessions or incognito webviews.
  // Utility partitions (like electron-updater) have no storagePath and must not be polluted.
  if (!sess.storagePath && !(sess as unknown as { isInMemory?: () => boolean }).isInMemory?.()) {
    return;
  }
  attachSessionHandlers(sess);
});

function cleanupServices(): void {
  try {
    for (const controller of agentWorkspaceStreams.values()) controller.abort();
    agentWorkspaceStreams.clear();
  } catch {}
  try {
    closeAllTerminals();
  } catch {}
  try {
    services?.stop();
  } catch {}
}

app.on('before-quit', (event) => {
  isQuitting = true;
  nativeChatStreams.close();
  try { appTray?.destroy(); } catch {}
  if (quitCleanupComplete || !independentController) { cleanupServices(); return; }
  event.preventDefault();
  // Repeated close requests share the original shutdown and watchdog.
  if (quitCleanupStarted) return;
  quitCleanupStarted = true;
  const watchdog = setTimeout(() => {
    // Complete a normal quit so electron-updater's quit listener can install
    // a verified, downloaded update even when agent shutdown times out.
    quitCleanupComplete = true;
    cleanupServices(); app.quit();
  }, 15000);
  void independentController.shutdown().catch(error => console.warn('[independent] Quit cleanup:', error)).finally(() => {
    clearTimeout(watchdog); quitCleanupComplete = true; cleanupServices(); app.quit();
  });
});

app.on('will-quit', () => {
  cleanupServices();
});

const handleTerminationSignal = () => {
  if (isQuitting) return;
  isQuitting = true;
  if (typeof app?.quit === 'function') {
    app.quit();
  }
};

process.on('SIGINT', handleTerminationSignal);
process.on('SIGTERM', handleTerminationSignal);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
