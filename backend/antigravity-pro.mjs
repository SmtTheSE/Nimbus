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
 * Inspect available official Antigravity Pro connections on this machine:
 * 1. Antigravity CLI (`agy`) authenticated with user's Antigravity Pro Google account
 * 2. Official local Antigravity ConversationService (via ANTIGRAVITY_LS_ADDRESS + ANTIGRAVITY_CSRF_TOKEN)
 * 3. Whether `nimbus-os-control` MCP is already registered in `~/.gemini/antigravity/mcp_config.json`
 */
export async function detectAntigravityProStatus(builtinMcpPath) {
  let agyPath = null;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['agy'], { timeout: 3000 });
    agyPath = stdout.trim().split(/\r?\n/)[0] || null;
  } catch {
    agyPath = null;
  }

  const lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const hasCsrf = Boolean(process.env.ANTIGRAVITY_CSRF_TOKEN);
  const conversationServiceReady = Boolean(lsAddress && hasCsrf);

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
    lsAddress: lsAddress || null,
    mcpConfigPath: configPath,
    mcpRegistered,
    existingServers,
    builtinMcpPath,
    ready: Boolean(agyPath || conversationServiceReady),
  };
}

/**
 * Safely register `nimbus-os-control` into `~/.gemini/antigravity/mcp_config.json`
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
 * Send a prompt through the user's signed-in Antigravity Pro account using
 * official ConversationService (when running under Antigravity) or `agy` CLI.
 */
export async function runWithAntigravityPro({
  prompt,
  systemContext = '',
  modelTier = 'pro', // 'pro' | 'flash' | 'flash_lite'
  title = 'Nimbus Cloud Task',
  lsAddressOverride = '',
  csrfTokenOverride = '',
}) {
  const lsAddress = lsAddressOverride || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrfToken = csrfTokenOverride || process.env.ANTIGRAVITY_CSRF_TOKEN || '';

  const combinedPrompt = systemContext
    ? `[Nimbus Context]\n${systemContext}\n\n[User Request]\n${prompt}`
    : prompt;

  // Path 1: Official Antigravity ConversationService (HTTP+JSON Connect protocol)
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
      throw new Error('Antigravity ConversationService did not return a conversation ID.');
    }

    // Poll GetConversation until idle (up to 90s)
    const deadline = Date.now() + 90000;
    let lastConv = created.conversation;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1200));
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
        if (runState === 'RUN_STATE_IDLE' || runState === 'RUN_STATE_CANCELLING') {
          break;
        }
      }
    }

    // Attempt to read final assistant text from local Antigravity conversation transcript
    const transcriptReply = await readLastAssistantReplyFromTranscript(convId);
    return {
      via: 'antigravity-conversation-service',
      conversationId: convId,
      modelTier,
      text:
        transcriptReply ||
        lastConv?.state?.summary ||
        `Dispatched to your Antigravity Pro session (\`${convId}\`). Check Antigravity to view the live turn.`,
    };
  }

  // Path 2: Official Antigravity CLI (`agy`) authenticated with user's Pro account
  try {
    const { stdout, stderr } = await execFileAsync('agy', ['-p', combinedPrompt, '--model', modelTier], {
      timeout: 90000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    const text = (stdout || stderr || '').trim();
    if (text) {
      return {
        via: 'antigravity-cli',
        modelTier,
        text,
      };
    }
  } catch (err) {
    throw new Error(
      `Antigravity Pro CLI (\`agy\`) is not connected yet (${err?.code === 'ENOENT' ? '`agy` not found in PATH' : err.message}). ` +
        `Click "Connect Antigravity Pro" in Settings or switch to Instant OS Router / Grok / Ollama.`
    );
  }

  throw new Error('Antigravity Pro returned an empty response.');
}

async function readLastAssistantReplyFromTranscript(conversationId) {
  const candidates = [
    path.join(os.homedir(), '.gemini', 'antigravity', 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl'),
  ];
  for (const file of candidates) {
    try {
      const raw = await fs.readFile(file, 'utf8');
      const lines = raw.trim().split('\n').reverse();
      for (const line of lines) {
        try {
          const item = JSON.parse(line);
          const role = item.role || item.author || item.type;
          const text =
            typeof item.text === 'string'
              ? item.text
              : typeof item.content === 'string'
                ? item.content
                : Array.isArray(item.parts)
                  ? item.parts.map((p) => p.text).filter(Boolean).join('\n')
                  : '';
          if (text && String(role).toLowerCase().includes('model') || String(role).toLowerCase().includes('assistant')) {
            return text;
          }
        } catch {
          // skip line
        }
      }
    } catch {
      // file not found yet
    }
  }
  return null;
}
