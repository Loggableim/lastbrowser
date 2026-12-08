export {};

declare global {
  const __LASTBROWSER_BUILD_ID__: string;
}

import type {
  DesktopChatMessage as ShellDesktopChatMessage,
  DesktopSessionDetail as ShellDesktopSessionDetail,
  DesktopSessionSummary as ShellDesktopSessionSummary,
  DoctorCategory as ShellDoctorCategory,
  DoctorCheck as ShellDoctorCheck,
  DoctorReport as ShellDoctorReport,
  ExtractedTabContent as ShellExtractedTabContent,
  TabSynthesisResult as ShellTabSynthesisResult
} from './shell-state.js';
import type { OnboardingStatus, SetupState } from './setup-state.js';
import type * as ReactTypes from 'react';
import type { IndependentTransport } from './independent-contracts.js';

type LastbrowserSetupState = SetupState;

type DesktopSessionSummary = ShellDesktopSessionSummary;

type DesktopChatMessage = ShellDesktopChatMessage;

type ComposerDraft = {
  text?: string;
  files?: unknown[];
};

type DesktopSessionDetail = ShellDesktopSessionDetail;

type WorkspaceTreeEntry = {
  name: string;
  path?: string;
  type?: string;
  size?: number;
  modified?: string | number;
  is_dir?: boolean;
};

type WorkspaceFilePreview = {
  path?: string;
  content?: string;
  mime?: string;
  language?: string;
  size?: number;
  truncated?: boolean;
};

type SpaceSummary = {
  path: string;
  name?: string;
  emoji?: string;
  color?: string;
};

type CronJobSummary = {
  id: string;
  name?: string;
  prompt?: string;
  schedule?: string | { expression?: string };
  schedule_display?: string;
  enabled?: boolean;
  state?: string;
  next_run_at?: string | number | null;
  last_run_at?: string | number | null;
  last_status?: string | null;
  last_error?: string | null;
  profile?: string | null;
  deliver?: string | null;
};

type KanbanTaskSummary = {
  id: string;
  title?: string;
  summary?: string;
  body?: string;
  description?: string;
  prompt?: string;
  status?: string;
  assignee?: string;
  tenant?: string;
  priority?: number | string;
  comment_count?: number;
  link_counts?: Record<string, number>;
  age_seconds?: number;
};

type KanbanColumnSummary = {
  name: string;
  tasks?: KanbanTaskSummary[];
};

type KanbanBoardResponse = {
  columns?: KanbanColumnSummary[];
  read_only?: boolean;
  assignees?: string[];
  tenants?: string[];
  latest_event_id?: number;
  [key: string]: unknown;
};

type LastbrowserUpdateStatus = {
  state: 'idle' | 'disabled' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  currentVersion: string;
  availableVersion: string | null;
  percent: number | null;
  lastCheckedAt: string | null;
  message: string | null;
  startupCheck?: boolean;
  installError?: string | null;
  managedByStore?: boolean;
};

type LastbrowserUpdatePreferences = {
  automaticUpdatesEnabled: boolean;
  channel: 'stable' | 'beta';
};

type WebuiBridgeRequest = {
  method?: 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  /** Select a saved Space for the Teamwork config/status endpoints. Main resolves its profile. */
  scopeSelection?: {
    browserProfileId: string;
    workspacePath: string | null;
    backendProfileName?: string;
  };
};

type DoctorCheck = ShellDoctorCheck;
type DoctorCategory = ShellDoctorCategory;
type DoctorReport = ShellDoctorReport;
type ExtractedTabContent = ShellExtractedTabContent;
type TabSynthesisResult = ShellTabSynthesisResult;

type ExtensionSource = 'store' | 'unpacked' | 'preset';

type ExtensionRecord = {
  id: string;
  name: string;
  version: string;
  description: string;
  iconDataUrl?: string;
  path: string;
  enabled: boolean;
  manifestVersion: number;
  source: ExtensionSource;
  installTime: number;
  allowInIncognito: boolean;
  permissions?: string[];
  homepageUrl?: string;
};

type ExtensionPreset = {
  id: string;
  name: string;
  cwsId: string;
  category: string;
  description: string;
  author: string;
  badge?: string;
  icon: string;
  homepageUrl?: string;
};

type BrowserDownloadState = 'progressing' | 'completed' | 'cancelled' | 'interrupted';

type BrowserDownloadEntry = {
  id: string;
  filename: string;
  url: string;
  received: number;
  total: number;
  state: BrowserDownloadState;
  active: boolean;
  savePath: string;
  startedAt: number;
  origin?: { x: number; y: number; webContentsId: number };
};

