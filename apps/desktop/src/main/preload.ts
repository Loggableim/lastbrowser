import { contextBridge, ipcRenderer } from 'electron';
import { isTrustedPreloadDocumentUrl } from './preload-origin.js';

if (process.isMainFrame && isTrustedPreloadDocumentUrl(window.location.href)) contextBridge.exposeInMainWorld('lastbrowser', {
  protectedRendererSeed: () => ipcRenderer.invoke('lastbrowser:protected-renderer-seed'),
  protectedSpaceSelection: (selection?: readonly [string, string]) =>
    ipcRenderer.invoke('lastbrowser:protected-space-selection', selection),
  configureProtectedSpaces: (proposal: unknown, primary: Uint8Array, emergency: Uint8Array) =>
    ipcRenderer.invoke('lastbrowser:configure-protected-spaces', proposal, primary, emergency),
  quickChat: {
    start: (request: unknown) => ipcRenderer.invoke('lastbrowser:quickchat:start', request),
    stop: (request: unknown) => ipcRenderer.invoke('lastbrowser:quickchat:stop', request),
    cancel: (request: unknown) => ipcRenderer.invoke('lastbrowser:quickchat:cancel', request),
    onEvent: (listener: (event: unknown) => void) => {
      const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown) => listener(payload);
      ipcRenderer.on('lastbrowser:quickchat:event', wrapped);
      return () => ipcRenderer.removeListener('lastbrowser:quickchat:event', wrapped);
    }
  },
  independent: {
    request: (request: unknown) => ipcRenderer.invoke('lastbrowser:independent:request', request)
  },
  services: {
    status: () => ipcRenderer.invoke('lastbrowser:services:status'),
    start: () => ipcRenderer.invoke('lastbrowser:services:start'),
    stop: () => ipcRenderer.invoke('lastbrowser:services:stop')
  },
  setup: {
    load: () => ipcRenderer.invoke('lastbrowser:setup:load'),
    save: (state: unknown) => ipcRenderer.invoke('lastbrowser:setup:save', state)
  },
  passwords: {
    open: (request: { profileId: string }) => ipcRenderer.invoke('lastbrowser:passwords:open', request),
    list: (request: { profileId: string }) => ipcRenderer.invoke('lastbrowser:passwords:list', request),
    importCsv: (request: { profileId: string }) => ipcRenderer.invoke('lastbrowser:passwords:importCsv', request),
    remove: (request: { profileId: string; id: string }) => ipcRenderer.invoke('lastbrowser:passwords:remove', request)
  },
  history: {
    load: (request: { profileId: string }) => ipcRenderer.invoke('lastbrowser:history:load', request),
    merge: (request: { profileId: string; entries: unknown[] }) => ipcRenderer.invoke('lastbrowser:history:merge', request),
    replace: (request: { profileId: string; entries: unknown[] }) => ipcRenderer.invoke('lastbrowser:history:replace', request)
  },
  system: {
    discoverBrowserImport: () => ipcRenderer.invoke('lastbrowser:system:discoverBrowserImport'),
    importBrowserData: (request: import('./browser-import.js').BrowserImportRequest) => ipcRenderer.invoke('lastbrowser:system:importBrowserData', request),
    isDefaultBrowser: () => ipcRenderer.invoke('lastbrowser:system:isDefaultBrowser'),
    setDefaultBrowser: () => ipcRenderer.invoke('lastbrowser:system:setDefaultBrowser'),
    openExternal: (url: string) => ipcRenderer.invoke('lastbrowser:system:openExternal', url),
    getCursorPosition: () => ipcRenderer.invoke('lastbrowser:system:getCursorPosition'),
    captureWindowRect: (rect: { x: number; y: number; width: number; height: number }) =>
      ipcRenderer.invoke('lastbrowser:system:captureWindowRect', rect),
    captureGuestRect: (guestWebContentsId: number, rect: { x: number; y: number; width: number; height: number }) =>
      ipcRenderer.invoke('lastbrowser:system:captureGuestRect', guestWebContentsId, rect)
  },
  i18n: {
    setLocale: (locale: string) => ipcRenderer.invoke('lastbrowser:i18n:setLocale', locale)
  },
  browser: {
    setSearchEngine: (id: string) => ipcRenderer.invoke('lastbrowser:browser:setSearchEngine', id),
    onOpenTab: (callback: (url: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, url: string) => callback(url);
      ipcRenderer.on('lastbrowser:browser:openTab', listener);
      ipcRenderer.send('lastbrowser:browser:openTabReady');
      return () => ipcRenderer.removeListener('lastbrowser:browser:openTab', listener);
    },
    onOpenIncognitoTab: (callback: (url: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, url: string) => callback(url);
      ipcRenderer.on('lastbrowser:browser:openIncognitoTab', listener);
      return () => ipcRenderer.removeListener('lastbrowser:browser:openIncognitoTab', listener);
    },
    onDeepResearch: (callback: (payload: { selectionText?: string; pageUrl?: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: { selectionText?: string; pageUrl?: string }) => callback(payload);
      ipcRenderer.on('lastbrowser:browser:deepResearch', listener);
      return () => ipcRenderer.removeListener('lastbrowser:browser:deepResearch', listener);
    },
    onShortcut: (callback: (event: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, shortcut: unknown) => callback(shortcut);
      ipcRenderer.on('lastbrowser:browser:shortcut', listener);
      return () => ipcRenderer.removeListener('lastbrowser:browser:shortcut', listener);
    },
    clearData: (options?: { cache?: boolean; cookies?: boolean; storage?: boolean }) =>
      ipcRenderer.invoke('lastbrowser:browser:clearData', options),
    clearDeletedProfileData: (request: { profileId: string; spacePaths: string[] }) =>
      ipcRenderer.invoke('lastbrowser:browser:clearDeletedProfileData', request),
    syncWebviewTabPartitions: (request: {
      entries: Array<{ tabId: string; profileId: string; spacePath?: string | null; incognito?: boolean }>;
      knownSpacePaths?: string[];
    }) => ipcRenderer.invoke('lastbrowser:browser:syncWebviewTabPartitions', request)
  },
  vault: {
    status: () => ipcRenderer.invoke('lastbrowser:vault:status'),
    seal: (request: unknown) => ipcRenderer.invoke('lastbrowser:vault:seal', request),
    unsealToCoreOnly: (request: unknown) => ipcRenderer.invoke('lastbrowser:vault:unseal_to_core_only', request),
    useProviderKey: (request: unknown) => ipcRenderer.invoke('lastbrowser:vault:use_provider_key', request),
    sealProviderKey: (request: unknown) => ipcRenderer.invoke('lastbrowser:vault:seal_provider_key', request),
    migrationStatus: () => ipcRenderer.invoke('lastbrowser:vault:migration_status')
    // get_raw_key intentionally omitted — forbidden capability
  },
  sidekick: {
    onboardingStatus: () => ipcRenderer.invoke('lastbrowser:sidekick:onboardingStatus'),
    detectExistingInstall: () => ipcRenderer.invoke('lastbrowser:sidekick:detectExistingInstall'),
    migrateStandalone: (request: { source_home: string; items: { spaces: boolean; supermemory: boolean; profiles: boolean } }) =>
      ipcRenderer.invoke('lastbrowser:sidekick:migrateStandalone', request),
    applyCloudSetup: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:applyCloudSetup', request),
    setDefaultModel: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:setDefaultModel', request),
    getFallbackModel: () => ipcRenderer.invoke('lastbrowser:sidekick:getFallbackModel'),
    setFallbackModel: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:setFallbackModel', request),
    completeCloudSetup: () => ipcRenderer.invoke('lastbrowser:sidekick:completeCloudSetup'),
    startOAuth: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:startOAuth', request),
    pollOAuth: (flowId: string) => ipcRenderer.invoke('lastbrowser:sidekick:pollOAuth', flowId),
    cancelOAuth: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:cancelOAuth', request),
    requestWebui: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:requestWebui', request),
    listSessions: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listSessions', request),
    listSpaces: () => ipcRenderer.invoke('lastbrowser:sidekick:listSpaces'),
    createSession: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createSession', request),
    getSession: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getSession', request),
    renameSession: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:renameSession', request),
    deleteSession: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteSession', request),
    duplicateSession: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:duplicateSession', request),
    getDraft: (sessionId: string) => ipcRenderer.invoke('lastbrowser:sidekick:getDraft', sessionId),
    saveDraft: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:saveDraft', request),
    startChat: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:startChat', request),
    chatMode: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:chatMode', request),
    grill: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:grill', request),
    goalMigration: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:goalMigration', request),
    modelPolicy: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:modelPolicy', request),
    controlChat: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:controlChat', request),
    goalCommand: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:goalCommand', request),
    childHistory: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:childHistory', request),
    getStreamStatus: (streamId: string) => ipcRenderer.invoke('lastbrowser:sidekick:getStreamStatus', streamId),
    subscribeChatStream: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:subscribeChatStream', request),
    unsubscribeChatStream: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:unsubscribeChatStream', request),
    onChatStreamEvent: (listener: (payload: unknown) => void) => {
      const wrapped = (_event: unknown, payload: unknown) => listener(payload);
      ipcRenderer.on('lastbrowser:sidekick:chatStreamEvent', wrapped);
      return () => ipcRenderer.removeListener('lastbrowser:sidekick:chatStreamEvent', wrapped);
    },
    cancelStream: (streamId: string) => ipcRenderer.invoke('lastbrowser:sidekick:cancelStream', streamId),
    listWorkspace: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listWorkspace', request),
    readWorkspaceFile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:readWorkspaceFile', request),
    createWorkspaceFile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createWorkspaceFile', request),
    saveWorkspaceFile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:saveWorkspaceFile', request),
    renameWorkspaceEntry: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:renameWorkspaceEntry', request),
    createWorkspaceDirectory: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createWorkspaceDirectory', request),
    deleteWorkspaceEntry: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteWorkspaceEntry', request),
    addSpace: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:addSpace', request),
    removeSpace: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:removeSpace', request),
    renameSpace: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:renameSpace', request),
    reorderSpaces: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:reorderSpaces', request),
    listCrons: () => ipcRenderer.invoke('lastbrowser:sidekick:listCrons'),
    createCron: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createCron', request),
    updateCron: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:updateCron', request),
    deleteCron: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteCron', request),
    runCron: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:runCron', request),
    pauseCron: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:pauseCron', request),
    resumeCron: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:resumeCron', request),
    getKanbanBoard: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getKanbanBoard', request),
    createKanbanTask: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createKanbanTask', request),
    updateKanbanTask: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:updateKanbanTask', request),
    runDispatchOnce: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:runDispatchOnce', request),
    getActiveDispatches: () => ipcRenderer.invoke('lastbrowser:sidekick:getActiveDispatches'),
    listSkills: () => ipcRenderer.invoke('lastbrowser:sidekick:listSkills'),
    getSkillContent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getSkillContent', request),
    saveSkill: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:saveSkill', request),
    deleteSkill: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteSkill', request),
    listAgents: () => ipcRenderer.invoke('lastbrowser:sidekick:listAgents'),
    getActivatedAgents: () => ipcRenderer.invoke('lastbrowser:sidekick:getActivatedAgents'),
    getCurrentAgent: () => ipcRenderer.invoke('lastbrowser:sidekick:getCurrentAgent'),
    setCurrentAgent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:setCurrentAgent', request),
    getAgentSplashStatus: () => ipcRenderer.invoke('lastbrowser:sidekick:getAgentSplashStatus'),
    completeAgentSplash: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:completeAgentSplash', request),
    answerAgentSplashQuestion: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:answerAgentSplashQuestion', request),
    getAgentStats: () => ipcRenderer.invoke('lastbrowser:sidekick:getAgentStats'),
    getAgentActivities: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getAgentActivities', request),
    getAgentProfiles: () => ipcRenderer.invoke('lastbrowser:sidekick:getAgentProfiles'),
    getAgentWorkspaces: () => ipcRenderer.invoke('lastbrowser:sidekick:getAgentWorkspaces'),
    getAgent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getAgent', request),
    getAgentMemory: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getAgentMemory', request),
    getAgentSoul: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getAgentSoul', request),
    saveAgentProfile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:saveAgentProfile', request),
    activateAgent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:activateAgent', request),
    listAgentSessions: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listAgentSessions', request),
    getAgentSession: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getAgentSession', request),
    startAgentChat: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:startAgentChat', request),
    listAgentWorkspace: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listAgentWorkspace', request),
    startAgentWorkspaceProcess: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:startAgentWorkspaceProcess', request),
    sendAgentWorkspaceCommand: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:sendAgentWorkspaceCommand', request),
    stopAgentWorkspace: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:stopAgentWorkspace', request),
    createAgent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createAgent', request),
    updateAgent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:updateAgent', request),
    deleteAgent: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteAgent', request),
    startAgentWorkspaceStream: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:startAgentWorkspaceStream', request),
    stopAgentWorkspaceStream: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:stopAgentWorkspaceStream', request),
    onAgentWorkspaceEvent: (callback: (event: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
      ipcRenderer.on('lastbrowser:sidekick:agentWorkspaceEvent', listener);
      return () => ipcRenderer.removeListener('lastbrowser:sidekick:agentWorkspaceEvent', listener);
    },
    listProfiles: () => ipcRenderer.invoke('lastbrowser:sidekick:listProfiles'),
    switchProfile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:switchProfile', request),
    createProfile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createProfile', request),
    deleteProfile: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteProfile', request),
    getMemory: (request?: { profile?: string; workspacePath?: string }) => ipcRenderer.invoke('lastbrowser:sidekick:getMemory', request),
    getMemoryPolicy: (request?: { profile?: string }) => ipcRenderer.invoke('lastbrowser:sidekick:getMemoryPolicy', request),
    scopedAgentOperation: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:scopedAgentOperation', request),
    setMemoryPolicy: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:setMemoryPolicy', request),
    writeMemory: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:writeMemory', request),
    getSupermemoryStatus: (request?: { profile?: string }) => ipcRenderer.invoke('lastbrowser:sidekick:getSupermemoryStatus', request),
    listSupermemoryDocuments: (request?: { profile?: string }) => ipcRenderer.invoke('lastbrowser:sidekick:listSupermemoryDocuments', request),
    getSupermemoryDocument: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getSupermemoryDocument', request),
    searchSupermemory: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:searchSupermemory', request),
    addSupermemoryDocument: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:addSupermemoryDocument', request),
    forgetSupermemoryDocument: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:forgetSupermemoryDocument', request),
    reindexSupermemory: () => ipcRenderer.invoke('lastbrowser:sidekick:reindexSupermemory'),
    dumpSupermemory: () => ipcRenderer.invoke('lastbrowser:sidekick:dumpSupermemory'),
    hybridMemorySearch: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:hybridMemorySearch', request),
    getInsights: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getInsights', request),
    getWikiStatus: () => ipcRenderer.invoke('lastbrowser:sidekick:getWikiStatus'),
    getLogs: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getLogs', request),
    listAppstore: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listAppstore', request),
    getAppstoreUpdates: () => ipcRenderer.invoke('lastbrowser:sidekick:getAppstoreUpdates'),
    getAppstoreSdk: () => ipcRenderer.invoke('lastbrowser:sidekick:getAppstoreSdk'),
    installAppstoreApp: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:installAppstoreApp', request),
    uninstallAppstoreApp: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:uninstallAppstoreApp', request),
    updateAllAppstore: () => ipcRenderer.invoke('lastbrowser:sidekick:updateAllAppstore'),
    submitAppstoreApp: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:submitAppstoreApp', request),
    getSettings: (request?: { profile?: string }) => ipcRenderer.invoke('lastbrowser:sidekick:getSettings', request),
    getAccessAuthStartupPolicy: (requestId: number) => ipcRenderer.invoke('lastbrowser:sidekick:getAccessAuthStartupPolicy', requestId) as Promise<{
      policy: 'disabled' | 'enabled' | 'unknown';
      requestId: number;
      scopeId: string;
    }>,
    getAccessAuthStatus: () => ipcRenderer.invoke('lastbrowser:sidekick:getAccessAuthStatus'),
    loginAccessPassword: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:loginAccessPassword', request),
    lockAccessWindows: () => ipcRenderer.invoke('lastbrowser:sidekick:lockAccessWindows'),
    onAccessAuthLocked: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('lastbrowser:access-auth-locked', listener);
      return () => ipcRenderer.removeListener('lastbrowser:access-auth-locked', listener);
    },
    saveSettings: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:saveSettings', request),
    notifyChatCompleted: (enabled: boolean) => ipcRenderer.invoke('lastbrowser:notifications:chatCompleted', enabled),
    listGmailAccounts: () => ipcRenderer.invoke('lastbrowser:sidekick:listGmailAccounts'),
    listGmailMessages: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listGmailMessages', request),
    readGmailMessage: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:readGmailMessage', request),
    searchGmailMessages: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:searchGmailMessages', request),
    listGmailFolders: () => ipcRenderer.invoke('lastbrowser:sidekick:listGmailFolders'),
    summarizeGmailThread: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:summarizeGmailThread', request),
    draftGmailReply: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:draftGmailReply', request),
    getRelatedGmailMessages: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getRelatedGmailMessages', request),
    sendGmailMessage: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:sendGmailMessage', request),
    deleteGmailMessage: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:deleteGmailMessage', request),
    moveGmailMessage: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:moveGmailMessage', request),
    createGmailTask: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:createGmailTask', request),
    getDiscordGuild: () => ipcRenderer.invoke('lastbrowser:sidekick:getDiscordGuild'),
    listDiscordChannels: () => ipcRenderer.invoke('lastbrowser:sidekick:listDiscordChannels'),
    listDiscordRoles: () => ipcRenderer.invoke('lastbrowser:sidekick:listDiscordRoles'),
    getDiscordStats: () => ipcRenderer.invoke('lastbrowser:sidekick:getDiscordStats'),
    getDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:getDiscordMember', request),
    getDiscordBotInfo: () => ipcRenderer.invoke('lastbrowser:sidekick:getDiscordBotInfo'),
    getDiscordWarns: () => ipcRenderer.invoke('lastbrowser:sidekick:getDiscordWarns'),
    listDiscordChannelsTree: () => ipcRenderer.invoke('lastbrowser:sidekick:listDiscordChannelsTree'),
    listDiscordMembers: (request?: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listDiscordMembers', request),
    listDiscordMessages: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:listDiscordMessages', request),
    sendDiscordMessage: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:sendDiscordMessage', request),
    warnDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:warnDiscordMember', request),
    timeoutDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:timeoutDiscordMember', request),
    kickDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:kickDiscordMember', request),
    banDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:banDiscordMember', request),
    purgeDiscordChannel: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:purgeDiscordChannel', request),
    untimeoutDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:untimeoutDiscordMember', request),
    unbanDiscordMember: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:unbanDiscordMember', request),
    configureDiscord: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:configureDiscord', request),
    sendMessage: (request: unknown) => ipcRenderer.invoke('lastbrowser:sidekick:sendMessage', request)
  },
  terminal: {
    start: (request: string | { cwd?: string; mode?: 'shell' | 'tui' | 'codex'; cols?: number; rows?: number }) =>
      ipcRenderer.invoke('lastbrowser:terminal:start', request),
    write: (request: { id: string; data: string }) => ipcRenderer.invoke('lastbrowser:terminal:write', request),
    resize: (request: { id: string; cols: number; rows: number }) =>
      ipcRenderer.invoke('lastbrowser:terminal:resize', request),
    close: (id: string) => ipcRenderer.invoke('lastbrowser:terminal:close', id),
    list: () => ipcRenderer.invoke('lastbrowser:terminal:list'),
    onData: (callback: (event: { id: string; data?: string; exitCode?: number }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: { id: string; data?: string; exitCode?: number }) => callback(payload);
      ipcRenderer.on('lastbrowser:terminal:data', listener);
      return () => ipcRenderer.removeListener('lastbrowser:terminal:data', listener);
    }
  },
  gateway: {
    status: () => ipcRenderer.invoke('lastbrowser:gateway:status'),
    start: () => ipcRenderer.invoke('lastbrowser:gateway:start'),
    stop: () => ipcRenderer.invoke('lastbrowser:gateway:stop'),
    restart: () => ipcRenderer.invoke('lastbrowser:gateway:restart'),
    platforms: () => ipcRenderer.invoke('lastbrowser:gateway:platforms')
  },
  doctor: {
    run: (options?: { fix?: boolean }) => ipcRenderer.invoke('lastbrowser:doctor:run', options)
  },
  tabIntelligence: {
    synthesizeContext: (options?: unknown) => ipcRenderer.invoke('lastbrowser:tabs:synthesizeContext', options),
    extractActive: (maxChars?: number) => ipcRenderer.invoke('lastbrowser:tabs:extractActive', maxChars)
  },
  updates: {
    status: () => ipcRenderer.invoke('lastbrowser:updates:status'),
    preferences: () => ipcRenderer.invoke('lastbrowser:updates:preferences'),
    check: () => ipcRenderer.invoke('lastbrowser:updates:check'),
    download: () => ipcRenderer.invoke('lastbrowser:updates:download'),
    install: () => ipcRenderer.invoke('lastbrowser:updates:install'),
    whatsNewCandidate: () => ipcRenderer.invoke('lastbrowser:updates:whats-new-candidate'),
    acknowledgeWhatsNew: (version: string) => ipcRenderer.invoke('lastbrowser:updates:whats-new-acknowledge', version),
    setAutoCheckEnabled: (enabled: boolean) => ipcRenderer.invoke('lastbrowser:updates:set-auto-check-enabled', enabled),
    setChannel: (channel: 'stable' | 'beta') => ipcRenderer.invoke('lastbrowser:updates:set-channel', channel),
    onStatus: (callback: (status: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: unknown) => callback(status);
      ipcRenderer.on('lastbrowser:updates:status', listener);
      return () => ipcRenderer.removeListener('lastbrowser:updates:status', listener);
    }
  },
  adblock: {
    status: () => ipcRenderer.invoke('lastbrowser:adblock:status'),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('lastbrowser:adblock:setEnabled', enabled)
  },
  downloads: {
    onStarted: (listener: (entry: unknown) => void) => {
      const wrapped = (_event: unknown, entry: unknown) => listener(entry);
      ipcRenderer.on('lastbrowser:downloads:started', wrapped);
      return () => ipcRenderer.removeListener('lastbrowser:downloads:started', wrapped);
    },
    list: () => ipcRenderer.invoke('lastbrowser:downloads:list'),
    cancel: (id: string) => ipcRenderer.invoke('lastbrowser:downloads:cancel', id),
    clear: (id?: string) => ipcRenderer.invoke('lastbrowser:downloads:clear', id),
    onChanged: (listener: (entries: unknown) => void) => {
      const wrapped = (_event: unknown, entries: unknown) => listener(entries);
      ipcRenderer.on('lastbrowser:downloads:changed', wrapped);
      return () => ipcRenderer.removeListener('lastbrowser:downloads:changed', wrapped);
    }
  },
  permissions: {
    trustedOrigins: () => ipcRenderer.invoke('lastbrowser:permissions:trustedOrigins'),
    trust: (origin: string) => ipcRenderer.invoke('lastbrowser:permissions:trust', origin),
    revoke: (origin: string) => ipcRenderer.invoke('lastbrowser:permissions:revoke', origin),
    decide: (request: { permission: string; origin: string }) =>
      ipcRenderer.invoke('lastbrowser:permissions:decide', request)
  },
  sidekickUpdate: {
    status: () => ipcRenderer.invoke('lastbrowser:sidekick-update:status'),
    check: () => ipcRenderer.invoke('lastbrowser:sidekick-update:check'),
    apply: () => ipcRenderer.invoke('lastbrowser:sidekick-update:apply')
  },
  auth: {
    openConnectWindow: (url: string) => ipcRenderer.invoke('lastbrowser:auth:openConnectWindow', url)
  },
  extensions: {
    list: () => ipcRenderer.invoke('lastbrowser:extensions:list'),
    presets: () => ipcRenderer.invoke('lastbrowser:extensions:presets'),
    installUnpacked: (dirPath: string) => ipcRenderer.invoke('lastbrowser:extensions:installUnpacked', dirPath),
    installCws: (idOrUrl: string) => ipcRenderer.invoke('lastbrowser:extensions:installCws', idOrUrl),
    toggle: (request: { id: string; enabled: boolean }) => ipcRenderer.invoke('lastbrowser:extensions:toggle', request),
    toggleIncognito: (request: { id: string; allow: boolean }) => ipcRenderer.invoke('lastbrowser:extensions:toggleIncognito', request),
    remove: (id: string) => ipcRenderer.invoke('lastbrowser:extensions:remove', id),
    chooseDir: () => ipcRenderer.invoke('lastbrowser:extensions:chooseDir')
  },
  window: {
    minimize: () => ipcRenderer.invoke('lastbrowser:window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('lastbrowser:window:toggleMaximize'),
    close: () => ipcRenderer.invoke('lastbrowser:window:close'),
    isMaximized: () => ipcRenderer.invoke('lastbrowser:window:isMaximized'),
    unmaximize: () => ipcRenderer.invoke('lastbrowser:window:unmaximize'),
    setPosition: (x: number, y: number) => ipcRenderer.invoke('lastbrowser:window:setPosition', { x, y }),
    getBounds: () => ipcRenderer.invoke('lastbrowser:window:getBounds'),
    isFullScreen: () => ipcRenderer.invoke('lastbrowser:window:isFullScreen'),
    setFullScreen: (flag: boolean) => ipcRenderer.invoke('lastbrowser:window:setFullScreen', flag),
    toggleFullScreen: () => ipcRenderer.invoke('lastbrowser:window:toggleFullScreen'),
    onMaximizeChange: (callback: (maximized: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized);
      ipcRenderer.on('lastbrowser:window:maximizeChanged', listener);
      return () => ipcRenderer.removeListener('lastbrowser:window:maximizeChanged', listener);
    },
    onFullScreenChange: (callback: (fullscreen: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, fullscreen: boolean) => callback(fullscreen);
      ipcRenderer.on('lastbrowser:window:fullScreenChanged', listener);
      return () => ipcRenderer.removeListener('lastbrowser:window:fullScreenChanged', listener);
    },
    detachTab: (payload: { tab: unknown; guestWebContentsId: number; screenX: number; screenY: number; spacePath?: string }) =>
      ipcRenderer.invoke('lastbrowser:window:detachTab', payload),
    getStartupState: async () => {
      const startup = await ipcRenderer.invoke('lastbrowser:window:getStartupState') as {
        isDetachedWindow: boolean;
        transfer: { transferId: string; tab: unknown; spacePath?: string } | null;
        launchIcon: 'sidekick-01' | 'sidekick-02' | 'sidekick-03' | 'sidekick-04' | 'sidekick-05' | 'sidekick-06';
      };
      return startup;
    },
    ackDetachedTab: (transferId: string, tabId: string, guestWebContentsId: number) => ipcRenderer.invoke('lastbrowser:window:ackDetachedTab', transferId, tabId, guestWebContentsId) as Promise<boolean>,
    getDisplays: () => ipcRenderer.invoke('lastbrowser:window:getDisplays'),
    onInitDetachedTab: (callback: (payload: { tab: unknown; spacePath?: string }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, data: { tab: unknown; spacePath?: string }) => callback(data);
      ipcRenderer.on('lastbrowser:browser:initDetachedTab', listener);
      return () => ipcRenderer.removeListener('lastbrowser:browser:initDetachedTab', listener);
    }
  },
  cdp: {
    getPreference: () => ipcRenderer.invoke('lastbrowser:cdp:getPreference') as Promise<{ enabled: boolean; active: boolean }> ,
    savePreference: (value: { enabled: boolean }) => ipcRenderer.invoke('lastbrowser:cdp:savePreference', value) as Promise<{ ok: boolean; enabled?: boolean; active?: boolean; restartRequired?: boolean; error?: string }>,
    restart: () => ipcRenderer.invoke('lastbrowser:cdp:restart') as Promise<{ ok: boolean }>,
    status: () => ipcRenderer.invoke('lastbrowser:cdp:status'),
    execute: (request: unknown) => ipcRenderer.invoke('lastbrowser:cdp:execute', request)
  },
  mcp: {
    listServers: () => ipcRenderer.invoke('lastbrowser:mcp:listServers'),
    saveServers: (config: unknown) => ipcRenderer.invoke('lastbrowser:mcp:saveServers', config),
    listTools: () => ipcRenderer.invoke('lastbrowser:mcp:listTools'),
    callTool: (request: { server: string; tool: string; arguments?: unknown }) =>
      ipcRenderer.invoke('lastbrowser:mcp:callTool', request)
  }
});
