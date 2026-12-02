import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export function getDataDir() {
  if (process.env.NIMBUS_DATA_DIR) return process.env.NIMBUS_DATA_DIR;
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'NimbusOrchestrator');
  }
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'NimbusOrchestrator');
  }
  return path.join(os.homedir(), '.config', 'nimbus-orchestrator');
}

function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function createDefaultState() {
  const now = new Date().toISOString();
  const projMacId = 'proj_os_control';
  const projCodeId = 'proj_code_lab';
  const projResearchId = 'proj_mcp_hub';

  const threadWelcomeId = 'thr_welcome';
  const threadDevId = 'thr_dev_zero_path';

  return {
    version: 1,
    settings: {
      provider: 'antigravity-pro',
      model: 'pro',
      antigravityLsAddress: process.env.ANTIGRAVITY_LS_ADDRESS || '',
      antigravityCsrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN || '',
      apiKeys: {
        xai: process.env.XAI_API_KEY || '',
        anthropic: process.env.ANTHROPIC_API_KEY || '',
        openai: process.env.OPENAI_API_KEY || '',
      },
      ollamaBaseUrl: 'http://localhost:11434/v1',
      safetyMode: 'smart', // 'smart' | 'auto' | 'strict'
      sessionApprovedTools: [],
      mascotVisible: true,
      mascotVoice: false,
      mascotPersona: 'Nimbus — snappy, Grok-bot-style coding & everyday task cloud agent with smooth quality control.',
      globalShortcut: 'CommandOrControl+Shift+Space',
    },
    mcpServers: [
      {
        id: 'nimbus-os-control',
        name: 'Nimbus OS Control (Built-in)',
        transport: 'stdio',
        builtin: true,
        enabled: true,
        command: process.execPath.includes('Electron') ? 'node' : process.execPath,
        args: ['__BUILTIN_OS_MCP__'],
        env: {},
        description: 'Whole macOS & Windows OS control: apps, windows, screenshots, files anywhere, clipboard, voice, scripts, shell.',
      },
    ],
    projects: [
      {
        id: projMacId,
        name: 'Whole OS Control',
        emoji: '☁️',
        accent: '#38bdf8',
        description: 'Control macOS & Windows apps, windows, screenshots, clipboard, dark mode, and scripts from anywhere — zero folder setup.',
        instructions:
          'You are Nimbus, an expert macOS and Windows OS orchestrator. Prefer fast, direct MCP tool calls to inspect and control the user desktop. Explain actions clearly and concisely.',
        knowledgeNotes: [
          {
            id: 'note_1',
            title: 'Zero-Workspace Philosophy',
            content: 'Never force the user to pick a workspace folder. Use os_search_files, os_fs_list, and os_system_info across any path on the machine.',
          },
        ],
        pinnedPaths: [],
        enabledServerIds: ['nimbus-os-control'],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: projCodeId,
        name: 'Code Threads (No Path Lock)',
        emoji: '⚡',
        accent: '#a78bfa',
        description: 'Claude-Projects style coding threads: drop in context, browse any file on your Mac/PC, edit code, and run commands.',
        instructions:
          'You are Code Architect inside Nimbus. Help inspect, edit, and build software across any directory on disk without requiring a single locked project workspace.',
        knowledgeNotes: [],
        pinnedPaths: [],
        enabledServerIds: ['nimbus-os-control'],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: projResearchId,
        name: 'Connected MCP Everything',
        emoji: '🛰️',
        accent: '#34d399',
        description: 'Connect GitHub, Gmail, Calendar, Slack, Supabase, or Antigravity MCP servers and orchestrate them like Grok Bot.',
        instructions:
          'You are Nimbus MCP Connector. Combine browser context, local files, and all connected MCP servers into seamless multi-step workflows.',
        knowledgeNotes: [],
        pinnedPaths: [],
        enabledServerIds: ['nimbus-os-control'],
        createdAt: now,
        updatedAt: now,
      },
    ],
    threads: [
      {
        id: threadWelcomeId,
        projectId: projMacId,
        title: 'Cloud Control Command Center',
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: uid('msg'),
            role: 'assistant',
            content:
              "Hey — I'm **Nimbus**, your floating Cloud Mascot & multi-agent OS orchestrator for **macOS & Windows**! ☁️⚡\n\nNo workspace folder required. Everything lives in **Projects & Threads** wired directly to your **Whole-OS Control MCP** (24 native tools) + any external MCP server, with **Quality Guardian QC** on every run.\n\n**Ready immediately:**\n- `system status` — live OS telemetry, RAM, battery, dark mode & active app\n- `list apps` • `take a screenshot` • `toggle dark mode` • `/qc`\n- `list files in ~/Desktop` • `open Safari` (or `open notepad`)\n- Connect straight to your **Antigravity Pro Account** (zero Gemini API key needed!) via the **Antigravity Pro** button in Settings, or switch to Grok / Claude / Ollama.",
            createdAt: now,
            orchestration: null,
          },
        ],
      },
      {
        id: threadDevId,
        projectId: projCodeId,
        title: 'Browse & Edit Anywhere on Disk',
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: uid('msg'),
            role: 'assistant',
            content:
              'This coding thread is **workspace-free** — ask me to read, search, or edit files anywhere on your machine (e.g., `list files in ~/Desktop` or `search package.json`), or browse directly in the **OS Explorer** tab on the right.',
            createdAt: now,
            orchestration: null,
          },
        ],
      },
    ],
    activeProjectId: projMacId,
    activeThreadId: threadWelcomeId,
  };
}

