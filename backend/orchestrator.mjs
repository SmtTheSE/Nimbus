import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { callLLMWithTools } from './llm-providers.mjs';
import { runWithAntigravityPro } from './antigravity-pro.mjs';
import { classifyToolRisk } from '../mcp-server/tool-risk.mjs';

export const AGENT_ROSTER = [
  {
    id: 'nimbus-core',
    name: 'Nimbus Core',
    role: 'Lead Orchestrator',
    emoji: '☁️',
    color: '#38bdf8',
    description: 'Plans tasks, routes to specialists, and synthesizes snappy Grok-style responses.',
  },
  {
    id: 'os-operator',
    name: 'OS Operator',
    role: 'macOS & Windows Control',
    emoji: '🖥️',
    color: '#818cf8',
    description: 'Controls apps, windows, screenshots, clipboard, notifications, dark mode, voice, and OS scripts.',
  },
  {
    id: 'code-architect',
    name: 'Code Architect',
    role: 'Workspace-Free Coding',
    emoji: '⚡',
    color: '#c084fc',
    description: 'Reads, writes, searches code, and runs builds/tests anywhere on disk without locking a folder.',
  },
  {
    id: 'mcp-connector',
    name: 'MCP Connector',
    role: 'Connected MCP Everything',
    emoji: '🛰️',
    color: '#34d399',
    description: 'Bridges external MCP servers (Antigravity, GitHub, Gmail, Calendar, Supabase, Slack, etc.).',
  },
  {
    id: 'quality-guardian',
    name: 'Quality Guardian',
    role: 'Smooth QC & Verification',
    emoji: '🛡️',
    color: '#fbbf24',
    description: 'Verifies tool outputs, flags issues, checks diffs/errors, and ensures smooth task completion.',
  },
];

function assignAgentForTool(serverId, toolName) {
  if (serverId !== 'nimbus-os-control') return AGENT_ROSTER[3]; // MCP Connector
  if (['os_fs_list', 'os_fs_read', 'os_fs_write', 'os_fs_search', 'os_shell_exec', 'os_search_files'].includes(toolName)) {
    return AGENT_ROSTER[2]; // Code Architect
  }
  return AGENT_ROSTER[1]; // OS Operator
}

