import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { nodeRuntime } from '../shared/paths.ts';

import { discoverLanguageServer } from './antigravity-bot/ls-client.ts';

const execFileAsync = promisify(execFile);

export type IntegrationKind = 'plugin' | 'plugin-cli' | 'mcp';

/** One installed Antigravity customization (plugin, plugin with a CLI, or registered MCP server). */
export interface AntigravityIntegration {
  id: string;
  name: string;
  category: string;
  kind: IntegrationKind;
  cli: string | null;
  transport?: 'http' | 'stdio';
  connected: boolean;
}

interface PluginMeta {
  label: string;
  category: string;
  cli?: string;
}

/** `~/.gemini/antigravity/mcp_config.json` (owned by Antigravity; only `mcpServers` is read/written here). */
interface AntigravityMcpConfig {
  mcpServers?: Record<string, { command?: string; args?: string[]; url?: string } | null>;
  [key: string]: unknown;
}

export interface AntigravityProStatus {
  agyInstalled: boolean;
  agyPath: string | null;
  conversationServiceReady: boolean;
  conversationServiceError: string | null;
  lsAddress: string | null;
  lsSource: string | null;
  lsVersion: string | null;
  mcpConfigPath: string;
  mcpRegistered: boolean;
  existingServers: string[];
  integrations: AntigravityIntegration[];
  builtinMcpPath: string;
  ready: boolean;
}

export interface LsOverrides {
  lsAddress?: string;
  csrfToken?: string;
}

export interface RegisterMcpResult {
  ok: true;
  configPath: string;
  mcpServers: string[];
}

/** A tool call read from the Antigravity transcript. */
export interface AgyToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'done' | 'running';
}

interface TranscriptSummary {
  latestReply: string;
  latestReplyStep: number;
  latestFinalDone: boolean;
  toolCalls: AgyToolCall[];
  waitingOnSubagent: boolean;
  lastSubagentInvokeStep: number;
}

/** One line of Antigravity's `transcript.jsonl` (fields this parser reads). */
interface TranscriptEntry {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  content?: unknown;
  tool_calls?: Array<{ name?: string; args?: Record<string, unknown> }>;
}

export interface RunWithAntigravityProOptions {
  prompt: string;
  systemContext?: string;
  historyContext?: string;
  enabledIntegrations?: string[];
  modelTier?: string;
  title?: string;
  lsAddressOverride?: string;
  csrfTokenOverride?: string;
  autoArchive?: boolean;
  onPartialText?: ((text: string) => void) | null;
  onToolCall?: ((toolCall: AgyToolCall) => void) | null;
  registerCancel?: ((cancel: () => void) => void) | null;
}

export interface AntigravityProResult {
  via: 'antigravity-conversation-service' | 'antigravity-cli';
  conversationId?: string;
  modelTier: string;
  text: string;
  lastReplyStep?: number;
  stillWaitingSubagent?: boolean;
}

export function getAntigravityMcpConfigPath(): string {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json');
}

const FRIENDLY_PLUGIN_META: Record<string, PluginMeta> = {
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
export async function discoverAntigravityCustomizations(): Promise<AntigravityIntegration[]> {
  const pluginsDir = path.join(os.homedir(), '.gemini', 'config', 'plugins');
  const binDir = path.join(os.homedir(), '.gemini', 'antigravity', 'bin');
  const mcpConfigPath = getAntigravityMcpConfigPath();

  const binEntries = new Set<string>(await fs.readdir(binDir).catch((): string[] => []));
  const pluginDirs = await fs.readdir(pluginsDir, { withFileTypes: true }).catch(() => []);
  const integrations: AntigravityIntegration[] = [];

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
      cli: hasCli ? meta!.cli! : null,
      connected: true,
    });
  }

  // Also include every custom MCP server registered in `~/.gemini/antigravity/mcp_config.json`
  try {
    const raw = await fs.readFile(mcpConfigPath, 'utf8');
    const json = JSON.parse(raw) as AntigravityMcpConfig;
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

  // Sort Google Workspace & Connected MCPs first for clarity
  const rank: Record<string, number> = { 'Google Workspace': 0, 'Connected MCP': 1, 'Database & Cloud': 2, 'Browser & Dev': 3 };
  integrations.sort((a, b) => (rank[a.category] ?? 9) - (rank[b.category] ?? 9) || a.name.localeCompare(b.name));
  return integrations;
}

