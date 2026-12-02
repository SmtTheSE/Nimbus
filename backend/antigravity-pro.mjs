import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

export function getAntigravityMcpConfigPath() {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json');
}

/**
 * Live check of official Antigravity Pro connectivity on this machine:
 * 1. Verifies whether `agy` CLI is installed on PATH.
 * 2. Actively pings Antigravity `ConversationService/ListConversations` when address & CSRF token exist.
 * 3. Checks whether `nimbus-os-control` is registered in `~/.gemini/antigravity/mcp_config.json`.
 */
export async function detectAntigravityProStatus(builtinMcpPath, overrides = {}) {
  let agyPath = null;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['agy'], { timeout: 3000, windowsHide: true });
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
      const timer = setTimeout(() => controller.abort(), 3000);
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

  return {
    agyInstalled: Boolean(agyPath),
    agyPath,
    conversationServiceReady,
    conversationServiceError,
    lsAddress: lsAddress || null,
    mcpConfigPath: configPath,
    mcpRegistered,
    existingServers,
    builtinMcpPath,
    ready: Boolean(conversationServiceReady || agyPath),
  };
}

/**
 * Safely register `nimbus-os-control` into `~/.gemini/antigravity/mcp_config.json`,
 * preserving all existing user MCP servers.
 */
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
 * Execute a real turn through the user's signed-in Antigravity Pro account via
 * official ConversationService or `agy` CLI.
 */
export async function runWithAntigravityPro({
  prompt,
  systemContext = '',
  modelTier = 'pro',
  title = 'Nimbus Task',
  lsAddressOverride = '',
  csrfTokenOverride = '',
}) {
  const lsAddress = lsAddressOverride || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrfToken = csrfTokenOverride || process.env.ANTIGRAVITY_CSRF_TOKEN || '';

  const combinedPrompt = systemContext
    ? `[Context]\n${systemContext}\n\n[Request]\n${prompt}`
    : prompt;

  if (lsAddress && csrfToken) {
    const createRes = await fetch(`http://${lsAddress}/product.v1.ConversationService/CreateConversation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        title: title.slice(0, 60),
        model: modelTier,
        tags: ['nimbus-orchestrator'],
        prompt: [{ text: combinedPrompt }],
      }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`Antigravity ConversationService HTTP ${createRes.status}: ${errText.slice(0, 300)}`);
    }

    const created = await createRes.json();
    const convId = created?.conversation?.id;
    if (!convId) {
      throw new Error('Antigravity ConversationService returned no conversation ID.');
    }

    const deadline = Date.now() + 120000;
    let lastConv = created.conversation;
    let sawRunning = false;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      const getRes = await fetch(`http://${lsAddress}/product.v1.ConversationService/GetConversation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken,
        },
        body: JSON.stringify({ conversationId: convId }),
      });
      if (getRes.ok) {
        lastConv = await getRes.json();
        const runState = lastConv?.state?.runState;
        if (runState === 'RUN_STATE_RUNNING') sawRunning = true;
        if (runState === 'RUN_STATE_IDLE' && (sawRunning || Date.now() - (deadline - 120000) > 2500)) {
          break;
        }
        if (runState === 'RUN_STATE_CANCELLING') break;
      }
    }

    const transcriptReply = await readLastAssistantReplyFromTranscript(convId);
    return {
      via: 'antigravity-conversation-service',
      conversationId: convId,
      modelTier,
      text:
        transcriptReply ||
        lastConv?.state?.summary ||
        `Completed in Antigravity Pro session (\`${convId}\`).`,
    };
  }

  try {
    const { stdout, stderr } = await execFileAsync('agy', ['-p', combinedPrompt, '--model', modelTier], {
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    const text = (stdout || stderr || '').trim();
    if (text) {
      return { via: 'antigravity-cli', modelTier, text };
    }
  } catch (err) {
    throw new Error(
      `Antigravity Pro session is not reachable (${err?.code === 'ENOENT' ? '`agy` CLI not on PATH and no live Antigravity ConversationService env detected' : err.message}). ` +
        `Launch Nimbus from Antigravity or sign in via \`agy\`, or switch providers in Settings.`
    );
  }

  throw new Error('Antigravity Pro returned an empty response.');
}

function extractTextFromTranscriptEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const roleStr = String(entry.role || entry.author || entry.sender || entry.type || '').toLowerCase();
  const isAssistant =
    roleStr.includes('model') ||
    roleStr.includes('assistant') ||
    roleStr.includes('agent') ||
    entry.kind === 'assistant_message';
  if (!isAssistant) return null;

  if (typeof entry.text === 'string' && entry.text.trim()) return entry.text.trim();
  if (typeof entry.content === 'string' && entry.content.trim()) return entry.content.trim();
  if (typeof entry.message === 'string' && entry.message.trim()) return entry.message.trim();
  if (entry.message && typeof entry.message.content === 'string' && entry.message.content.trim()) {
    return entry.message.content.trim();
  }
  if (Array.isArray(entry.parts)) {
    const joined = entry.parts.map((p) => (typeof p === 'string' ? p : p?.text || '')).filter(Boolean).join('\n').trim();
    if (joined) return joined;
  }
  return null;
}

async function readLastAssistantReplyFromTranscript(conversationId) {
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
    const lines = raw.trim().split('\n').reverse();
    for (const line of lines) {
      try {
        const text = extractTextFromTranscriptEntry(JSON.parse(line));
        if (text) return text;
      } catch {
        // skip malformed line
      }
    }
  } catch {
    return null;
  }
  return null;
}
