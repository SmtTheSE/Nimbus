import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

export function getAntigravityMcpConfigPath() {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json');
}

const FRIENDLY_PLUGIN_META = {
  gdocs: { label: 'Google Docs', category: 'Google Workspace', cli: 'gdocs' },
  gdrive: { label: 'Google Drive', category: 'Google Workspace', cli: 'gdrive' },
  gmail: { label: 'Gmail', category: 'Google Workspace', cli: 'gmail' },
  gcalendar: { label: 'Google Calendar', category: 'Google Workspace', cli: 'gcalendar' },
  gsheets: { label: 'Google Sheets', category: 'Google Workspace', cli: 'gsheets' },
  supabase: { label: 'Supabase MCP', category: 'Database & Cloud' },
  firebase: { label: 'Firebase', category: 'Database & Cloud' },
  'chrome-devtools-plugin': { label: 'Chrome DevTools', category: 'Browser & Dev' },
  flutter: { label: 'Flutter & Dart MCP', category: 'Developer' },
  'android-cli-plugin': { label: 'Android CLI', category: 'Developer' },
  google_maps_platform: { label: 'Google Maps Platform', category: 'Maps & Data' },
  'google-antigravity-sdk': { label: 'Antigravity SDK', category: 'Agent SDK' },
};

/**
 * Dynamically discovers every installed Antigravity Customization (plugins, connected CLIs,
 * and MCP servers) directly from `~/.gemini/config/plugins`, `~/.gemini/antigravity/bin`,
 * and `~/.gemini/antigravity/mcp_config.json`.
 */
