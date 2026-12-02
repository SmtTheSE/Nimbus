export type SafetyMode = 'smart' | 'auto' | 'strict';
export type ProviderId = 'antigravity-pro' | 'xai' | 'anthropic' | 'openai' | 'ollama' | 'local';
export type MascotMood =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'orchestrating'
  | 'approval'
  | 'speaking'
  | 'success'
  | 'error';

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  emoji: string;
  color: string;
  description: string;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
}

export interface Project {
  id: string;
  name: string;
  emoji: string;
  accent: string;
  description: string;
  instructions: string;
  knowledgeNotes: KnowledgeNote[];
  pinnedPaths: string[];
  enabledServerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TraceStep {
  id: string;
  agentId: string;
  agentName: string;
  agentEmoji: string;
  agentColor: string;
  serverId: string;
  toolName: string;
  risk: 'safe' | 'guarded';
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error' | 'denied';
  durationMs: number;
  outputPreview: string;
}

export interface OrchestrationTrace {
  runId: string;
  source: string;
  provider: string;
  model: string;
  startedAt: string;
  agentsUsed: string[];
  steps: TraceStep[];
  screenshots: { filePath: string; dataUrl: string }[];
  qc: {
    status: 'running' | 'verified' | 'warn' | 'error';
    score: number;
    checks: { label: string; ok: boolean; detail: string }[];
    durationMs: number;
  };
}

export interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  orchestration?: OrchestrationTrace | null;
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ThreadMessage[];
}

export interface McpToolInfo {
  name: string;
  fullName: string;
  description?: string;
  serverId: string;
  serverName: string;
  risk: 'safe' | 'guarded';
  inputSchema?: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string; enum?: string[]; default?: unknown }>;
    required?: string[];
  };
}

export interface McpServerStatus {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  builtin?: boolean;
  enabled: boolean;
  command?: string;
  args?: string[];
  url?: string;
  description?: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'disabled' | 'error';
  error?: string | null;
  toolCount: number;
  tools: McpToolInfo[];
}

export interface PendingApproval {
  id: string;
  serverId: string;
  toolName: string;
  args: Record<string, unknown>;
  risk: string;
  agentName: string;
  createdAt: string;
}

export interface McpSnapshot {
  servers: McpServerStatus[];
  totalTools: number;
  pendingApprovals: PendingApproval[];
  exportSnippet: Record<string, unknown>;
}

export interface AntigravityStatus {
  agyInstalled: boolean;
  agyPath: string | null;
  conversationServiceReady: boolean;
  lsAddress: string | null;
  mcpConfigPath: string;
  mcpRegistered: boolean;
  existingServers: string[];
  builtinMcpPath: string;
  ready: boolean;
}

export interface MascotState {
  mood: MascotMood;
  statusText: string;
  activeAgent: AgentProfile;
  activeTool: string | null;
  lastReplyPreview: string;
}

export interface NimbusSettings {
  provider: ProviderId;
  model: string;
  antigravityLsAddress?: string;
  antigravityCsrfToken?: string;
  apiKeys: Record<string, string>;
  ollamaBaseUrl: string;
  safetyMode: SafetyMode;
  mascotVisible: boolean;
  mascotVoice: boolean;
  mascotPersona: string;
  globalShortcut: string;
}

export interface NimbusState {
  settings: NimbusSettings;
  mcpServers: McpServerStatus[];
  projects: Project[];
  threads: Thread[];
  activeProjectId: string;
  activeThreadId: string;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface NimbusBootstrap {
  state: NimbusState;
  mcp: McpSnapshot;
  agents: AgentProfile[];
  modelCatalog: Record<string, ModelOption[]>;
  mascotState: MascotState;
  antigravity: AntigravityStatus;
  platform: string;
}

export interface NimbusBridge {
  platform: string;
  getBootstrap: () => Promise<NimbusBootstrap>;
  updateSettings: (patch: Partial<NimbusSettings>) => Promise<NimbusSettings>;
  setActive: (projectId?: string, threadId?: string) => Promise<NimbusState>;
  createProject: (payload: {
    name: string;
    emoji?: string;
    accent?: string;
    description?: string;
    instructions?: string;
  }) => Promise<{ project: Project; thread: Thread }>;
  updateProject: (projectId: string, patch: Partial<Project>) => Promise<Project>;
  deleteProject: (projectId: string) => Promise<boolean>;
  createThread: (projectId?: string, title?: string) => Promise<Thread>;
  deleteThread: (threadId: string) => Promise<boolean>;
  runPrompt: (payload: {
    prompt: string;
    threadId?: string;
    projectId?: string;
    source?: 'studio' | 'mascot';
  }) => Promise<{ ok: boolean; error?: string; threadId: string; trace: OrchestrationTrace }>;
  getMcpSnapshot: () => Promise<McpSnapshot>;
  addMcpServer: (config: Record<string, unknown>) => Promise<McpSnapshot>;
  removeMcpServer: (serverId: string) => Promise<McpSnapshot>;
  toggleMcpServer: (serverId: string, enabled: boolean) => Promise<McpSnapshot>;
  reconnectMcpServer: (serverId: string) => Promise<McpSnapshot>;
  callMcpTool: (
    serverId: string,
    toolName: string,
    args?: Record<string, unknown>
  ) => Promise<{ denied?: boolean; isError?: boolean; text: string; parsed?: any; durationMs?: number }>;
  importMcpConfig: (source: 'antigravity' | 'claude') => Promise<{ ok: boolean; error?: string; importedCount?: number; snapshot: McpSnapshot }>;
  resolveApproval: (approvalId: string, decision: 'allow' | 'allow_session' | 'deny') => Promise<boolean>;
  getAntigravityStatus: () => Promise<AntigravityStatus>;
  registerInAntigravity: () => Promise<{ ok: boolean; configPath: string; status: AntigravityStatus }>;
  toggleMascot: (visible?: boolean) => Promise<boolean>;
  openStudio: () => Promise<boolean>;
  setMascotIgnoreMouse: (ignore: boolean) => void;
  moveMascotBy: (dx: number, dy: number) => void;
  openExternal: (url: string) => Promise<void>;
  onStateUpdate: (cb: (state: NimbusState) => void) => () => void;
  onMcpStatus: (cb: (snap: McpSnapshot) => void) => () => void;
  onOrchestratorEvent: (cb: (ev: any) => void) => () => void;
  onMascotState: (cb: (ms: MascotState) => void) => () => void;
  onApprovalRequest: (cb: (req: PendingApproval) => void) => () => void;
  onMascotCommandToggle: (cb: (payload: { open?: boolean }) => void) => () => void;
}

declare global {
  interface Window {
    nimbus?: NimbusBridge;
  }
}