export async function detectAntigravityProStatus(builtinMcpPath: string, overrides: LsOverrides = {}): Promise<AntigravityProStatus> {
  let agyPath: string | null = null;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['agy'], { timeout: 2500, windowsHide: true });
    agyPath = stdout.trim().split(/\r?\n/)[0] || null;
  } catch {
    agyPath = null;
  }

  // Zero-config: settings/env override, then Antigravity's hub daemon files, then a running language_server
  const client = await discoverLanguageServer({
    address: overrides.lsAddress || '',
    csrfToken: overrides.csrfToken || '',
  }).catch(() => null);
  const lsAddress = client?.address || '';
  const conversationServiceReady = Boolean(client);
  const conversationServiceError = client
    ? null
    : 'Antigravity is not running (open the Antigravity app, signed in to your Google AI Pro account)';

  const configPath = getAntigravityMcpConfigPath();
  let mcpRegistered = false;
  let existingServers: string[] = [];
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const json = JSON.parse(raw) as AntigravityMcpConfig;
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
    lsSource: client?.source || null,
    lsVersion: client?.lsVersion || null,
    mcpConfigPath: configPath,
    mcpRegistered,
    existingServers,
    integrations,
    builtinMcpPath,
    ready: Boolean(conversationServiceReady || agyPath),
  };
}

