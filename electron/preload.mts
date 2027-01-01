import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpcRendererEvent } from 'electron';

/** IPC payloads are structured-cloned JSON-ish values; the main process owns their shapes. */
type Payload = unknown;
type Unsubscribe = () => void;

function subscribe(channel: string, handler: (payload: Payload) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: Payload): void => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('nimbusBridge', {
  platform: process.platform,

  // Bootstrap & state
  getLiveRuns: () => ipcRenderer.invoke('nimbus:live:get'),
  getBootstrap: () => ipcRenderer.invoke('nimbus:bootstrap'),
  updateSettings: (patch: Payload) => ipcRenderer.invoke('nimbus:settings:update', patch),
  setActive: (projectId: string | undefined, threadId: string | undefined) => ipcRenderer.invoke('nimbus:active:set', { projectId, threadId }),

  // Projects & Threads (workspace-free)
  createProject: (payload: Payload) => ipcRenderer.invoke('nimbus:project:create', payload),
  addBotFromTemplate: (templateId: string) => ipcRenderer.invoke('nimbus:library:add', { templateId }),
  addBotTeam: (teamId: string) => ipcRenderer.invoke('nimbus:library:addTeam', { teamId }),
  addBotFromCard: (card: unknown) => ipcRenderer.invoke('nimbus:library:addFromCard', card),
  remoteStatus: () => ipcRenderer.invoke('nimbus:remote:status'),
  remoteFaces: (faces: unknown) => ipcRenderer.invoke('nimbus:remote:faces', faces),
  remoteTelegram: (input: { token?: string; off?: boolean }) => ipcRenderer.invoke('nimbus:remote:telegram', input),
  remoteImessage: (input: { on: boolean }) => ipcRenderer.invoke('nimbus:remote:imessage', input),
  remoteWifi: (input: { on?: boolean; rotate?: boolean }) => ipcRenderer.invoke('nimbus:remote:wifi', input),
  remoteVoice: (input: { apiKey?: string; off?: boolean }) => ipcRenderer.invoke('nimbus:remote:voice', input),
  openSignIn: (threadId: string, messageId: string) => ipcRenderer.invoke('nimbus:sign-in:open', threadId, messageId),
  reconnectMailRoutine: (id: string) => ipcRenderer.invoke('nimbus:routines:reconnectMail', id),
  listReports: () => ipcRenderer.invoke('nimbus:reports:list'),
  getReport: (id: string, revision?: number) => ipcRenderer.invoke('nimbus:reports:get', id, revision),
  linkReportRoutine: (id: string, routineId: string | null) => ipcRenderer.invoke('nimbus:reports:linkRoutine', id, routineId),
  publishReportRevision: (id: string) => ipcRenderer.invoke('nimbus:reports:publishRevision', id),
  openReportInBrowser: (id: string) => ipcRenderer.invoke('nimbus:reports:openInBrowser', id),
  saveReport: (id: string, format: 'html' | 'pdf') => ipcRenderer.invoke('nimbus:reports:save', { id, format }),
  showReportFile: (filePath: string) => ipcRenderer.invoke('nimbus:reports:showInFolder', filePath),
  removeReport: (id: string) => ipcRenderer.invoke('nimbus:reports:remove', id),
  shareReport: (id: string) => ipcRenderer.invoke('nimbus:reports:share', id),
  unshareReport: (id: string) => ipcRenderer.invoke('nimbus:reports:unshare', id),
  setAppsForBots: (request: Payload) => ipcRenderer.invoke('nimbus:bots:setApps', request),
  updateProject: (projectId: string, patch: Payload) => ipcRenderer.invoke('nimbus:project:update', { projectId, patch }),
  deleteProject: (projectId: string) => ipcRenderer.invoke('nimbus:project:delete', projectId),
  createThread: (projectId: string, title?: string) => ipcRenderer.invoke('nimbus:thread:create', { projectId, title }),
  getPrimaryThread: (projectId: string) => ipcRenderer.invoke('nimbus:thread:primary', projectId),
  startNewTopic: (projectId: string, topicTitle?: string) => ipcRenderer.invoke('nimbus:thread:newTopic', { projectId, topicTitle }),
  compactThread: (threadId: string) => ipcRenderer.invoke('nimbus:thread:compact', threadId),
  renameTeam: (threadId: string, name: string) => ipcRenderer.invoke('nimbus:team:rename', threadId, name),
  listBotTopics: (projectId: string) => ipcRenderer.invoke('nimbus:topics:list', projectId),
  listBotMemories: (projectId: string) => ipcRenderer.invoke('nimbus:memoryBank:list', projectId),
  addBotMemory: (projectId: string, text: string, opts?: { inclusion?: 'essential' | 'searchable'; site?: string | null }) =>
    ipcRenderer.invoke('nimbus:memoryBank:add', { projectId, text, ...(opts ?? {}) }),
  updateBotMemory: (projectId: string, memoryId: string, patch: Payload) =>
    ipcRenderer.invoke('nimbus:memoryBank:update', { projectId, memoryId, patch }),
  setBotMemoryInclusion: (projectId: string, memoryId: string, inclusion: 'essential' | 'searchable', expectedRevision?: number) =>
    ipcRenderer.invoke('nimbus:memoryBank:setInclusion', { projectId, memoryId, inclusion, expectedRevision }),
  deleteBotMemory: (projectId: string, memoryId: string) =>
    ipcRenderer.invoke('nimbus:memoryBank:delete', { projectId, memoryId }),
  clearBotMemories: (projectId: string) => ipcRenderer.invoke('nimbus:memoryBank:clear', projectId),
  searchBotMemories: (projectId: string, query: string) => ipcRenderer.invoke('nimbus:memoryBank:search', { projectId, query }),
  runMemoryReview: (projectId: string) => ipcRenderer.invoke('nimbus:memoryBank:review', projectId),
  deleteThread: (threadId: string) => ipcRenderer.invoke('nimbus:thread:delete', threadId),
  setThreadUnread: (threadId: string, unread: boolean, seenReplyId?: string) =>
    ipcRenderer.invoke('nimbus:thread:unread', threadId, unread, seenReplyId),
  forkThread: (threadId: string, messageId: string) => ipcRenderer.invoke('nimbus:thread:fork', threadId, messageId),

  // Agent Orchestrator & Routines
  runPrompt: (payload: Payload) => ipcRenderer.invoke('nimbus:orchestrator:run', payload),
  cancelRun: (threadId?: string) => ipcRenderer.invoke('nimbus:orchestrator:cancel', threadId),
  reactToMessage: (threadId: string, messageId: string, reaction: string | null) => ipcRenderer.invoke('nimbus:message:react', threadId, messageId, reaction),
  undoMessageRewrite: (threadId: string, messageId: string) => ipcRenderer.invoke('nimbus:message:undoRewrite', threadId, messageId),
  createRoutine: (payload: Payload) => ipcRenderer.invoke('nimbus:routines:create', payload),
  updateRoutine: (id: string, patch: Payload) => ipcRenderer.invoke('nimbus:routines:update', { id, patch }),
  removeRoutine: (id: string) => ipcRenderer.invoke('nimbus:routines:remove', id),
  runRoutine: (id: string) => ipcRenderer.invoke('nimbus:routines:run', id),
  testRoutine: (id: string, sample?: string) => ipcRenderer.invoke('nimbus:routines:test', id, sample),
  watchPullRequest: (payload: Payload) => ipcRenderer.invoke('nimbus:pr-watch:create', payload),
  getBackgroundRunner: () => ipcRenderer.invoke('nimbus:runner:status'),
  getApprovalGate: () => ipcRenderer.invoke('nimbus:approvalGate:status'),
  setApprovalGate: (enabled: boolean) => ipcRenderer.invoke('nimbus:approvalGate:set', enabled),
  setBackgroundRunner: (enabled: boolean) => ipcRenderer.invoke('nimbus:runner:set', enabled),
  listSkills: () => ipcRenderer.invoke('nimbus:skills:list'),
  listSkillsDetailed: () => ipcRenderer.invoke('nimbus:skills:listDetailed'),
  listSkillVersions: (name: string) => ipcRenderer.invoke('nimbus:skills:versions', name),
  rollbackSkill: (name: string, versionId: string) => ipcRenderer.invoke('nimbus:skills:rollback', { name, versionId }),
  listSkillRuns: (name: string) => ipcRenderer.invoke('nimbus:skills:runs', name),
  proposeSkillFix: (payload: { skillName: string; threadId: string }) => ipcRenderer.invoke('nimbus:skills:proposeFix', payload),
  saveSkill: (skill: Payload) => ipcRenderer.invoke('nimbus:skills:save', skill),
  removeSkill: (name: string) => ipcRenderer.invoke('nimbus:skills:remove', name),
  captureSkill: (threadId: string, hint?: string) => ipcRenderer.invoke('nimbus:skills:capture', { threadId, hint }),
  promoteSkill: (payload: Payload) => ipcRenderer.invoke('nimbus:skills:promote', payload),
  decideRoutineSuggestion: (payload: Payload) => ipcRenderer.invoke('nimbus:routines:suggestion', payload),
  getTeachPermissions: () => ipcRenderer.invoke('nimbus:teach:permissions'),
  getTeachStatus: () => ipcRenderer.invoke('nimbus:teach:status'),
  startTeach: (opts?: { title?: string; micEnabled?: boolean; lowFpsEnabled?: boolean }) =>
    ipcRenderer.invoke('nimbus:teach:start', opts ?? {}),
  teachPauseToggle: () => ipcRenderer.invoke('nimbus:teach:pauseToggle'),
  teachAttachAudio: (payload: { segments: Array<{ tStart: number; tEnd: number; audioBase64: string; mimeType?: string }> }) =>
    ipcRenderer.invoke('nimbus:teach:attachAudio', payload),
  teachStop: (opts?: { transcript?: unknown; fromHud?: boolean }) => ipcRenderer.invoke('nimbus:teach:stop', opts ?? {}),
  teachCancel: () => ipcRenderer.invoke('nimbus:teach:cancel'),
  saveTaughtSkill: (payload: { draft: unknown; deleteRaw?: boolean; note?: string }) =>
    ipcRenderer.invoke('nimbus:teach:save', payload),
  getTeachFrame: (payload: { sessionId?: string; skillName?: string; filename: string }) =>
    ipcRenderer.invoke('nimbus:teach:frame', payload),
  getRecorderStatus: () => ipcRenderer.invoke('nimbus:recorder:status'),
  startRecording: (title?: string) => ipcRenderer.invoke('nimbus:recorder:start', title),
  stopRecording: (opts?: { title?: string; description?: string; save?: boolean }) => ipcRenderer.invoke('nimbus:recorder:stop', opts ?? {}),
  cancelRecording: () => ipcRenderer.invoke('nimbus:recorder:cancel'),
  draftSkillFromThread: (threadId: string, opts?: { title?: string; save?: boolean }) =>
    ipcRenderer.invoke('nimbus:recorder:draftFromThread', { threadId, ...(opts ?? {}) }),

  // Hand-offs between bots
  listHandoffs: () => ipcRenderer.invoke('nimbus:handoffs:list'),
  checkWorkspace: (opts?: { throughAntigravity?: boolean; projectId?: string }) => ipcRenderer.invoke('nimbus:workspace:check', opts ?? {}),
  getHandoffSettings: () => ipcRenderer.invoke('nimbus:handoffs:getSettings'),
  setHandoffSettings: (patch: Payload) => ipcRenderer.invoke('nimbus:handoffs:setSettings', patch),
  listJobs: () => ipcRenderer.invoke('nimbus:jobs:list'),
  getRoadmap: (projectId: string) => ipcRenderer.invoke('nimbus:roadmap:get', projectId),
  setRoadmap: (projectId: string, roadmap: Payload, expectedHash: string) =>
    ipcRenderer.invoke('nimbus:roadmap:set', { projectId, roadmap, expectedHash }),
  getStanding: () => ipcRenderer.invoke('nimbus:standing:get'),
  setStanding: (bot: string, kind: string, perDay: number) => ipcRenderer.invoke('nimbus:standing:set', bot, kind, perDay),
  getAutonomous: () => ipcRenderer.invoke('nimbus:autonomous:get'),
  setAutonomous: (enabled: boolean, opts?: { keepRunning?: boolean }) => ipcRenderer.invoke('nimbus:autonomous:set', enabled, opts),
  // Memory: omit projectId for the shared "about me" memory
  getMemory: (projectId?: string) => ipcRenderer.invoke('nimbus:memory:get', projectId ?? null),
  setMemory: (text: string, expectedHash: string, projectId?: string) => ipcRenderer.invoke('nimbus:memory:set', { projectId: projectId ?? null, text, expectedHash }),
  // Initiative offers ("Want me to…?")
  listOffers: () => ipcRenderer.invoke('nimbus:offers:list'),
  acceptOffer: (id: string) => ipcRenderer.invoke('nimbus:offers:accept', id),
  dismissOffer: (id: string) => ipcRenderer.invoke('nimbus:offers:dismiss', id),
  getFollowUps: () => ipcRenderer.invoke('nimbus:followups:get'),
  setFollowUps: (on: boolean) => ipcRenderer.invoke('nimbus:followups:set', on),
  removeFollowUp: (id: string) => ipcRenderer.invoke('nimbus:followups:remove', id),
  getInitiative: () => ipcRenderer.invoke('nimbus:initiative:get'),
  setInitiative: (patch: Payload) => ipcRenderer.invoke('nimbus:initiative:set', patch),
  scanInitiativeNow: () => ipcRenderer.invoke('nimbus:initiative:scanNow'),
  muteInitiative: (projectId: string, muted: boolean) => ipcRenderer.invoke('nimbus:initiative:mute', { projectId, muted }),

  getConnectorCatalog: () => ipcRenderer.invoke('nimbus:connectors:catalog'),
  connectConnector: (id: string) => ipcRenderer.invoke('nimbus:connectors:connect', id),
  disconnectConnector: (id: string) => ipcRenderer.invoke('nimbus:connectors:disconnect', id),
  signInConnector: (id: string) => ipcRenderer.invoke('nimbus:connectors:signIn', id),
  onConnectorsUpdated: (cb: () => void) => subscribe('nimbus:connectors:updated', cb),

  // MCP Hub
  getMcpSnapshot: () => ipcRenderer.invoke('nimbus:mcp:snapshot'),
  accountBots: () => ipcRenderer.invoke('nimbus:accounts:bots'),
  setAccountBots: (key: string, botIds: string[] | null) => ipcRenderer.invoke('nimbus:accounts:setBots', { key, botIds }),
  vaultList: () => ipcRenderer.invoke('nimbus:vault:list'),
  vaultPut: (draft: unknown) => ipcRenderer.invoke('nimbus:vault:put', draft),
  vaultRemove: (id: string) => ipcRenderer.invoke('nimbus:vault:remove', id),
  vaultImport: (text: string) => ipcRenderer.invoke('nimbus:vault:import', text),
  vaultForm: (input: unknown) => ipcRenderer.invoke('nimbus:vault:form', input),
  googleAccounts: () => ipcRenderer.invoke('nimbus:google:status'),
  addMcpAccount: (serverId: string, account: string) => ipcRenderer.invoke('nimbus:mcp:addAccount', { serverId, account }),
  googleSignIn: (payload: { apps?: string[]; email?: string }) => ipcRenderer.invoke('nimbus:google:signIn', payload),
  googleRemove: (email: string) => ipcRenderer.invoke('nimbus:google:remove', email),
  googleStartOver: () => ipcRenderer.invoke('nimbus:google:startOver'),
  addMcpServer: (config: Payload) => ipcRenderer.invoke('nimbus:mcp:add', config),
  removeMcpServer: (serverId: string) => ipcRenderer.invoke('nimbus:mcp:remove', serverId),
  toggleMcpServer: (serverId: string, enabled: boolean) => ipcRenderer.invoke('nimbus:mcp:toggle', { serverId, enabled }),
  reconnectMcpServer: (serverId: string) => ipcRenderer.invoke('nimbus:mcp:reconnect', serverId),
  signInMcpServer: (serverId: string) => ipcRenderer.invoke('nimbus:mcp:signIn', serverId),
  setMcpServerToken: (serverId: string, token: string) => ipcRenderer.invoke('nimbus:mcp:setToken', { serverId, token }),
  setMcpServerValues: (serverId: string, values: Record<string, string>) => ipcRenderer.invoke('nimbus:mcp:setValues', { serverId, values }),
  cancelMcpSignIn: (serverId: string) => ipcRenderer.invoke('nimbus:mcp:cancelSignIn', serverId),
  signOutMcpServer: (serverId: string) => ipcRenderer.invoke('nimbus:mcp:signOut', serverId),
  chatgptStatus: () => ipcRenderer.invoke('nimbus:chatgpt:status'),
  chatgptSignIn: () => ipcRenderer.invoke('nimbus:chatgpt:signIn'),
  chatgptSignOut: () => ipcRenderer.invoke('nimbus:chatgpt:signOut'),
  chatgptUsage: () => ipcRenderer.invoke('nimbus:chatgpt:usage'),
  callMcpTool: (serverId: string, toolName: string, args?: Record<string, unknown>) =>
    ipcRenderer.invoke('nimbus:mcp:callTool', { serverId, toolName, args }),
  importMcpConfig: (source: Payload) => ipcRenderer.invoke('nimbus:mcp:import', source),
  resolveApproval: (approvalId: string, decision: string) =>
    ipcRenderer.invoke('nimbus:mcp:approve', { approvalId, decision }),

  // Antigravity Pro Account Integration
  getAntigravityStatus: () => ipcRenderer.invoke('nimbus:antigravity:status'),
  registerInAntigravity: () => ipcRenderer.invoke('nimbus:antigravity:registerMcp'),
  setAntigravityMcp: (id: string, connected: boolean) => ipcRenderer.invoke('nimbus:antigravity:setMcp', { id, connected }),
  installAntigravityEngine: () => ipcRenderer.invoke('nimbus:antigravity:installEngine'),
  onEngineInstallProgress: (cb: (payload: Payload) => void) => subscribe('nimbus:antigravity:installProgress', cb),
  switchAntigravityAccount: () => ipcRenderer.invoke('nimbus:antigravity:switchAccount'),
  signOutAntigravity: () => ipcRenderer.invoke('nimbus:antigravity:signOut'),
  onAntigravityAccount: (cb: () => void) => subscribe('nimbus:antigravity:account', cb),
  onAntigravityStatus: (cb: (payload: Payload) => void) => subscribe('nimbus:antigravity:status', cb),
  launchAntigravity: () => ipcRenderer.invoke('nimbus:antigravity:launch'),
  getAntigravityBotStatus: () => ipcRenderer.invoke('nimbus:antigravity:bot:status'),
  resetAntigravityThread: (threadId: string) => ipcRenderer.invoke('nimbus:antigravity:bot:resetThread', threadId),
  getApprovalRules: () => ipcRenderer.invoke('nimbus:antigravity:approvalRules:get'),
  setApprovalRules: (rules: Payload) => ipcRenderer.invoke('nimbus:antigravity:approvalRules:set', rules),
  getDevicePermissions: () => ipcRenderer.invoke('nimbus:devicePermissions:get'),
  setDevicePermissions: (modes: Payload) => ipcRenderer.invoke('nimbus:devicePermissions:set', modes),

  // App Installer, Permissions, Launch-at-Login & Hotkeys (Cmd+I / Ctrl+I)
  getInstallStatus: () => ipcRenderer.invoke('nimbus:install:status'),
  installNativeApp: () => ipcRenderer.invoke('nimbus:install:run'),
  getPermissionsStatus: () => ipcRenderer.invoke('nimbus:permissions:status'),
  openPrivacyPane: (pane: string) => ipcRenderer.invoke('nimbus:permissions:open', pane),
  resetPrivacyPermission: (pane: string) => ipcRenderer.invoke('nimbus:permissions:reset', pane),
  relaunchApp: () => ipcRenderer.invoke('nimbus:app:relaunch'),
  getGatewayToken: () => ipcRenderer.invoke('nimbus:gateway:token'),
  updateHotkeys: (payload: Payload) => ipcRenderer.invoke('nimbus:hotkeys:update', payload),
  setLaunchAtLogin: (enabled: boolean) => ipcRenderer.invoke('nimbus:loginItem:set', enabled),

  // Floating Cloud Mascot & Window Management
  toggleMascot: (visible?: boolean) => ipcRenderer.invoke('nimbus:window:toggleMascot', visible),
  openStudio: () => ipcRenderer.invoke('nimbus:window:openStudio'),
  checkForUpdate: () => ipcRenderer.invoke('nimbus:update:check'),
  installUpdate: () => ipcRenderer.invoke('nimbus:update:install'),
  getUpdateStatus: () => ipcRenderer.invoke('nimbus:update:status'),
  restartToUpdate: () => ipcRenderer.invoke('nimbus:update:restart'),
  onUpdateStatus: (cb: (payload: Payload) => void) => subscribe('nimbus:update:status', cb),
  startDictation: () => ipcRenderer.invoke('nimbus:dictation:start'),
  askMicPermission: () => ipcRenderer.invoke('nimbus:voice:askMic'),
  /** Live dictation: start, stream 16 kHz PCM, then finish for the final transcript (or cancel). */
  voiceStart: () => ipcRenderer.invoke('nimbus:voice:start'),
  voiceAudio: (id: string, pcm: Uint8Array) => ipcRenderer.send('nimbus:voice:audio', id, pcm),
  voiceFinish: (id: string) => ipcRenderer.invoke('nimbus:voice:finish', id),
  voiceCancel: (id: string) => ipcRenderer.invoke('nimbus:voice:cancel', id),
  onVoiceEvent: (cb: (payload: Payload) => void) => subscribe('nimbus:voice:event', cb),
  /** The real path of a dropped or picked file (File.path was removed in Electron 32). */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  keepAttached: (file: string): Promise<string> => ipcRenderer.invoke('nimbus:files:keepAttached', file),
  /** Pick something on screen. 'studio' gets it back; 'bar' opens the ask bar with it. */
  pointAtScreen: (into: 'studio' | 'bar') => ipcRenderer.invoke('nimbus:point', into),
  savePasted: (type: string, bytes: Uint8Array) => ipcRenderer.invoke('nimbus:files:savePasted', type, bytes),
  filePreview: (file: string) => ipcRenderer.invoke('nimbus:files:preview', file),
  fileView: (file: string) => ipcRenderer.invoke('nimbus:files:view', file),
  openFile: (file: string) => ipcRenderer.invoke('nimbus:files:open', file),
  revealFile: (file: string) => ipcRenderer.invoke('nimbus:files:reveal', file),
  saveFile: (file: string) => ipcRenderer.invoke('nimbus:files:save', file),
  imagePreview: (file: string): Promise<string | null> => ipcRenderer.invoke('nimbus:files:imagePreview', file),
  setMascotIgnoreMouse: (ignore: boolean) => ipcRenderer.send('nimbus:mascot:ignoreMouse', ignore),  moveMascotBy: (dx: number, dy: number) => ipcRenderer.send('nimbus:mascot:moveBy', { dx, dy }),
  mascotDragStart: () => ipcRenderer.send('nimbus:mascot:dragStart'),
  mascotDragEnd: (): Promise<{ moved: boolean }> => ipcRenderer.invoke('nimbus:mascot:dragEnd'),
  setMascotCloudRect: (rect: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.send('nimbus:mascot:cloudRect', rect),
  openExternal: (url: string) => ipcRenderer.invoke('nimbus:openExternal', url),
  setTitleBarTheme: (theme: 'light' | 'dark') => ipcRenderer.send('nimbus:titleBar:theme', theme),
  setAppIcon: (icons: { dock: string; tray: string } | null) => ipcRenderer.send('nimbus:appIcon:set', icons),

  // Live Event Streams
  onBootstrapExtras: (cb: (payload: Payload) => void) => subscribe('nimbus:bootstrap:extras', cb),
  // src/lib/nimbusBridge.ts turns these into whole-state updates
  onStatePatch: (cb: (payload: Payload) => void) => subscribe('nimbus:state:patch', cb),
  getWholeState: () => ipcRenderer.invoke('nimbus:state:whole'),
  onMcpStatus: (cb: (payload: Payload) => void) => subscribe('nimbus:mcp:status', cb),
  onMcpDeviceCode: (cb: (payload: Payload) => void) => subscribe('nimbus:mcp:deviceCode', cb),
  onOrchestratorEvent: (cb: (payload: Payload) => void) => subscribe('nimbus:orchestrator:event', cb),
  onMascotState: (cb: (payload: Payload) => void) => subscribe('nimbus:mascot:state', cb),
  onAntigravityUsage: (cb: (payload: Payload) => void) => subscribe('nimbus:antigravity:usage', cb),
  onApprovalRequest: (cb: (payload: Payload) => void) => subscribe('nimbus:approval:request', cb),
  onShortcutPressed: (cb: () => void) => subscribe('nimbus:shortcut:pressed', cb),
  onMascotCommandToggle: (cb: (payload: Payload) => void) => subscribe('nimbus:mascot:toggleHud', cb),
  pasteBack: (text: string) => ipcRenderer.invoke('nimbus:context:pasteBack', text),
  copyText: (text: string) => ipcRenderer.invoke('nimbus:context:copy', text),
  getAwayRecap: () => ipcRenderer.invoke('nimbus:away:get'),
  dismissAwayRecap: () => ipcRenderer.invoke('nimbus:away:dismiss'),
  onAwayRecap: (cb: (payload: Payload) => void) => subscribe('nimbus:away:recap', cb),
  onTeachStatus: (cb: (payload: Payload) => void) => subscribe('nimbus:teach:status', cb),
  onTeachStopRequested: (cb: (payload: Payload) => void) => subscribe('nimbus:teach:stopRequested', cb),
  onTeachDraftReady: (cb: (payload: Payload) => void) => subscribe('nimbus:teach:draftReady', cb),
});