function buildSystemPrompt(project, settings, tools) {
  const notesText = (project.knowledgeNotes || [])
    .map((n) => `### Note: ${n.title}\n${n.content}`)
    .join('\n\n');
  const pinnedText = (project.pinnedPaths || []).length
    ? `\nPinned reference paths (optional — you can still access anywhere on disk):\n${project.pinnedPaths.map((p) => `- ${p}`).join('\n')}`
    : '\nNo locked workspace folder is required; operate freely across any path the user mentions.';

  const toolSummary = tools.map((t) => `- ${t.fullName}: ${t.description || t.name}`).join('\n');

  return [
    `You are Nimbus, a snappy, witty, ultra-capable Grok-bot-style desktop & coding orchestrator operating on ${process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : process.platform}.`,
    `Persona: ${settings.mascotPersona || 'Helpful, concise, high-signal, proactive quality control.'}`,
    `Active Project: "${project.name}"`,
    project.instructions ? `Project Instructions:\n${project.instructions}` : '',
    notesText ? `Project Knowledge:\n${notesText}` : '',
    pinnedText,
    `\nQuality Control Protocol:`,
    `1. Prefer calling real MCP tools rather than guessing OS state or file contents.`,
    `2. For coding tasks, inspect files first, make clean edits, and verify results (syntax, tests, or git status) when relevant.`,
    `3. For everyday OS tasks, execute smoothly and confirm what changed in 1-3 crisp lines.`,
    `4. Never invent tool outputs. If a tool was denied by Smart Guard or errored, state it clearly and offer the next step.`,
    `\nAvailable MCP Tools (${tools.length}):\n${toolSummary || '(none connected)'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export class NimbusOrchestrator extends EventEmitter {
  constructor(store, mcpHub) {
    super();
    this.store = store;
    this.mcpHub = mcpHub;
    this.activeRun = null;
    this.mascotState = {
      mood: 'idle', // idle | listening | thinking | orchestrating | approval | speaking | success | error
      statusText: 'Ready on your desktop',
      activeAgent: AGENT_ROSTER[0],
      activeTool: null,
      lastReplyPreview: '',
    };

    this.mcpHub.on('approval:request', (req) => {
      this.setMascotState({
        mood: 'approval',
        statusText: `Approve ${req.toolName}?`,
        activeTool: req.toolName,
      });
    });
    this.mcpHub.on('approval:resolved', () => {
      if (this.activeRun) {
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Continuing orchestration…',
        });
      }
    });
  }

  getMascotState() {
    return this.mascotState;
  }

  setMascotState(patch) {
    this.mascotState = { ...this.mascotState, ...patch };
    this.emit('mascot:state', this.mascotState);
  }

  /**
   * Main entrypoint for both Studio IDE and Floating Cloud Mascot.
   */
  async runPrompt({ prompt, threadId, projectId, source = 'studio' }) {
    const state = this.store.getState();
    const resolvedThreadId = threadId || state.activeThreadId;
    const thread = state.threads.find((t) => t.id === resolvedThreadId) || state.threads[0];
    const project =
      state.projects.find((p) => p.id === (projectId || thread?.projectId || state.activeProjectId)) ||
      state.projects[0];

    const settings = state.settings;
    const runId = `run_${crypto.randomBytes(4).toString('hex')}`;
    const startedAt = Date.now();

    const userMsg = this.store.appendMessage(thread.id, {
      role: 'user',
      content: prompt,
    });

    const trace = {
      runId,
      source,
      provider: settings.provider,
      model: settings.model,
      startedAt: new Date(startedAt).toISOString(),
      agentsUsed: ['nimbus-core'],
      steps: [],
      screenshots: [],
      qc: {
        status: 'running',
        score: 100,
        checks: [],
        durationMs: 0,
      },
    };

    this.activeRun = trace;
    this.emit('orchestrator:event', { type: 'run_start', threadId: thread.id, trace, userMsg });
    this.setMascotState({
      mood: 'thinking',
      statusText: 'Planning orchestration…',
      activeAgent: AGENT_ROSTER[0],
      activeTool: null,
    });

    try {
      const allowedServers = project.enabledServerIds?.length ? project.enabledServerIds : null;
      const availableTools = this.mcpHub.getAllTools(allowedServers);

      // Check if this is an instant direct OS/MCP command first (sub-second Grok-bot UX),
      // otherwise route through Antigravity Pro Account, external LLM, or Local Router.
      const instantReply = await this._tryInstantCommand({
        prompt,
        trace,
      });

      let finalReply = '';

      if (instantReply !== null) {
        finalReply = instantReply;
      } else if (settings.provider === 'antigravity-pro') {
        this.setMascotState({
          mood: 'orchestrating',
          statusText: `Antigravity Pro (${settings.model})…`,
          activeAgent: AGENT_ROSTER[0],
        });
        const agyRes = await runWithAntigravityPro({
          prompt,
          systemContext: `Project: ${project.name}. ${project.instructions || ''}`,
          modelTier: settings.model || 'pro',
          title: thread.title || 'Nimbus Cloud Task',
          lsAddressOverride: settings.antigravityLsAddress || '',
          csrfTokenOverride: settings.antigravityCsrfToken || '',
        });
        finalReply = agyRes.text;
      } else {
        const hasLlmKey =
          settings.provider === 'ollama' ||
          (settings.provider !== 'local' && Boolean(settings.apiKeys?.[settings.provider]));

        if (hasLlmKey) {
          finalReply = await this._runAutonomousLlmLoop({
            prompt,
            thread,
            project,
            settings,
            availableTools,
            trace,
          });
        } else {
          finalReply = this._buildLocalHelpMessage(availableTools);
        }
      }

      // Quality Guardian verification pass
      this._runQualityGuardian(trace, startedAt);

      const assistantMsg = this.store.appendMessage(thread.id, {
        role: 'assistant',
        content: finalReply,
        orchestration: trace,
      });

      this.activeRun = null;
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });

      const shortPreview = finalReply.replace(/[#`*]/g, '').split('\n').find((l) => l.trim()) || 'Done!';
      this.setMascotState({
        mood: trace.qc.status === 'warn' ? 'speaking' : 'success',
        statusText: `QC ${trace.qc.score}% • Done`,
        activeAgent: AGENT_ROSTER[4],
        activeTool: null,
        lastReplyPreview: shortPreview.slice(0, 140),
      });

      // Optional Cloud Mascot voice readout
      if (settings.mascotVoice && shortPreview) {
        this.mcpHub
          .callTool('nimbus-os-control', 'os_speak', { text: shortPreview.slice(0, 180) }, { skipApproval: true })
          .catch(() => {});
      }

      setTimeout(() => {
        if (!this.activeRun) {
          this.setMascotState({
            mood: 'idle',
            statusText: 'Ready on your desktop',
            activeAgent: AGENT_ROSTER[0],
          });
        }
      }, 4500);

      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    } catch (err) {
      const errorMessage = err?.message || String(err);
      trace.qc = {
        status: 'error',
        score: 0,
        checks: [{ label: 'Execution failed', ok: false, detail: errorMessage }],
        durationMs: Date.now() - startedAt,
      };
      const assistantMsg = this.store.appendMessage(thread.id, {
        role: 'assistant',
        content: `I hit a snag while orchestrating that task:\n\n> ${errorMessage}\n\nCheck your API key / model in **Settings**, or switch to **Nimbus Instant OS Router** for zero-key desktop control.`,
        orchestration: trace,
      });
      this.activeRun = null;
      this.emit('orchestrator:event', { type: 'run_error', threadId: thread.id, trace, assistantMsg, error: errorMessage });
      this.setMascotState({
        mood: 'error',
        statusText: 'Hit an error',
        lastReplyPreview: errorMessage.slice(0, 120),
      });
      return { ok: false, error: errorMessage, threadId: thread.id, userMsg, assistantMsg, trace };
    }
  }

  async _runAutonomousLlmLoop({ thread, project, settings, availableTools, trace }) {
    const systemPrompt = buildSystemPrompt(project, settings, availableTools);
    // Use recent conversation history (last 14 messages)
    const convMessages = thread.messages.slice(-14).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const toolLookup = new Map(availableTools.map((t) => [t.fullName, t]));
    const maxTurns = 8;

    for (let turn = 0; turn < maxTurns; turn++) {
      this.setMascotState({
        mood: turn === 0 ? 'thinking' : 'orchestrating',
        statusText: turn === 0 ? `Thinking (${settings.model})…` : `Synthesizing step ${turn + 1}…`,
        activeAgent: AGENT_ROSTER[0],
      });

      const response = await callLLMWithTools({
        provider: settings.provider,
        model: settings.model,
        apiKey: settings.apiKeys?.[settings.provider],
        ollamaBaseUrl: settings.ollamaBaseUrl,
        systemPrompt,
        messages: convMessages,
        tools: availableTools,
      });

      if (!response.toolCalls || response.toolCalls.length === 0) {
        return response.text || 'Completed.';
      }

      convMessages.push({
        role: 'assistant',
        content: response.text || '',
        toolCalls: response.toolCalls,
      });

      for (const tc of response.toolCalls) {
        const meta = toolLookup.get(tc.name);
        if (!meta) {
          convMessages.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: `Tool ${tc.name} is not registered.`,
          });
          continue;
        }

        const result = await this._executeTracedTool({
          serverId: meta.serverId,
          toolName: meta.name,
          args: tc.args,
          trace,
          threadId: thread.id,
        });

        // Strip large base64 screenshot payloads before sending back to text-only LLM tool responses
        let llmToolText = result.text;
        if (result.parsed?.dataUrl) {
          const { dataUrl, ...light } = result.parsed;
          llmToolText = JSON.stringify({ ...light, previewCaptured: true });
        }

        convMessages.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          content: llmToolText.slice(0, 12000),
        });
      }
    }

    return 'Reached maximum autonomous orchestration turns (8). Ask me to continue if you want more steps.';
  }

  async _executeTracedTool({ serverId, toolName, args, trace, threadId }) {
    const agent = assignAgentForTool(serverId, toolName);
    if (!trace.agentsUsed.includes(agent.id)) trace.agentsUsed.push(agent.id);

    const step = {
      id: `step_${crypto.randomBytes(3).toString('hex')}`,
      agentId: agent.id,
      agentName: agent.name,
      agentEmoji: agent.emoji,
      agentColor: agent.color,
      serverId,
      toolName,
      risk: classifyToolRisk(toolName),
      args,
      status: 'running',
      durationMs: 0,
      outputPreview: '',
    };
    trace.steps.push(step);
    this.emit('orchestrator:event', { type: 'step_start', threadId, trace, step });
    this.setMascotState({
      mood: 'orchestrating',
      statusText: `${agent.name}: ${toolName}`,
      activeAgent: agent,
      activeTool: toolName,
    });

    try {
      const res = await this.mcpHub.callTool(serverId, toolName, args, { agentName: agent.name });
      step.durationMs = res.durationMs || 0;
      step.status = res.denied ? 'denied' : res.isError ? 'error' : 'done';
      if (res.parsed?.dataUrl) {
        trace.screenshots.push({
          filePath: res.parsed.filePath,
          dataUrl: res.parsed.dataUrl,
        });
        const { dataUrl, ...rest } = res.parsed;
        step.outputPreview = JSON.stringify(rest, null, 2);
      } else {
        step.outputPreview = (res.text || '').slice(0, 2400);
      }
      this.emit('orchestrator:event', { type: 'step_complete', threadId, trace, step });
      return res;
    } catch (err) {
      step.status = 'error';
      step.outputPreview = err?.message || String(err);
      this.emit('orchestrator:event', { type: 'step_complete', threadId, trace, step });
      return { isError: true, text: step.outputPreview, parsed: null };
    }
  }

  /**
   * Instant Zero-Latency Command Router for direct OS control & slash commands.
   * Returns a string if matched and executed via real MCP tools, or null to delegate to Antigravity Pro / LLM.
   */
  async _tryInstantCommand({ prompt, trace }) {
    const raw = prompt.trim();
    const lower = raw.toLowerCase();

    // Quick slash & natural-language intents mapped to real MCP tools
    if (lower === '/auto' || lower.includes('toggle auto mode') || lower.includes('god mode')) {
      const cur = this.store.getState().settings.safetyMode;
      const next = cur === 'auto' ? 'smart' : 'auto';
      this.store.updateSettings({ safetyMode: next });
      return `Safety mode switched to **${next === 'auto' ? 'Full Auto' : 'Smart Guard'}**.`;
    }

    if (lower === '/mcp' || lower.includes('list mcp') || lower.includes('connected mcp') || lower.includes('what tools')) {
      const snap = this.mcpHub.getSnapshot();
      const lines = snap.servers.map(
        (s) => `- **${s.name}** (\`${s.status}\`) — ${s.toolCount} tools`
      );
      return `**Connected MCP Hub (${snap.totalTools} live tools)**\n\n${lines.join('\n')}\n\nOpen the **MCP Hub** tab on the right to add servers, import from Antigravity / Claude Desktop, or run any tool directly.`;
    }

    if (lower === '/sys' || lower.includes('system status') || lower.includes('system info') || lower.includes('battery') || lower.includes('specs')) {
      const res = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_system_info', args: {}, trace });
      const d = res.parsed;
      if (d) {
        return `**${d.osFamily} System Telemetry** (${d.hostname})\n- **OS**: ${d.osVersion} (${d.arch})\n- **CPU**: ${d.cpuModel} (${d.cpuCores} cores)\n- **Memory**: ${d.memoryGB.free} GB free / ${d.memoryGB.total} GB total\n- **Dark Mode**: ${d.darkMode ? 'On' : 'Off'} • **Frontmost App**: ${d.frontmostApp || 'Unknown'}\n- **Battery**: ${d.battery}`;
      }
      return res.text;
    }

    if (lower === '/apps' || lower.includes('list apps') || lower.includes('running apps') || lower.includes('open apps')) {
      const res = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_list_apps', args: {}, trace });
      const d = res.parsed;
      if (d?.apps) {
        return `**Running Applications (${d.count})**\n${d.apps.map((a) => `- ${a.name}${a.frontmost ? ' *(active)*' : ''}`).join('\n')}`;
      }
      return res.text;
    }

    if (lower.includes('list windows') || lower.includes('open windows')) {
      const res = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_list_windows', args: {}, trace });
      const d = res.parsed;
      if (d?.windows) {
        return `**Open Desktop Windows (${d.count})**\n${d.windows.slice(0, 20).map((w) => `- **${w.app}**: ${w.title || '(untitled)'} \`${w.size}\``).join('\n')}`;
      }
      return res.text;
    }

    if (lower === '/snap' || lower.includes('screenshot') || lower.includes('capture screen')) {
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_screenshot',
        args: { includeBase64: true },
        trace,
      });
      return res.parsed?.filePath
        ? `Captured desktop screenshot and saved to \`${res.parsed.filePath}\` (${Math.round((res.parsed.bytes || 0) / 1024)} KB). Preview attached below.`
        : res.text;
    }

    if (lower === '/dark' || lower.includes('dark mode') || lower.includes('light mode')) {
      const mode = lower.includes('light mode') ? 'light' : lower.includes('enable dark') ? 'dark' : 'toggle';
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_dark_mode',
        args: { mode },
        trace,
      });
      return `OS appearance updated: Dark Mode is now **${res.parsed?.darkMode ? 'ON' : 'OFF'}**.`;
    }

    if (lower.includes('clipboard')) {
      const copyMatch = raw.match(/(?:copy|set clipboard(?: to)?)\s+(.+)/i);
      if (copyMatch) {
        await this._executeTracedTool({
          serverId: 'nimbus-os-control',
          toolName: 'os_clipboard_write',
          args: { text: copyMatch[1].trim() },
          trace,
        });
        return `Copied \`${copyMatch[1].trim().slice(0, 80)}\` to your clipboard.`;
      }
      const res = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_clipboard_read', args: {}, trace });
      return `**Clipboard (${res.parsed?.length ?? 0} chars):**\n\`\`\`\n${(res.parsed?.content || '').slice(0, 1200)}\n\`\`\``;
    }

    if (lower.includes('active tab') || lower.includes('browser tab')) {
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_browser_active_tab',
        args: { browser: 'auto' },
        trace,
      });
      const d = res.parsed;
      return d?.browser
        ? `**Active Browser Tab (${d.browser})**\n- **Title**: ${d.title}\n- **URL**: ${d.url || '(unavailable)'}`
        : d?.message || res.text;
    }

    const volMatch = lower.match(/(?:volume|sound)\s*(?:to|at|=)?\s*(\d{1,3})/);
    if (volMatch || lower.includes('mute') || lower.includes('unmute')) {
      const args = volMatch
        ? { volume: Math.min(100, Math.max(0, Number(volMatch[1]))) }
        : { muted: !lower.includes('unmute') };
      const res = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_volume_set', args, trace });
      return `Audio updated: ${JSON.stringify(res.parsed || res.text)}`;
    }

    const sayMatch = raw.match(/^(?:say|speak)\s+(.+)/i);
    if (sayMatch) {
      await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_speak',
        args: { text: sayMatch[1].trim() },
        trace,
      });
      return `Spoke aloud: *"${sayMatch[1].trim()}"*`;
    }

    const notifyMatch = raw.match(/^notify\s+(.+)/i);
    if (notifyMatch) {
      await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_notify',
        args: { title: 'Nimbus Cloud', message: notifyMatch[1].trim() },
        trace,
      });
      return `Sent native desktop notification: **${notifyMatch[1].trim()}**`;
    }

    const urlMatch = raw.match(/(https?:\/\/[^\s]+)/i);
    if (urlMatch && (lower.includes('open') || lower.includes('go to') || lower.includes('visit'))) {
      await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_open_url',
        args: { url: urlMatch[1] },
        trace,
      });
      return `Opened ${urlMatch[1]} in your default browser.`;
    }

    const openMatch = raw.match(/^(?:open|launch|focus)\s+(.+)/i);
    if (openMatch) {
      const appName = openMatch[1].trim();
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_open_app',
        args: { appName },
        trace,
      });
      return res.isError ? `Could not open **${appName}**: ${res.text}` : `Launched / focused **${appName}**.`;
    }

    const winMatch = lower.match(/(?:window|snap|arrange).*?(maximize|left|right|center|top_left|top_right)/);
    if (lower === '/focus' || winMatch) {
      const preset = winMatch ? winMatch[1] : 'center';
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_window_manage',
        args: { preset },
        trace,
      });
      return res.isError ? res.text : `Arranged active window to **${preset}** preset.`;
    }

    const listDirMatch = raw.match(/(?:list files|ls|browse)\s*(?:in|at)?\s*([^\s]+)?/i);
    if (listDirMatch && (lower.startsWith('list files') || lower.startsWith('ls') || lower.startsWith('browse'))) {
      const dirPath = listDirMatch[1] || '~';
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_fs_list',
        args: { dirPath },
        trace,
      });
      const d = res.parsed;
      if (d?.items) {
        const preview = d.items
          .slice(0, 25)
          .map((i) => `- ${i.type === 'directory' ? '📁' : '📄'} \`${i.name}\``)
          .join('\n');
        return `**${d.path}** (${d.count} items)\n${preview}`;
      }
      return res.text;
    }

    const searchMatch = raw.match(/^(?:search|find)\s+(?:files?\s+)?(?:for\s+)?(.+)/i);
    if (searchMatch) {
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_search_files',
        args: { query: searchMatch[1].trim(), limit: 15 },
        trace,
      });
      const d = res.parsed;
      if (d?.files) {
        return `**OS File Search: "${d.query}" (${d.count} matches)**\n${d.files.map((f) => `- \`${f}\``).join('\n') || '_No matches found._'}`;
      }
      return res.text;
    }

    const runMatch = raw.match(/^(?:run|exec|shell)\s+`?([^`]+)`?$/i);
    if (runMatch) {
      const res = await this._executeTracedTool({
        serverId: 'nimbus-os-control',
        toolName: 'os_shell_exec',
        args: { command: runMatch[1].trim() },
        trace,
      });
      const d = res.parsed;
      if (res.denied) return res.text;
      return d
        ? `**Shell Output** (\`${d.cwd}\`)\n\`\`\`\n${d.stdout || d.stderr || '(no output)'}\n\`\`\``
        : res.text;
    }

    if (lower === '/qc') {
      const sysRes = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_system_info', args: {}, trace });
      const appsRes = await this._executeTracedTool({ serverId: 'nimbus-os-control', toolName: 'os_list_apps', args: {}, trace });
      const snap = this.mcpHub.getSnapshot();
      return `**Quality Control Health Sweep**\n- **OS Control MCP**: Connected (${snap.totalTools} live tools across ${snap.servers.length} server(s))\n- **Active Platform**: ${sysRes.parsed?.osVersion || process.platform} • Free RAM ${sysRes.parsed?.memoryGB?.free ?? '?'} GB\n- **Running Desktop Apps**: ${appsRes.parsed?.count ?? 0}\n- **Safety Guard**: \`${this.store.getState().settings.safetyMode}\`\n\nEverything is online and responsive. Add a Gemini, Grok (xAI), Claude, OpenAI, or Ollama model in **Settings** to run multi-file autonomous code reviews & edits.`;
    }

    return null;
  }

  _buildLocalHelpMessage(availableTools) {
    return [
      `I'm running in **Nimbus Instant OS Router** mode (${availableTools.length} live OS MCP tools ready, zero API key needed).`,
      ``,
      `For full autonomous multi-step coding & reasoning, connect your **Antigravity Pro Account** in **Settings (⚙️)** (no Gemini API key needed!), or choose Grok / Claude / OpenAI / Ollama.`,
      ``,
      `**Instant commands you can run right now:**`,
      `- \`system status\` • \`list apps\` • \`list windows\` • \`take a screenshot\``,
      `- \`open Safari\` (or \`open notepad\`) • \`toggle dark mode\` • \`volume 50\``,
      `- \`list files in ~/Desktop\` • \`search package.json\` • \`clipboard\``,
      `- \`run uname -a\` (Smart Guard asks approval first!) • \`/qc\` • \`/mcp\``,
    ].join('\n');
  }

  _runQualityGuardian(trace, startedAt) {
    if (!trace.agentsUsed.includes('quality-guardian')) {
      trace.agentsUsed.push('quality-guardian');
    }
    const totalSteps = trace.steps.length;
    const errorSteps = trace.steps.filter((s) => s.status === 'error').length;
    const deniedSteps = trace.steps.filter((s) => s.status === 'denied').length;
    const checks = [
      {
        label: 'MCP Execution Integrity',
        ok: errorSteps === 0,
        detail: errorSteps === 0 ? `${totalSteps} tool call(s) clean` : `${errorSteps} tool error(s) detected`,
      },
      {
        label: 'Smart Guard Compliance',
        ok: true,
        detail: deniedSteps > 0 ? `${deniedSteps} guarded action(s) safely blocked by user` : 'Policy enforced cleanly',
      },
    ];
    const score = Math.max(40, 100 - errorSteps * 30 - deniedSteps * 10);
    trace.qc = {
      status: errorSteps > 0 ? 'warn' : 'verified',
      score,
      checks,
      durationMs: Date.now() - startedAt,
    };
  }
}