export async function registerNimbusMcpInAntigravity(builtinMcpPath: string): Promise<RegisterMcpResult> {
  const configPath = getAntigravityMcpConfigPath();
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  let json: AntigravityMcpConfig = {};
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    json = JSON.parse(raw) as AntigravityMcpConfig;
  } catch {
    json = {};
  }
  if (!json.mcpServers || typeof json.mcpServers !== 'object') {
    json.mcpServers = {};
  }
  const runtime = nodeRuntime();
  json.mcpServers['nimbus-os-control'] = {
    command: runtime.command,
    args: [builtinMcpPath],
    ...(Object.keys(runtime.env).length ? { env: runtime.env } : {}),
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
async function readAntigravityTranscript(conversationId: string): Promise<TranscriptSummary> {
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
    const toolCalls: AgyToolCall[] = [];
    let latestReply = '';
    let latestReplyStep = -1;
    let latestFinalDone = false;
    let lastSubagentInvokeStep = -1;
    let lastSystemMessageStep = -1;

    for (const line of lines) {
      if (!line.trim()) continue;
      let entry: TranscriptEntry;
      try {
        entry = JSON.parse(line) as TranscriptEntry;
      } catch {
        continue;
      }
      const stepIdx = typeof entry.step_index === 'number' ? entry.step_index : -1;

      // Track subagent completion / system wakeup messages arriving after invoke_subagent
      if (entry.source === 'SYSTEM' || entry.type === 'SYSTEM_MESSAGE' || entry.type === 'SUBAGENT_RESULT') {
        if (stepIdx > lastSystemMessageStep) lastSystemMessageStep = stepIdx;
      }
      if (
        entry.source === 'USER_EXPLICIT' &&
        typeof entry.content === 'string' &&
        entry.content.includes('SYSTEM_MESSAGE')
      ) {
        if (stepIdx > lastSystemMessageStep) lastSystemMessageStep = stepIdx;
      }

      if (entry.source === 'MODEL' && entry.type === 'PLANNER_RESPONSE') {
        if (Array.isArray(entry.tool_calls)) {
          for (let i = 0; i < entry.tool_calls.length; i++) {
            const tc = entry.tool_calls[i];
            if (tc.name === 'invoke_subagent' || tc.name === 'run_workflow') {
              lastSubagentInvokeStep = stepIdx;
            }
            toolCalls.push({
              id: `agy_${stepIdx}_${i}`,
              name: tc.name || 'tool',
              args: tc.args || {},
              status: entry.status === 'DONE' ? 'done' : 'running',
            });
          }
        }
        if (typeof entry.content === 'string' && entry.content.trim()) {
          latestReply = entry.content.trim();
          latestReplyStep = stepIdx;
          latestFinalDone = entry.status === 'DONE' && (!entry.tool_calls || entry.tool_calls.length === 0);
        }
      }
    }

    const waitingOnSubagent =
      lastSubagentInvokeStep >= 0 &&
      latestReplyStep <= lastSubagentInvokeStep + 2 &&
      lastSystemMessageStep <= lastSubagentInvokeStep;

    return {
      latestReply,
      latestReplyStep,
      latestFinalDone,
      toolCalls,
      waitingOnSubagent,
      lastSubagentInvokeStep,
    };
  } catch {
    return {
      latestReply: '',
      latestReplyStep: -1,
      latestFinalDone: false,
      toolCalls: [],
      waitingOnSubagent: false,
      lastSubagentInvokeStep: -1,
    };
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
}: RunWithAntigravityProOptions): Promise<AntigravityProResult> {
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
    `Complete the full task end-to-end before giving your final reply (prefer direct tool calls over background subagents when possible, and if a subagent is needed wait for its result and deliver the final result/link). ` +
    `Respond in concise, warm, direct human language without dumping raw shell logs. ` +
    `${systemContext ? `Bot instructions: ${systemContext.slice(0, 260)}` : ''}]`;

  if (lsAddress && csrfToken) {
    const headers: Record<string, string> = {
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

    const created = (await createRes.json()) as { conversation?: { id?: string }; id?: string };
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
    const deadline = started + 180000; // up to 3 min for complex multi-step browser/Sheet tasks
    let sawRunning = false;
    let lastStreamed = '';
    let lastReplyStepSeen = -1;
    let idleStreak = 0;
    const seenToolIds = new Set<string>();

    while (Date.now() < deadline && !cancelled) {
      await new Promise((r) => setTimeout(r, 300));

      const [getRes, transcript] = await Promise.all([
        fetch(`http://${lsAddress}/product.v1.ConversationService/GetConversation`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ conversationId: convId }),
        }).catch(() => null),
        readAntigravityTranscript(convId),
      ]);

      // Stream discovered tool calls live into Nimbus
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
        lastReplyStepSeen = transcript.latestReplyStep;
        idleStreak = 0;
        if (typeof onPartialText === 'function') onPartialText(lastStreamed);
      }

      let runState: string | null = null;
      if (getRes && getRes.ok) {
        // Raw ConversationService payload (Antigravity-defined shape)
        const rawGet: any = await getRes.json();
        const conv = rawGet?.conversation || rawGet;
        runState = conv?.state?.runState || null;
        if (runState === 'RUN_STATE_RUNNING') {
          sawRunning = true;
          idleStreak = 0;
        }
      }

      if (runState === 'RUN_STATE_CANCELLING') break;

      // If a subagent was just invoked, DO NOT break on the interim "On it!" message — wait for the subagent result!
      if (transcript.waitingOnSubagent) {
        if (runState === 'RUN_STATE_IDLE') {
          idleStreak += 1;
          // Wait up to ~90s of idle for subagent callback before returning interim text with a follow-up watcher
          if (idleStreak > 300) break;
        }
        continue;
      }

      if (transcript.latestFinalDone && runState !== 'RUN_STATE_RUNNING') {
        break;
      }

      if (runState === 'RUN_STATE_IDLE' && (sawRunning || lastStreamed || Date.now() - started > 3000)) {
        idleStreak += 1;
        // Brief settle (600ms) so multi-step turns don't cut off prematurely
        if (idleStreak >= 2) break;
      }
    }

    if (cancelled) {
      return {
        via: 'antigravity-conversation-service',
        conversationId: convId,
        modelTier,
        text: lastStreamed || '_Stopped by user._',
        stillWaitingSubagent: false,
      };
    }

    const finalRead = await readAntigravityTranscript(convId);
    const finalText = finalRead.latestReply || lastStreamed;

    // Only archive after completion if NO subagent is still pending
    if (autoArchive && finalText && !finalRead.waitingOnSubagent) {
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
      lastReplyStep: finalRead.latestReplyStep || lastReplyStepSeen,
      stillWaitingSubagent: finalRead.waitingOnSubagent,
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
  } catch (caught) {
    const err = caught as NodeJS.ErrnoException;
    throw new Error(
      `Antigravity Pro bridge is not connected (${err?.code === 'ENOENT' ? 'open the Antigravity app or pick another engine in the composer' : err.message}).`
    );
  }

  throw new Error('Antigravity Pro returned an empty response.');
}