export class NimbusStore {
  constructor(dataDir = getDataDir()) {
    this.dataDir = dataDir;
    this.filePath = path.join(this.dataDir, 'nimbus-state.json');
    this.state = createDefaultState();
    this._saveTimer = null;
  }

  async load() {
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const defaults = createDefaultState();
      this.state = {
        ...defaults,
        ...parsed,
        settings: {
          ...defaults.settings,
          ...(parsed.settings || {}),
          apiKeys: {
            ...defaults.settings.apiKeys,
            ...(parsed.settings?.apiKeys || {}),
          },
        },
      };
      // Ensure built-in OS MCP server always exists
      if (!this.state.mcpServers.some((s) => s.id === 'nimbus-os-control')) {
        this.state.mcpServers.unshift(defaults.mcpServers[0]);
      }
    } catch {
      this.state = createDefaultState();
      await this.saveNow();
    }
    return this.state;
  }

  scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this.saveNow().catch((err) => console.error('[store] save failed:', err));
    }, 150);
  }

  async saveNow() {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  getState() {
    return this.state;
  }

  updateSettings(patch) {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      apiKeys: {
        ...this.state.settings.apiKeys,
        ...(patch.apiKeys || {}),
      },
    };
    this.scheduleSave();
    return this.state.settings;
  }

  createProject({ name, emoji = '☁️', accent = '#38bdf8', description = '', instructions = '' }) {
    const now = new Date().toISOString();
    const project = {
      id: uid('proj'),
      name: name || 'New Project',
      emoji,
      accent,
      description,
      instructions: instructions || 'You are Nimbus, a helpful multi-agent OS and MCP orchestrator.',
      knowledgeNotes: [],
      pinnedPaths: [],
      enabledServerIds: this.state.mcpServers.filter((s) => s.enabled).map((s) => s.id),
      createdAt: now,
      updatedAt: now,
    };
    this.state.projects.push(project);
    const thread = this.createThread(project.id, `${project.name} — Thread 1`);
    this.state.activeProjectId = project.id;
    this.state.activeThreadId = thread.id;
    this.scheduleSave();
    return { project, thread };
  }

  updateProject(projectId, patch) {
    const idx = this.state.projects.findIndex((p) => p.id === projectId);
    if (idx === -1) return null;
    this.state.projects[idx] = {
      ...this.state.projects[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.scheduleSave();
    return this.state.projects[idx];
  }

  deleteProject(projectId) {
    if (this.state.projects.length <= 1) return false;
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    this.state.threads = this.state.threads.filter((t) => t.projectId !== projectId);
    if (this.state.activeProjectId === projectId) {
      const nextProj = this.state.projects[0];
      this.state.activeProjectId = nextProj.id;
      const nextThread = this.state.threads.find((t) => t.projectId === nextProj.id) || this.createThread(nextProj.id);
      this.state.activeThreadId = nextThread.id;
    }
    this.scheduleSave();
    return true;
  }

  createThread(projectId, title = 'New Thread') {
    const now = new Date().toISOString();
    const thread = {
      id: uid('thr'),
      projectId: projectId || this.state.activeProjectId,
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    this.state.threads.unshift(thread);
    this.state.activeProjectId = thread.projectId;
    this.state.activeThreadId = thread.id;
    this.scheduleSave();
    return thread;
  }

  deleteThread(threadId) {
    const target = this.state.threads.find((t) => t.id === threadId);
    if (!target) return false;
    this.state.threads = this.state.threads.filter((t) => t.id !== threadId);
    const sameProject = this.state.threads.filter((t) => t.projectId === target.projectId);
    if (sameProject.length === 0) {
      this.createThread(target.projectId, 'New Thread');
    } else if (this.state.activeThreadId === threadId) {
      this.state.activeThreadId = sameProject[0].id;
    }
    this.scheduleSave();
    return true;
  }

  setActive(projectId, threadId) {
    if (projectId) this.state.activeProjectId = projectId;
    if (threadId) {
      this.state.activeThreadId = threadId;
    } else if (projectId) {
      const first = this.state.threads.find((t) => t.projectId === projectId);
      if (first) this.state.activeThreadId = first.id;
      else this.createThread(projectId);
    }
    this.scheduleSave();
  }

  appendMessage(threadId, message) {
    const thread = this.state.threads.find((t) => t.id === threadId);
    if (!thread) return null;
    const msg = {
      id: message.id || uid('msg'),
      role: message.role,
      content: message.content,
      createdAt: message.createdAt || new Date().toISOString(),
      orchestration: message.orchestration || null,
    };
    thread.messages.push(msg);
    thread.updatedAt = msg.createdAt;
    if (thread.messages.length === 1 && msg.role === 'user' && (thread.title === 'New Thread' || thread.title.endsWith('Thread 1'))) {
      thread.title = msg.content.slice(0, 44).trim() + (msg.content.length > 44 ? '…' : '');
    }
    this.scheduleSave();
    return msg;
  }

  upsertMcpServer(serverConfig) {
    const id = serverConfig.id || uid('mcp');
    const record = {
      id,
      name: serverConfig.name || id,
      transport: serverConfig.transport || 'stdio',
      builtin: Boolean(serverConfig.builtin),
      enabled: serverConfig.enabled !== false,
      command: serverConfig.command || '',
      args: Array.isArray(serverConfig.args) ? serverConfig.args : [],
      url: serverConfig.url || '',
      headers: serverConfig.headers || {},
      env: serverConfig.env || {},
      description: serverConfig.description || '',
    };
    const idx = this.state.mcpServers.findIndex((s) => s.id === id);
    if (idx >= 0) this.state.mcpServers[idx] = record;
    else this.state.mcpServers.push(record);
    this.scheduleSave();
    return record;
  }

  removeMcpServer(serverId) {
    const target = this.state.mcpServers.find((s) => s.id === serverId);
    if (!target || target.builtin) return false;
    this.state.mcpServers = this.state.mcpServers.filter((s) => s.id !== serverId);
    this.scheduleSave();
    return true;
  }
}