export async function discoverAntigravityCustomizations() {
  const pluginsDir = path.join(os.homedir(), '.gemini', 'config', 'plugins');
  const binDir = path.join(os.homedir(), '.gemini', 'antigravity', 'bin');
  const mcpConfigPath = getAntigravityMcpConfigPath();

  const binEntries = new Set(await fs.readdir(binDir).catch(() => []));
  const pluginDirs = await fs.readdir(pluginsDir, { withFileTypes: true }).catch(() => []);
  const integrations = [];

  for (const d of pluginDirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const id = d.name;
    const meta = FRIENDLY_PLUGIN_META[id];
    const label =
      meta?.label ||
      id
        .replace(/-plugin$/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const hasCli = Boolean(meta?.cli && binEntries.has(meta.cli));
    integrations.push({
      id,
      name: label,
      category: meta?.category || 'Antigravity Plugin',
      kind: hasCli ? 'plugin-cli' : 'plugin',
      cli: hasCli ? meta.cli : null,
      connected: true,
    });
  }

  // Also include every custom MCP server registered in `~/.gemini/antigravity/mcp_config.json`
  try {
    const raw = await fs.readFile(mcpConfigPath, 'utf8');
    const json = JSON.parse(raw);
    for (const [name, cfg] of Object.entries(json.mcpServers || {})) {
      integrations.push({
        id: `mcp:${name}`,
        name: name === 'nimbus-os-control' ? 'Nimbus Whole-OS Control MCP' : name,
        category: 'Connected MCP',
        kind: 'mcp',
        cli: null,
        transport: cfg?.url ? 'http' : 'stdio',
        connected: true,
      });
    }
  } catch {
    // ignore if missing
  }

  // Sort Google Workspace & Connected MCPs first for GrokBot-style clarity
  const rank = { 'Google Workspace': 0, 'Connected MCP': 1, 'Database & Cloud': 2, 'Browser & Dev': 3 };
  integrations.sort((a, b) => (rank[a.category] ?? 9) - (rank[b.category] ?? 9) || a.name.localeCompare(b.name));
  return integrations;
}

export async function detectAntigravityProStatus(builtinMcpPath, overrides = {}) {
  let agyPath = null;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['agy'], { timeout: 2500, windowsHide: true });
    agyPath = stdout.trim().split(/\r?\n/)[0] || null;
  } catch {
    agyPath = null;
  }

  const lsAddress = overrides.lsAddress || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrfToken = overrides.csrfToken || process.env.ANTIGRAVITY_CSRF_TOKEN || '';

  let conversationServiceReady = false;
  let conversationServiceError = null;

  if (lsAddress && csrfToken) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`http://${lsAddress}/product.v1.ConversationService/ListConversations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken,
        },
        body: JSON.stringify({ pageSize: 1, includeArchived: false }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      conversationServiceReady = res.ok;
      if (!res.ok) conversationServiceError = `HTTP ${res.status}`;
    } catch (err) {
      conversationServiceReady = false;
      conversationServiceError = err?.message || 'Unreachable';
    }
  }

  const configPath = getAntigravityMcpConfigPath();
  let mcpRegistered = false;
  let existingServers = [];
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const json = JSON.parse(raw);
    const map = json.mcpServers || {};
    existingServers = Object.keys(map);
    mcpRegistered = Boolean(map['nimbus-os-control']);
  } catch {
    mcpRegistered = false;
  }

  const integrations = await discoverAntigravityCustomizations();
  return {
    agyInstalled: Boolean(agyPath),
    agyPath,
    conversationServiceReady,
    conversationServiceError,
    lsAddress: lsAddress || null,
    mcpConfigPath: configPath,
    mcpRegistered,
    existingServers,
    integrations,
    builtinMcpPath,
    ready: Boolean(conversationServiceReady || agyPath),
  };
}

export async function registerNimbusMcpInAntigravity(builtinMcpPath) {
  const configPath = getAntigravityMcpConfigPath();
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  let json = {};
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    json = JSON.parse(raw);
  } catch {
    json = {};
  }
  if (!json.mcpServers || typeof json.mcpServers !== 'object') {
    json.mcpServers = {};
  }
  json.mcpServers['nimbus-os-control'] = {
    command: 'node',
    args: [builtinMcpPath],
  };
  await fs.writeFile(configPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
  return { ok: true, configPath, mcpServers: Object.keys(json.mcpServers) };
}

/**
 * Parses Antigravity's real `transcript.jsonl` format:
 *   - Assistant replies & tool calls have: source === "MODEL" && type === "PLANNER_RESPONSE"
 *   - Tool outputs have: source === "MODEL" && type === "GENERIC"
 *   - User prompts have: source === "USER_EXPLICIT" && type === "USER_INPUT" (NEVER returned as reply!)
 */
async function readAntigravityTranscript(conversationId) {
  const filePath = path.join(
    os.homedir(),
    '.gemini',
    'antigravity',
    'brain',
    conversationId,
    '.system_generated',
    'logs',
    'transcript.jsonl'
  );
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const lines = raw.trim().split('\n');
    const toolCalls = [];
    let latestReply = '';
    let latestFinalDone = false;

    for (const line of lines) {
      if (!line.trim()) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry.source === 'MODEL' && entry.type === 'PLANNER_RESPONSE') {
        if (Array.isArray(entry.tool_calls)) {
          for (let i = 0; i < entry.tool_calls.length; i++) {
            const tc = entry.tool_calls[i];
            toolCalls.push({
              id: `agy_${entry.step_index}_${i}`,
              name: tc.name || 'tool',
              args: tc.args || {},
              status: entry.status === 'DONE' ? 'done' : 'running',
            });
          }
        }
        if (typeof entry.content === 'string' && entry.content.trim()) {
          latestReply = entry.content.trim();
          latestFinalDone = entry.status === 'DONE' && (!entry.tool_calls || entry.tool_calls.length === 0);
        }
      }
    }

    return { latestReply, latestFinalDone, toolCalls };
  } catch {
    return { latestReply: '', latestFinalDone: false, toolCalls: [] };
  }
}

/**
 * Fast, real Antigravity Pro execution via ConversationService (or `agy` CLI):
 * - Unwraps `GetConversation` `{ conversation: ... }` accurately so it stops within 250ms of idle!
 * - Streams real `PLANNER_RESPONSE` text & `tool_calls` directly into Nimbus!
 * - Auto-archives the background conversation immediately so Antigravity's sidebar stays clean.
 * - NEVER echoes USER_INPUT or state.summary back as an assistant reply.
 */
export async function runWithAntigravityPro({
  prompt,
  systemContext = '',
  historyContext = '',
  enabledIntegrations = [],
  modelTier = 'flash_lite',
  title = 'Nimbus',
  lsAddressOverride = '',
  csrfTokenOverride = '',
  autoArchive = true,
  onPartialText = null,
  onToolCall = null,
  registerCancel = null,
}) {
  const lsAddress = lsAddressOverride || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrfToken = csrfTokenOverride || process.env.ANTIGRAVITY_CSRF_TOKEN || '';

  const integrationLine =
    enabledIntegrations.length > 0
      ? `Connected Antigravity integrations available to use directly: ${enabledIntegrations.join(', ')}. `
      : 'Use your connected Antigravity plugins (gdocs, gdrive, gmail, gcalendar, gsheets) and MCP tools (nimbus-os-control, supabase_mcp, etc.) directly when needed. ';

  const historyBlock = historyContext ? `Recent thread context:\n${historyContext}\n\n` : '';
  const combinedPrompt =
    `${historyBlock}${prompt}\n\n` +
    `[Nimbus Assistant Mode: ${integrationLine}` +
    `Respond in concise, warm, direct human language (like GrokBot) without dumping raw shell logs. ` +
    `${systemContext ? `Bot instructions: ${systemContext.slice(0, 260)}` : ''}]`;

  if (lsAddress && csrfToken) {
    const headers = {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': csrfToken,
    };

    const createRes = await fetch(`http://${lsAddress}/product.v1.ConversationService/CreateConversation`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: `Nimbus · ${title}`.slice(0, 56),
        model: modelTier || 'flash_lite',
        tags: ['nimbus'],
        prompt: [{ text: combinedPrompt }],
      }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`Antigravity ConversationService HTTP ${createRes.status}: ${errText.slice(0, 260)}`);
    }

    const created = await createRes.json();
    const convId = created?.conversation?.id || created?.id;
    if (!convId) {
      throw new Error('Antigravity ConversationService returned no conversation ID.');
    }

    // Do NOT archive while running (so if Antigravity ever requires user action, it is not hidden!)

    let cancelled = false;
    if (typeof registerCancel === 'function') {
      registerCancel(() => {
        cancelled = true;
      });
    }

    const started = Date.now();
    const deadline = started + 90000;
    let sawRunning = false;
    let lastStreamed = '';
    const seenToolIds = new Set();

    while (Date.now() < deadline && !cancelled) {
      await new Promise((r) => setTimeout(r, 250));

      const [getRes, transcript] = await Promise.all([
        fetch(`http://${lsAddress}/product.v1.ConversationService/GetConversation`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ conversationId: convId }),
        }).catch(() => null),
        readAntigravityTranscript(convId),
      ]);

      // Stream discovered tool calls live into Nimbus orchestration card
      if (typeof onToolCall === 'function') {
        for (const tc of transcript.toolCalls) {
          if (!seenToolIds.has(tc.id)) {
            seenToolIds.add(tc.id);
            onToolCall(tc);
          }
        }
      }

      // Stream real model response text live into Nimbus
      if (transcript.latestReply && transcript.latestReply !== lastStreamed) {
        lastStreamed = transcript.latestReply;
        if (typeof onPartialText === 'function') onPartialText(lastStreamed);
      }

      if (transcript.latestFinalDone) {
        break;
      }

      if (getRes && getRes.ok) {
        const rawGet = await getRes.json();
        const conv = rawGet?.conversation || rawGet;
        const runState = conv?.state?.runState;
        if (runState === 'RUN_STATE_RUNNING') sawRunning = true;
        if (runState === 'RUN_STATE_IDLE' && (sawRunning || lastStreamed || Date.now() - started > 2500)) {
          break;
        }
        if (runState === 'RUN_STATE_CANCELLING') break;
      }
    }

    if (cancelled) {
      return {
        via: 'antigravity-conversation-service',
        conversationId: convId,
        modelTier,
        text: lastStreamed || '_Stopped by user._',
      };
    }

    // One final transcript read right after idle
    const finalRead = await readAntigravityTranscript(convId);
    const finalText = finalRead.latestReply || lastStreamed;

    // Cleanly archive ONLY after the turn has finished (never while active!)
    if (autoArchive && finalText) {
      fetch(`http://${lsAddress}/product.v1.ConversationService/UpdateConversation`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversationId: convId,
          annotations: { archived: true },
        }),
      }).catch(() => {});
    }

    if (!finalText) {
      throw new Error(
        `Antigravity Pro turn (${convId}) finished without a readable text reply. Check your Antigravity window if it is waiting on a confirmation.`
      );
    }

    return {
      via: 'antigravity-conversation-service',
      conversationId: convId,
      modelTier,
      text: finalText,
    };
  }

  // Fallback to `agy` CLI if installed
  try {
    const { stdout, stderr } = await execFileAsync('agy', ['-p', combinedPrompt, '--model', modelTier || 'flash_lite'], {
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    const text = (stdout || stderr || '').trim();
    if (text) return { via: 'antigravity-cli', modelTier, text };
  } catch (err) {
    throw new Error(
      `Antigravity Pro bridge is not connected (${err?.code === 'ENOENT' ? 'launch Nimbus from Antigravity or select GrokBot in the composer' : err.message}).`
    );
  }

  throw new Error('Antigravity Pro returned an empty response.');
}
