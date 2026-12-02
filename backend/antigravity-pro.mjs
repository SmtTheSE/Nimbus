import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

export function getAntigravityMcpConfigPath() {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json');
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
 * Fast Antigravity Pro execution:
 * - Defaults to `flash_lite` / `flash` for sub-second-to-2s Grok-like speed
 * - Immediately archives background Nimbus conversations so they NEVER clutter Antigravity's main sidebar
 * - Polls every 250ms and streams partial transcript text back into Nimbus as soon as it appears
 */
export async function runWithAntigravityPro({
  prompt,
  systemContext = '',
  modelTier = 'flash_lite',
  title = 'Nimbus',
  lsAddressOverride = '',
  csrfTokenOverride = '',
  autoArchive = true,
  onPartialText = null,
}) {
  const lsAddress = lsAddressOverride || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrfToken = csrfTokenOverride || process.env.ANTIGRAVITY_CSRF_TOKEN || '';

  const conciseDirective =
    'Respond concisely and directly (Grok-style: crisp, high-signal, no filler). ' +
    (systemContext ? `Context: ${systemContext}\n\n` : '');
  const combinedPrompt = `${conciseDirective}${prompt}`;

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
        title: `[Nimbus] ${title}`.slice(0, 56),
        model: modelTier || 'flash_lite',
        tags: ['nimbus-bg'],
        prompt: [{ text: combinedPrompt }],
      }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`Antigravity ConversationService HTTP ${createRes.status}: ${errText.slice(0, 260)}`);
    }

    const created = await createRes.json();
    const convId = created?.conversation?.id;
    if (!convId) {
      throw new Error('Antigravity ConversationService returned no conversation ID.');
    }

    // Immediately archive the background conversation so it never clutters Antigravity's sidebar!
    if (autoArchive) {
      fetch(`http://${lsAddress}/product.v1.ConversationService/UpdateConversation`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversationId: convId,
          annotations: { archived: true },
        }),
      }).catch(() => {});
    }

    // Fast 250ms polling + live partial transcript streaming
    const started = Date.now();
    const deadline = started + 90000;
    let lastConv = created.conversation;
    let sawRunning = false;
    let lastStreamed = '';

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));

      const [getRes, partialText] = await Promise.all([
        fetch(`http://${lsAddress}/product.v1.ConversationService/GetConversation`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ conversationId: convId }),
        }).catch(() => null),
        readLastAssistantReplyFromTranscript(convId),
      ]);

      if (partialText && partialText !== lastStreamed) {
        lastStreamed = partialText;
        if (typeof onPartialText === 'function') onPartialText(partialText);
      }

      if (getRes && getRes.ok) {
        lastConv = await getRes.json();
        const runState = lastConv?.state?.runState;
        if (runState === 'RUN_STATE_RUNNING') sawRunning = true;
        if (runState === 'RUN_STATE_IDLE' && (sawRunning || partialText || Date.now() - started > 1800)) {
          break;
        }
        if (runState === 'RUN_STATE_CANCELLING') break;
      }
    }

    // Final read after idle settles
    const finalTranscript = (await readLastAssistantReplyFromTranscript(convId)) || lastStreamed;
    return {
      via: 'antigravity-conversation-service',
      conversationId: convId,
      modelTier,
      text: finalTranscript || lastConv?.state?.summary || 'Done.',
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
      `Antigravity Pro background bridge is not connected (${err?.code === 'ENOENT' ? 'launch Nimbus from Antigravity or install `agy` CLI' : err.message}). ` +
        `Instant OS & daily commands still work at <100ms — or connect local Ollama / Grok in Settings.`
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
    const joined = entry.parts
      .map((p) => (typeof p === 'string' ? p : p?.text || ''))
      .filter(Boolean)
      .join('\n')
      .trim();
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
        // skip
      }
    }
  } catch {
    return null;
  }
  return null;
}