declare global {
  namespace JSX {
    type Element = ReactTypes.JSX.Element;
  }

  namespace React {
    interface WebViewHTMLAttributes<T> {
      /** Electron lowercases custom attrs; main reads params.tabid on will-attach-webview. */
      tabid?: string;
    }
  }
}

declare global {
  interface Window {
    lastbrowser: {
      protectedRendererSeed?: () => Promise<Record<string, string> | null>;
      protectedSpaceSelection?: (selection?: readonly [string, string]) => Promise<
        { unavailable: import('../main/windows-space-runtime.js').SpaceMigrationPrerequisite | null;
          hardwareUnavailable: import('../main/windows-space-runtime.js').SpaceMigrationPrerequisite | null;
          spaces: Array<{ spaceId: string; name: string; profileId: string; spacePath: string;
          sessionKey: string }> } | { valid: true } | null>;
      configureProtectedSpaces?: (proposal: unknown, primary: Uint8Array, emergency: Uint8Array) => Promise<boolean>;
      independent: IndependentTransport;
      quickChat: {
        start: (request: import('../main/quick-chat-controller.js').QuickChatStartRequest) => Promise<{
          quickChatId: string; streamId: string; scope: import('../main/independent-browser-host.js').BrowserScope;
        }>;
        stop: (request: import('../main/quick-chat-controller.js').QuickChatCancelRequest) => Promise<{ ok: true; cancelled: boolean }>;
        cancel: (request: import('../main/quick-chat-controller.js').QuickChatCancelRequest) => Promise<{ ok: true; cancelled: boolean }>;
        onEvent: (listener: (event: import('../main/quick-chat-controller.js').QuickChatStreamEvent) => void) => () => void;
      };
      services: {
        status: () => Promise<{
          sidekick: 'starting' | 'ready' | 'stopped' | 'missing' | 'error';
          webuiHealth: 'unknown' | 'checking' | 'ready' | 'unreachable';
          webuiUrl: string;
          port: number | null;
          runtimeDir: string;
          lastError: string | null;
          runtimeGeneration: string | null;
          desktopVersion: string;
        }>;
        start: () => Promise<unknown>;
        stop: () => Promise<unknown>;
      };
      setup: {
        load: () => Promise<LastbrowserSetupState>;
        save: (state: Partial<LastbrowserSetupState>) => Promise<LastbrowserSetupState>;
      };
      browser: {
        setSearchEngine: (id: string) => Promise<boolean>;
        onOpenTab: (callback: (url: string) => void) => () => void;
        onOpenIncognitoTab: (callback: (url: string) => void) => () => void;
        onDeepResearch: (callback: (payload: { selectionText?: string; pageUrl?: string }) => void) => () => void;
        onShortcut: (callback: (event: { action: string; payload?: { index?: number } }) => void) => () => void;
        clearData?: (options?: { cache?: boolean; cookies?: boolean; storage?: boolean }) => Promise<{
          ok: boolean;
          clearedSessions: number;
          failedSessions: number;
          error?: string;
        }>;
        clearDeletedProfileData?: (request: { profileId: string; spacePaths: string[] }) => Promise<{ ok: boolean; cleared: number; error?: string }>;
        syncWebviewTabPartitions?: (request: {
          entries: Array<{ tabId: string; profileId: string; spacePath?: string | null; incognito?: boolean }>;
          knownSpacePaths?: string[];
        }) => Promise<{ ok: boolean }>;
      };
      sidekick: {
        onboardingStatus: () => Promise<OnboardingStatus>;
        detectExistingInstall: () => Promise<{
          found: boolean;
          homeDir?: string;
          components: { spaces: boolean; supermemory: boolean; profiles: boolean; config: boolean };
        }>;
        migrateStandalone: (request: {
          source_home: string;
          items: { spaces: boolean; supermemory: boolean; profiles: boolean };
        }) => Promise<{ copied: string[]; skipped: string[]; errors: string[] }>;
        applyCloudSetup: (request: { provider: string; model: string; apiKey?: string; baseUrl?: string; confirmOverwrite?: boolean }) => Promise<Record<string, unknown>>;
        setDefaultModel: (request: { model: string }) => Promise<Record<string, unknown>>;
        completeCloudSetup: () => Promise<Record<string, unknown>>;
        startOAuth: (request: { provider: string }) => Promise<{
          ok?: boolean;
          provider?: string;
          flow_id?: string;
          status?: string;
          verification_uri?: string;
          /** Gemini CLI OAuth flow uses auth_url instead of verification_uri. */
          auth_url?: string;
          user_code?: string;
          action_required?: string;
          expires_at?: number;
          poll_interval_seconds?: number;
          error?: string;
        }>;
        pollOAuth: (flowId: string) => Promise<{
          ok?: boolean;
          provider?: string;
          flow_id?: string;
          status?: string;
          /** Antigravity flow reports the connected account email on success. */
          email?: string;
          error?: string;
        }>;
        cancelOAuth: (request: { flowId: string; provider?: string }) => Promise<{
          ok?: boolean;
          provider?: string;
          flow_id?: string;
          status?: string;
          error?: string;
        }>;
        requestWebui: (request: WebuiBridgeRequest) => Promise<Record<string, unknown>>;
        listSessions: (request?: { profile?: string; workspacePath?: string }) => Promise<{ sessions: DesktopSessionSummary[]; [key: string]: unknown }>;
        listSpaces: () => Promise<{ workspaces: SpaceSummary[]; last?: string; [key: string]: unknown }>;
        createSession: (request?: {
          workspace?: string;
          scopeGoalsToWorkspace?: boolean;
          model?: string;
          modelProvider?: string | null;
          providerAccountEmail?: string | null;
          profile?: string;
          backendProfileName?: string;
          assistant?: { id: string; name: string; instructions: string };
        }) => Promise<{ session?: DesktopSessionSummary & Record<string, unknown> }>;
        getSession: (request: string | { sessionId: string; messages?: boolean; msgLimit?: number; profile?: string; workspacePath?: string }) => Promise<{ session?: DesktopSessionDetail }>;
        renameSession: (request: { sessionId: string; title: string; profile?: string; workspacePath?: string }) => Promise<{ session?: DesktopSessionDetail; [key: string]: unknown }>;
        deleteSession: (request: { sessionId: string; profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        duplicateSession: (request: { sessionId: string; profile?: string; workspacePath?: string }) => Promise<{ session?: DesktopSessionDetail; [key: string]: unknown }>;
        getDraft: (request: string | { sessionId: string; profile?: string; workspacePath?: string }) => Promise<{ draft?: ComposerDraft; [key: string]: unknown }>;
        saveDraft: (request: { sessionId: string; text?: string; files?: unknown[]; profile?: string; workspacePath?: string }) => Promise<{ draft?: ComposerDraft; [key: string]: unknown }>;
        startChat: (request: {
          sessionId?: string | null;
          message: string;
          model?: string;
          modelProvider?: string | null;
          profile?: string;
          backendProfileName?: string;
          workspace?: string;
          mode?: 'action' | 'plan';
          chatMode?: string;
          sandboxDisabled?: boolean;
          reasoningEffort?: string;
          groundingContext?: { url?: string; title?: string; snippet?: string } | null;
        }) => Promise<{ sessionId: string; streamId: string }>;
        chatMode:(request:import('./chat-mode-client.js').ChatModeRequest)=>Promise<Record<string,unknown>>;
        grill:(request:import('./native-grill-client.js').NativeGrillRequest)=>Promise<Record<string,unknown>>;
        goalCommand:(request:import('./persistent-goal-command.js').NativeGoalRequest)=>Promise<Record<string,unknown>>;
        goalMigration:(request:import('./native-goal-migration-client.js').NativeGoalMigrationRequest)=>Promise<Record<string,unknown>>;
        childHistory:(request:import('./child-run-client.js').ChildHistoryRequest)=>Promise<Record<string,unknown>>;
        modelPolicy:(request:import('./model-policy-client.js').ModelPolicyRequest)=>Promise<Record<string,unknown>>;
        controlChat:(request:import('./native-chat-control.js').NativeChatControlRequest)=>Promise<Record<string,unknown>>;
        getStreamStatus: (streamId: string) => Promise<{ active?: boolean; [key: string]: unknown }>;
        subscribeChatStream: (request: { streamId: string }) => Promise<Record<string, unknown>>;
        unsubscribeChatStream: (request: { streamId: string }) => Promise<Record<string, unknown>>;
        onChatStreamEvent: (callback: (payload: unknown) => void) => () => void;
        cancelStream: (streamId: string) => Promise<Record<string, unknown>>;
        listWorkspace: (request: { sessionId: string; path?: string }) => Promise<{ entries: WorkspaceTreeEntry[]; path: string }>;
        readWorkspaceFile: (request: { sessionId: string; path?: string }) => Promise<WorkspaceFilePreview>;
        createWorkspaceFile: (request: { sessionId: string; path: string; content?: string }) => Promise<Record<string, unknown>>;
        saveWorkspaceFile: (request: { sessionId: string; path: string; content?: string }) => Promise<Record<string, unknown>>;
        renameWorkspaceEntry: (request: { sessionId: string; path: string; newName: string }) => Promise<Record<string, unknown>>;
        createWorkspaceDirectory: (request: { sessionId: string; path: string }) => Promise<Record<string, unknown>>;
        deleteWorkspaceEntry: (request: { sessionId: string; path: string; recursive?: boolean }) => Promise<Record<string, unknown>>;
        addSpace: (request: { path: string; name?: string; create?: boolean }) => Promise<{ workspaces?: SpaceSummary[]; [key: string]: unknown }>;
        removeSpace: (request: { path: string; browserProfileId: string }) => Promise<{ workspaces?: SpaceSummary[]; [key: string]: unknown }>;
        renameSpace: (request: { path: string; name: string }) => Promise<{ workspaces?: SpaceSummary[]; [key: string]: unknown }>;
        reorderSpaces: (request: { paths: string[] }) => Promise<{ workspaces?: SpaceSummary[]; [key: string]: unknown }>;
        listCrons: () => Promise<{ jobs: CronJobSummary[]; [key: string]: unknown }>;
        createCron: (request: {
          name?: string;
          prompt: string;
          schedule: string;
          deliver?: string;
          profile?: string;
          toastNotifications?: boolean;
        }) => Promise<{ ok?: boolean; job?: CronJobSummary; [key: string]: unknown }>;
        updateCron: (request: {
          jobId: string;
          name?: string;
          prompt?: string;
          schedule?: string;
          deliver?: string;
          profile?: string;
          toastNotifications?: boolean;
        }) => Promise<{ ok?: boolean; job?: CronJobSummary; [key: string]: unknown }>;
        deleteCron: (request: { jobId: string }) => Promise<Record<string, unknown>>;
        runCron: (request: { jobId: string }) => Promise<Record<string, unknown>>;
        pauseCron: (request: { jobId: string }) => Promise<{ job?: CronJobSummary; [key: string]: unknown }>;
        resumeCron: (request: { jobId: string }) => Promise<{ job?: CronJobSummary; [key: string]: unknown }>;
        getKanbanBoard: (request?: { workspace?: string; board?: string; profile?: string; workspacePath?: string }) => Promise<KanbanBoardResponse>;
        createKanbanTask: (request: {
          profile?: string;
          workspacePath?: string;
          title: string;
          body?: string;
          status?: string;
          assignee?: string;
          tenant?: string;
          priority?: number | string;
        }) => Promise<{ task?: KanbanTaskSummary; [key: string]: unknown }>;
        updateKanbanTask: (request: {
          profile?: string;
          workspacePath?: string;
          taskId: string;
          title?: string;
          body?: string;
          status?: string;
          assignee?: string;
          tenant?: string;
          priority?: number | string;
        }) => Promise<{ task?: KanbanTaskSummary; [key: string]: unknown }>;
        runDispatchOnce: (request?: { dryRun?: boolean }) => Promise<Record<string, unknown>>;
        getActiveDispatches: () => Promise<Record<string, unknown>>;
        listSkills: () => Promise<Record<string, unknown>>;
        getSkillContent: (request: { path?: string; name?: string; file?: string }) => Promise<Record<string, unknown>>;
        saveSkill: (request: { path?: string; name?: string; category?: string; content: string }) => Promise<Record<string, unknown>>;
        deleteSkill: (request: { path?: string; name?: string }) => Promise<Record<string, unknown>>;
        listAgents: () => Promise<Record<string, unknown>>;
        getActivatedAgents: () => Promise<Record<string, unknown>>;
        getCurrentAgent: () => Promise<Record<string, unknown>>;
        setCurrentAgent: (request: { slug: string }) => Promise<Record<string, unknown>>;
        getAgentSplashStatus: () => Promise<Record<string, unknown>>;
        completeAgentSplash: (request: { activated?: string[] }) => Promise<Record<string, unknown>>;
        answerAgentSplashQuestion: (request: { answers?: unknown[] }) => Promise<Record<string, unknown>>;
        getAgentStats: () => Promise<Record<string, unknown>>;
        getAgentActivities: (request?: { limit?: number }) => Promise<Record<string, unknown>>;
        getAgentProfiles: () => Promise<Record<string, unknown>>;
        getAgentWorkspaces: () => Promise<Record<string, unknown>>;
        getAgent: (request: { slug: string }) => Promise<Record<string, unknown>>;
        getAgentMemory: (request: { slug: string }) => Promise<Record<string, unknown>>;
        getAgentSoul: (request: { slug: string }) => Promise<Record<string, unknown>>;
        saveAgentProfile: (request: { slug: string; profile: Record<string, unknown> }) => Promise<Record<string, unknown>>;
        activateAgent: (request: { slug: string }) => Promise<Record<string, unknown>>;
        listAgentSessions: (request: { slug: string }) => Promise<Record<string, unknown>>;
        getAgentSession: (request: { slug: string; sessionId: string }) => Promise<Record<string, unknown>>;
        startAgentChat: (request: { slug: string; sessionId?: string; message: string }) => Promise<Record<string, unknown>>;
        listAgentWorkspace: (request: { slug: string; sessionId?: string; path?: string }) => Promise<Record<string, unknown>>;
        startAgentWorkspaceProcess: (request: { slug: string; sessionId?: string }) => Promise<Record<string, unknown>>;
        sendAgentWorkspaceCommand: (request: { sessionId: string; command?: string }) => Promise<Record<string, unknown>>;
        stopAgentWorkspace: (request: { sessionId: string }) => Promise<Record<string, unknown>>;
        createAgent: (request: Record<string, unknown>) => Promise<Record<string, unknown>>;
        updateAgent: (request: { slug: string; patch: Record<string, unknown> }) => Promise<Record<string, unknown>>;
        deleteAgent: (request: { slug: string }) => Promise<Record<string, unknown>>;
        startAgentWorkspaceStream: (request: { sessionId: string; profile?: string }) => Promise<{ streamId: string }>;
        stopAgentWorkspaceStream: (request: { streamId: string }) => Promise<Record<string, unknown>>;
        onAgentWorkspaceEvent: (callback: (event: Record<string, unknown>) => void) => () => void;
        listProfiles: () => Promise<Record<string, unknown>>;
        switchProfile: (request: { name: string }) => Promise<Record<string, unknown>>;
        createProfile: (request: Record<string, unknown>) => Promise<Record<string, unknown>>;
        deleteProfile: (request: { name: string }) => Promise<Record<string, unknown>>;
        getMemoryPolicy: (request?: { profile?: string }) => Promise<Record<string, unknown>>;
        scopedAgentOperation: (request: { operation: string; profile: string; request?: Record<string, unknown> }) => Promise<Record<string, unknown>>;
        setMemoryPolicy: (patch: Record<string, unknown>) => Promise<Record<string, unknown>>;
        getMemory: (request?: { profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        writeMemory: (request: { section: string; content: string; profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        getSupermemoryStatus: (request?: { profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        listSupermemoryDocuments: (request?: { profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        getSupermemoryDocument: (request: { id?: string; profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        searchSupermemory: (request: { query: string; limit?: number; profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        addSupermemoryDocument: (request: Record<string, unknown>) => Promise<Record<string, unknown>>;
        forgetSupermemoryDocument: (request: { id?: string; profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        reindexSupermemory: () => Promise<Record<string, unknown>>;
        dumpSupermemory: () => Promise<Record<string, unknown>>;
        hybridMemorySearch: (request: { query: string; limit?: number; profile?: string; workspacePath?: string }) => Promise<Record<string, unknown>>;
        getInsights: (request?: { days?: number; profile?: string }) => Promise<Record<string, unknown>>;
        getWikiStatus: () => Promise<Record<string, unknown>>;
        getLogs: (request?: { file?: string; tail?: number }) => Promise<Record<string, unknown>>;
        listAppstore: (request?: { category?: string; query?: string; page?: string | number }) => Promise<Record<string, unknown>>;
        getAppstoreUpdates: () => Promise<Record<string, unknown>>;
        getAppstoreSdk: () => Promise<Record<string, unknown>>;
        installAppstoreApp: (request: { appId: string }) => Promise<Record<string, unknown>>;
        uninstallAppstoreApp: (request: { appId: string }) => Promise<Record<string, unknown>>;
        updateAllAppstore: () => Promise<Record<string, unknown>>;
        submitAppstoreApp: (request: { manifest: Record<string, unknown> }) => Promise<Record<string, unknown>>;
        getSettings: (request?: { profile?: string }) => Promise<Record<string, unknown>>;
        getAccessAuthStartupPolicy: (requestId: number) => Promise<{
          policy: 'disabled' | 'enabled' | 'unknown';
          requestId: number;
          scopeId: string;
        }>;
        getAccessAuthStatus: () => Promise<{ auth_enabled: boolean; logged_in: boolean }>;
        loginAccessPassword: (request: { password: string }) => Promise<{ ok: boolean }>;
        lockAccessWindows: () => Promise<{ ok: boolean }>;
        onAccessAuthLocked: (callback: () => void) => () => void;
        getFallbackModel: () => Promise<Record<string, unknown>>;
        setFallbackModel: (request: { model: string; provider?: string; baseUrl?: string }) => Promise<Record<string, unknown>>;
        saveSettings: (request: { settings: Record<string, unknown>; scopeSelection?: {
          browserProfileId: string;
          workspacePath: string | null;
          backendProfileName?: string;
        } }) => Promise<Record<string, unknown>>;
        notifyChatCompleted: (enabled: boolean) => Promise<boolean>;
        listGmailAccounts: () => Promise<Record<string, unknown>>;
        listGmailMessages: (request?: { folder?: string; limit?: number; max?: number; account?: string }) => Promise<Record<string, unknown>>;
        readGmailMessage: (request: { id?: string; messageId?: string; threadId?: string; account?: string }) => Promise<Record<string, unknown>>;
        searchGmailMessages: (request: { query: string; max?: number }) => Promise<Record<string, unknown>>;
        listGmailFolders: () => Promise<Record<string, unknown>>;
        summarizeGmailThread: (request: { id?: string; messageId?: string; threadId?: string }) => Promise<Record<string, unknown>>;
        draftGmailReply: (request: { id?: string; messageId?: string; threadId?: string; instruction?: string; variants?: number }) => Promise<Record<string, unknown>>;
        getRelatedGmailMessages: (request: { id?: string; messageId?: string; threadId?: string }) => Promise<Record<string, unknown>>;
        sendGmailMessage: (request: Record<string, unknown>) => Promise<Record<string, unknown>>;
        deleteGmailMessage: (request: { id?: string; messageId?: string; threadId?: string }) => Promise<Record<string, unknown>>;
        moveGmailMessage: (request: { id?: string; messageId?: string; threadId?: string; folder: string }) => Promise<Record<string, unknown>>;
        createGmailTask: (request: { messageId?: string; threadId?: string; title?: string }) => Promise<Record<string, unknown>>;
        getDiscordGuild: () => Promise<Record<string, unknown>>;
        listDiscordChannels: () => Promise<Record<string, unknown>>;
        listDiscordRoles: () => Promise<Record<string, unknown>>;
        getDiscordStats: () => Promise<Record<string, unknown>>;
        getDiscordMember: (request: { userId: string }) => Promise<Record<string, unknown>>;
        getDiscordBotInfo: () => Promise<Record<string, unknown>>;
        getDiscordWarns: () => Promise<Record<string, unknown>>;
        listDiscordChannelsTree: () => Promise<Record<string, unknown>>;
        listDiscordMembers: (request?: { query?: string }) => Promise<Record<string, unknown>>;
        listDiscordMessages: (request: { channelId: string; limit?: number; before?: string }) => Promise<Record<string, unknown>>;
        sendDiscordMessage: (request: { channelId: string; content: string }) => Promise<Record<string, unknown>>;
        warnDiscordMember: (request: { memberId?: string; userId?: string; reason?: string }) => Promise<Record<string, unknown>>;
        timeoutDiscordMember: (request: { memberId?: string; userId?: string; minutes?: number; reason?: string }) => Promise<Record<string, unknown>>;
        kickDiscordMember: (request: { memberId?: string; userId?: string; reason?: string }) => Promise<Record<string, unknown>>;
        banDiscordMember: (request: { memberId?: string; userId?: string; reason?: string; deleteDays?: number }) => Promise<Record<string, unknown>>;
        purgeDiscordChannel: (request: { channelId: string; limit?: number; amount?: number }) => Promise<Record<string, unknown>>;
        untimeoutDiscordMember: (request: { memberId?: string; userId?: string }) => Promise<Record<string, unknown>>;
        unbanDiscordMember: (request: { memberId?: string; userId?: string }) => Promise<Record<string, unknown>>;
        configureDiscord: (request: { action: string; values?: Record<string, unknown> }) => Promise<Record<string, unknown>>;
        sendMessage: (request: {
          sessionId?: string | null;
          message: string;
          model?: string;
          modelProvider?: string | null;
          profile?: string;
        }) => Promise<{
          sessionId: string;
          streamId: string;
          assistantMessage: string;
          session: Record<string, unknown>;
        }>;
      };
      updates: {
        status: () => Promise<LastbrowserUpdateStatus>;
        preferences: () => Promise<LastbrowserUpdatePreferences>;
        check: () => Promise<LastbrowserUpdateStatus>;
        download: () => Promise<LastbrowserUpdateStatus>;
        install: () => Promise<LastbrowserUpdateStatus>;
        whatsNewCandidate: () => Promise<{ fromVersion: string | null; toVersion: string } | null>;
        acknowledgeWhatsNew: (version: string) => Promise<{ acknowledged: boolean }>;
        setAutoCheckEnabled: (enabled: boolean) => Promise<{ enabled: boolean }>;
        setChannel: (channel: 'stable' | 'beta') => Promise<LastbrowserUpdatePreferences & { persisted: boolean }>;
        onStatus: (callback: (status: LastbrowserUpdateStatus) => void) => () => void;
      };
      terminal: {
        start: (request: string | { cwd?: string; mode?: 'shell' | 'tui' | 'codex'; cols?: number; rows?: number }) =>
          Promise<{ id: string; error?: string }>;
        write: (request: { id: string; data: string }) => Promise<{ ok: boolean; error?: string }>;
        resize?: (request: { id: string; cols: number; rows: number }) => Promise<{ ok: boolean; error?: string }>;
        close: (id: string) => Promise<{ ok: boolean; error?: string }>;
        list: () => Promise<string[]>;
        onData: (callback: (event: { id: string; data?: string; exitCode?: number }) => void) => () => void;
      };
      gateway: {
        status: () => Promise<{
          running: boolean;
          pid: number | null;
          lastError: string | null;
          startedAt: number | null;
        }>;
        start: () => Promise<{
          running: boolean;
          pid: number | null;
          lastError: string | null;
          startedAt: number | null;
        }>;
        stop: () => Promise<{
          running: boolean;
          pid: number | null;
          lastError: string | null;
          startedAt: number | null;
        }>;
        restart: () => Promise<{
          running: boolean;
          pid: number | null;
          lastError: string | null;
          startedAt: number | null;
        }>;
        platforms: () => Promise<
          Array<{
            id: string;
            name: string;
            protocol: string;
            icon: string;
            status: string;
          }>
        >;
      };
      doctor: {
        run: (options?: { fix?: boolean }) => Promise<DoctorReport>;
      };
      tabIntelligence: {
        synthesizeContext: (options?: {
          tabs?: Array<{ id: string; title: string; url: string; isActive?: boolean }>;
          tabIds?: string[];
          maxCharsPerTab?: number;
        }) => Promise<TabSynthesisResult>;
        extractActive: (maxChars?: number) => Promise<ExtractedTabContent | null>;
      };
      adblock?: {
        status: () => Promise<{
          enabled: boolean;
          blockedCount: number;
          state: 'idle' | 'loading' | 'ready' | 'error';
          lastError: string | null;
        }>;
        setEnabled: (enabled: boolean) => Promise<{
          enabled: boolean;
          blockedCount: number;
          state: 'idle' | 'loading' | 'ready' | 'error';
          lastError: string | null;
        }>;
      };
      auth?: {
        openConnectWindow: (url: string) => Promise<boolean>;
      };
      extensions: {
        list: () => Promise<ExtensionRecord[]>;
        presets: () => Promise<ExtensionPreset[]>;
        installUnpacked: (dirPath: string) => Promise<ExtensionRecord>;
        installCws: (idOrUrl: string) => Promise<ExtensionRecord>;
        toggle: (request: { id: string; enabled: boolean }) => Promise<ExtensionRecord>;
        toggleIncognito: (request: { id: string; allow: boolean }) => Promise<ExtensionRecord>;
        remove: (id: string) => Promise<boolean>;
        chooseDir: () => Promise<string | null>;
      };
      downloads: {
        onStarted: (callback: (entry: BrowserDownloadEntry) => void) => () => void;
        list: () => Promise<BrowserDownloadEntry[]>;
        cancel: (id: string) => Promise<boolean>;
        clear: (id?: string) => Promise<BrowserDownloadEntry[]>;
        onChanged: (callback: (entries: BrowserDownloadEntry[]) => void) => () => void;
      };
      permissions: {
        trustedOrigins: () => Promise<string[]>;
        trust: (origin: string) => Promise<string[]>;
        revoke: (origin: string) => Promise<string[]>;
        decide: (request: { permission: string; origin: string }) => Promise<boolean>;
      };
      window: {
        minimize: () => Promise<void>;
        toggleMaximize: () => Promise<boolean>;
        close: () => Promise<void>;
        isMaximized?: () => Promise<boolean>;
        unmaximize?: () => Promise<void>;
        setPosition?: (x: number, y: number) => Promise<void>;
        getBounds?: () => Promise<{ x: number; y: number; width: number; height: number }>;
        isFullScreen?: () => Promise<boolean>;
        setFullScreen?: (flag: boolean) => Promise<void>;
        toggleFullScreen?: () => Promise<boolean>;
        onMaximizeChange?: (callback: (maximized: boolean) => void) => () => void;
        onFullScreenChange?: (callback: (fullscreen: boolean) => void) => () => void;
        detachTab?: (payload: { tab: unknown; guestWebContentsId: number; screenX: number; screenY: number; spacePath?: string }) => Promise<{ success: boolean; windowId?: number; error?: string }>;
        getStartupState?: () => Promise<{
          isDetachedWindow: boolean;
          transfer: { transferId: string; tab: unknown; spacePath?: string } | null;
          launchIcon: 'sidekick-01' | 'sidekick-02' | 'sidekick-03' | 'sidekick-04' | 'sidekick-05' | 'sidekick-06';
        }>;
        ackDetachedTab?: (transferId: string, tabId: string, guestWebContentsId: number) => Promise<boolean>;
        getDisplays?: () => Promise<Array<{ id: number; bounds: { x: number; y: number; width: number; height: number }; workArea: { x: number; y: number; width: number; height: number }; scaleFactor: number }>>;
        onInitDetachedTab?: (callback: (payload: { tab: unknown; spacePath?: string }) => void) => () => void;
      };
      cdp?: {
        getPreference?: () => Promise<{ enabled: boolean; active: boolean }>;
        savePreference?: (value: { enabled: boolean }) => Promise<{ ok: boolean; enabled?: boolean; active?: boolean; restartRequired?: boolean; error?: string }>;
        restart?: () => Promise<{ ok: boolean }>;
        status: () => Promise<{
          available: boolean;
          port: number;
          url: string;
          wsUrl: string | null;
          browser: string | null;
        }>;
        execute: (request: { targetUrl?: string; method?: string; params?: Record<string, unknown> }) => Promise<{
          ok: boolean;
          targetsCount?: number;
          matchedTarget?: { id: string; url: string } | null;
          error?: string;
        }>;
      };
      vault: {
        status: () => Promise<{ ok: boolean; suite: string; phase: string; vaultRoot: string; deviceRoot: { backend: string; tpm: string; note: string } }>;
        seal: (request: unknown) => Promise<{ ok: boolean; keyIdHex: string; mode: string; ciphertextBase64: string }>;
        unsealToCoreOnly: (request: unknown) => Promise<{ ok: boolean; kind: number; keyIdHex: string; byteLength: number }>;
        useProviderKey: (request: unknown) => Promise<{ ok: boolean; cap_id: string; expires_at: number }>;
        sealProviderKey: (request: unknown) => Promise<{ ok: boolean; providerId: string; keyIdHex: string; vaultRef: string }>;
        migrationStatus: () => Promise<{ ok: boolean; phase: string; deviceRoot: unknown; plans: unknown[] }>;
      };
      passwords: {
        open: (request: { profileId: string }) => Promise<boolean>;
        list: (request: { profileId: string }) => Promise<{ available: boolean; authorizationRequired?: boolean; entries: Array<{ id: string; origin: string; username: string; createdAt: number }> }>;
        importCsv: (request: { profileId: string }) => Promise<{ imported: number; duplicates: number; conflicts: number; invalid: number; cancelled?: boolean }>;
        remove: (request: { profileId: string; id: string }) => Promise<boolean>;
      };
      history: {
        load: (request: { profileId: string }) => Promise<import('./history.js').BrowserVisit[]>;
        merge: (request: { profileId: string; entries: import('./history.js').BrowserVisit[] }) => Promise<import('./history.js').FullHistoryMergeResult>;
        replace: (request: { profileId: string; entries: import('./history.js').BrowserVisit[] }) => Promise<{ persisted: true; total: number }>;
      };
      system: {
        discoverBrowserImport: () => Promise<import('../main/browser-import.js').BrowserImportDiscovery>;
        importBrowserData: (request: import('../main/browser-import.js').BrowserImportRequest) => Promise<import('../main/browser-import.js').BrowserImportResult>;
        isDefaultBrowser: () => Promise<boolean>;
        setDefaultBrowser: () => Promise<boolean>;
        openExternal: (url: string) => Promise<boolean>;
        getCursorPosition: () => Promise<{ x: number; y: number; visible: boolean } | null>;
        captureWindowRect: (rect: { x: number; y: number; width: number; height: number }) => Promise<string | null>;
        captureGuestRect: (guestWebContentsId: number, rect: { x: number; y: number; width: number; height: number }) => Promise<string | null>;
      };
      i18n?: {
        setLocale: (locale: string) => Promise<boolean>;
      };
      mcp: {
        listServers: () => Promise<Record<string, unknown>>;
        saveServers: (config: unknown) => Promise<Record<string, unknown>>;
        listTools: () => Promise<Record<string, unknown>>;
        callTool: (request: { server: string; tool: string; arguments?: unknown }) => Promise<Record<string, unknown>>;
      };
    };
  }
}
