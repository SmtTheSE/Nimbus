import { contextBridge, ipcRenderer } from 'electron';

function subscribe(channel, handler) {
  const listener = (_event, payload) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('nimbus', {
  platform: process.platform,

  // Bootstrap & state
  getBootstrap: () => ipcRenderer.invoke('nimbus:bootstrap'),
  updateSettings: (patch) => ipcRenderer.invoke('nimbus:settings:update', patch),
  setActive: (projectId, threadId) => ipcRenderer.invoke('nimbus:active:set', { projectId, threadId }),

  // Projects & Threads (workspace-free)
  createProject: (payload) => ipcRenderer.invoke('nimbus:project:create', payload),
  updateProject: (projectId, patch) => ipcRenderer.invoke('nimbus:project:update', { projectId, patch }),
  deleteProject: (projectId) => ipcRenderer.invoke('nimbus:project:delete', projectId),
  createThread: (projectId, title) => ipcRenderer.invoke('nimbus:thread:create', { projectId, title }),
  deleteThread: (threadId) => ipcRenderer.invoke('nimbus:thread:delete', threadId),

  // Agent Orchestrator & Routines
  runPrompt: (payload) => ipcRenderer.invoke('nimbus:orchestrator:run', payload),
  cancelRun: () => ipcRenderer.invoke('nimbus:orchestrator:cancel'),
  createRoutine: (payload) => ipcRenderer.invoke('nimbus:routines:create', payload),
  updateRoutine: (id, patch) => ipcRenderer.invoke('nimbus:routines:update', { id, patch }),
  removeRoutine: (id) => ipcRenderer.invoke('nimbus:routines:remove', id),
  runRoutine: (id) => ipcRenderer.invoke('nimbus:routines:run', id),
  testRoutine: (id) => ipcRenderer.invoke('nimbus:routines:test', id),
  getBackgroundRunner: () => ipcRenderer.invoke('nimbus:runner:status'),
  getApprovalGate: () => ipcRenderer.invoke('nimbus:approvalGate:status'),
  setApprovalGate: (enabled) => ipcRenderer.invoke('nimbus:approvalGate:set', enabled),
  setBackgroundRunner: (enabled) => ipcRenderer.invoke('nimbus:runner:set', enabled),
  listSkills: () => ipcRenderer.invoke('nimbus:skills:list'),
  saveSkill: (skill) => ipcRenderer.invoke('nimbus:skills:save', skill),
  removeSkill: (name) => ipcRenderer.invoke('nimbus:skills:remove', name),
  captureSkill: (threadId, hint) => ipcRenderer.invoke('nimbus:skills:capture', { threadId, hint }),
  promoteSkill: (payload) => ipcRenderer.invoke('nimbus:skills:promote', payload),

  // MCP Hub
  getMcpSnapshot: () => ipcRenderer.invoke('nimbus:mcp:snapshot'),
  addMcpServer: (config) => ipcRenderer.invoke('nimbus:mcp:add', config),
  removeMcpServer: (serverId) => ipcRenderer.invoke('nimbus:mcp:remove', serverId),
  toggleMcpServer: (serverId, enabled) => ipcRenderer.invoke('nimbus:mcp:toggle', { serverId, enabled }),
  reconnectMcpServer: (serverId) => ipcRenderer.invoke('nimbus:mcp:reconnect', serverId),
  callMcpTool: (serverId, toolName, args) =>
    ipcRenderer.invoke('nimbus:mcp:callTool', { serverId, toolName, args }),
  importMcpConfig: (source) => ipcRenderer.invoke('nimbus:mcp:import', source),
  resolveApproval: (approvalId, decision) =>
    ipcRenderer.invoke('nimbus:mcp:approve', { approvalId, decision }),

  // Antigravity Pro Account Integration
  getAntigravityStatus: () => ipcRenderer.invoke('nimbus:antigravity:status'),
  registerInAntigravity: () => ipcRenderer.invoke('nimbus:antigravity:registerMcp'),
  getAntigravityBotStatus: () => ipcRenderer.invoke('nimbus:antigravity:bot:status'),
  resetAntigravityThread: (threadId) => ipcRenderer.invoke('nimbus:antigravity:bot:resetThread', threadId),
  getApprovalRules: () => ipcRenderer.invoke('nimbus:antigravity:approvalRules:get'),
  setApprovalRules: (rules) => ipcRenderer.invoke('nimbus:antigravity:approvalRules:set', rules),

  // App Installer, Permissions, Launch-at-Login & Hotkeys (Cmd+I / Ctrl+I)
  getInstallStatus: () => ipcRenderer.invoke('nimbus:install:status'),
  installNativeApp: () => ipcRenderer.invoke('nimbus:install:run'),
  getPermissionsStatus: () => ipcRenderer.invoke('nimbus:permissions:status'),
  openPrivacyPane: (pane) => ipcRenderer.invoke('nimbus:permissions:open', pane),
  updateHotkeys: (payload) => ipcRenderer.invoke('nimbus:hotkeys:update', payload),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke('nimbus:loginItem:set', enabled),

  // Floating Cloud Mascot & Window Management
  toggleMascot: (visible) => ipcRenderer.invoke('nimbus:window:toggleMascot', visible),
  openStudio: () => ipcRenderer.invoke('nimbus:window:openStudio'),
  setMascotIgnoreMouse: (ignore) => ipcRenderer.send('nimbus:mascot:ignoreMouse', ignore),
  moveMascotBy: (dx, dy) => ipcRenderer.send('nimbus:mascot:moveBy', { dx, dy }),
  openExternal: (url) => ipcRenderer.invoke('nimbus:openExternal', url),

  // Live Event Streams
  onStateUpdate: (cb) => subscribe('nimbus:state:updated', cb),
  onMcpStatus: (cb) => subscribe('nimbus:mcp:status', cb),
  onOrchestratorEvent: (cb) => subscribe('nimbus:orchestrator:event', cb),
  onMascotState: (cb) => subscribe('nimbus:mascot:state', cb),
  onAntigravityUsage: (cb) => subscribe('nimbus:antigravity:usage', cb),
  onApprovalRequest: (cb) => subscribe('nimbus:approval:request', cb),
  onMascotCommandToggle: (cb) => subscribe('nimbus:mascot:toggleHud', cb),
});
