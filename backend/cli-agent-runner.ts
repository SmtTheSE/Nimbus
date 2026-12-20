import { execFile } from 'node:child_process';
import { classifyError, type ErrorKind } from './antigravity-bot/ls-client.ts';
// Starts npm's .cmd launchers on Windows with their arguments quoted for cmd (plain spawn cannot)
import spawn from 'cross-spawn';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { nodeRuntime } from '../shared/paths.ts';
import { NIMBUS_HUB_MCP_NAME } from './antigravity-mcp.ts';
import { launcherFile } from './hook-command.ts';
import { findCommand, mergePath, toolEnv } from './command-path.ts';
import { CLOUD_VOICE_RULE } from '../shared/voice.ts';
import { classify, type Route } from './antigravity-bot/model-router.ts';
import { bundledCodexPaths, codexArgs, routeChatgpt, parseCodexEvent, writeNimbusProfile, type CodexMcpServer, type CodexSafety } from './chatgpt-engine.ts';

const execFileAsync = promisify(execFile);

export type CliEngineId = 'cli-agy' | 'cli-gemini' | 'cli-grok' | 'cli-claude' | 'cli-codex';
export type SafetyMode = 'strict' | 'smart' | 'auto';

export interface CliSpec {
  id: CliEngineId;
  binary: string;
  name: string;
  tagline: string;
}

export interface DetectedCliAgent extends CliSpec {
  installed: boolean;
  binPath: string | null;
}

/** The slice of a persisted MCP server entry that the runtime MCP config needs. */
export interface RuntimeMcpServerEntry {
  id: string;
  enabled?: boolean;
  transport?: string;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  builtin?: boolean;
}

/** Minimal store surface used here (the full store lives in ./store.ts). */
export interface McpServerStore {
  getState(): { mcpServers?: RuntimeMcpServerEntry[] };
}

type McpConfigEntry =
  | { type: 'http'; url: string; headers?: Record<string, string> }
  | { command: string; args: string[]; env?: Record<string, string> };

export interface CliToolStart {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface CliToolEnd {
  id: string | null;
  name: string | null;
  status: 'error' | 'done';
  output: string;
}

export interface CliRunOptions {
  engineId: string;
  prompt: string;
  systemInstructions?: string;
  /** Done-or-open prep for this turn. Grok and the other CLI bots read it before they act. */
  prepNote?: string;
  safetyMode?: string;
  sessionId?: string | null;
  mcpConfigPath?: string | null;
  model?: string;
  /** Reasoning effort, for engines that take one (ChatGPT). */
  effort?: string;
  /** The kind of work, when it is already known (a turn in a team job). */
  route?: Route;
  onPartialText?: (text: string) => void;
  onToolStart?: (tool: CliToolStart) => void;
  onToolEnd?: (tool: CliToolEnd) => void;
  /** The engine's own to-do list for the job (ChatGPT), for the live checklist. */
  onChecklist?: (items: { content: string; done: boolean }[]) => void;
  registerCancel?: (cancel: () => void) => void;
}

export interface CliRunResult {
  text: string;
  sessionId: string | null;
  cancelled: boolean;
}

interface CliInvocationOptions {
  engineId: string;
  binPath: string;
  prompt: string;
  systemInstructions?: string;
  prepNote?: string;
  safetyMode?: string;
  sessionId?: string | null;
  mcpConfigPath?: string | null;
  model?: string;
  effort?: string;
  route?: Route;
}

interface CliInvocation {
  cmd: string;
  args: string[];
  cwd: string;
  /** Sent on stdin: a whole bot brief is too long for a command line on Windows (32,767 characters). */
  stdin?: string;
}

interface ParsedCliEvent {
  sessionId: string | null;
  deltaText: string;
  replaceText: string;
  toolStart: CliToolStart | null;
  toolEnd: CliToolEnd | null;
  isFinal: boolean;
  errorMessage?: string;
  checklist?: { content: string; done: boolean }[];
}

/**
 * Extended PATH so packaged macOS Nimbus.app (launched via launchd/Spotlight)
 * always finds Homebrew, ~/.grok/bin, ~/.local/bin, ~/.gemini/antigravity/bin, and npm binaries.
 */
export function getEnrichedEnv(): NodeJS.ProcessEnv {
  const home = os.homedir();
  const extraPaths =
    process.platform === 'win32'
      ? [
          path.join(home, '.grok', 'bin'),
          path.join(home, '.local', 'bin'),
          path.join(process.env.APPDATA || '', 'npm'),
        ]
      : [
          path.join(home, '.gemini', 'antigravity', 'bin'),
          path.join(home, '.grok', 'bin'),
          path.join(home, '.local', 'bin'),
          path.join(home, '.bun', 'bin'),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
        ];
  // One PATH key, under the name the environment uses (Windows spells it Path): two would race
  return toolEnv(process.env, mergePath([extraPaths.join(path.delimiter), process.env.PATH || process.env.Path]));
}

const CLI_SPECS: CliSpec[] = [
  {
    id: 'cli-agy',
    binary: 'agy',
    name: 'Antigravity Bot (agy CLI)',
    tagline: 'Signed-in Antigravity Pro headless agent',
  },
  {
    id: 'cli-gemini',
    binary: 'gemini',
    name: 'Gemini Bot (gemini CLI)',
    tagline: 'Signed-in Google account agent + MCP',
  },
  {
    id: 'cli-grok',
    binary: 'grok',
    name: 'Grok (grok CLI)',
    tagline: 'xAI Grok Build streaming agent + MCP',
  },
  {
    id: 'cli-claude',
    binary: 'claude',
    name: 'Claude Bot (claude CLI)',
    tagline: 'Anthropic Claude Code streaming agent + MCP',
  },
  {
    id: 'cli-codex',
    binary: 'codex',
    name: 'ChatGPT',
    tagline: 'Your ChatGPT plan, run quietly through Codex',
  },
];

async function findBinary(binary: string): Promise<string | null> {
  const env = getEnrichedEnv();
  // npm puts a bash script with no ending next to each .cmd on Windows: findCommand takes the .cmd
  const found = findCommand(binary, String(env.PATH || env.Path || ''));
  if (found) return found;
  // ChatGPT's desktop app carries Codex inside it
  if (binary === 'codex') {
    for (const p of bundledCodexPaths()) {
      try {
        await fs.access(p);
        return p;
      } catch {
        // not here
      }
    }
  }
  return null;
}

export async function findCodexBinary(): Promise<string | null> {
  return findBinary('codex');
}

/**
 * Dynamically detects all installed signed-in native coding agent CLIs on this machine.
 */
export async function detectInstalledCliAgents(): Promise<DetectedCliAgent[]> {
  const results = await Promise.all(
    CLI_SPECS.map(async (spec) => {
      const binPath = await findBinary(spec.binary);
      return {
        ...spec,
        installed: Boolean(binPath),
        binPath,
      };
    })
  );
  return results;
}

/**
 * Generates a live runtime MCP config file containing `nimbus-os-control` plus
 * all enabled external Stdio/HTTP MCP servers from Nimbus's MCP Hub.
 */
export async function writeRuntimeMcpConfig(
  dataDir: string,
  store: McpServerStore,
  builtinMcpPath: string
): Promise<string> {
  const mcpServers: Record<string, McpConfigEntry> = {};
  const enabled = (store.getState().mcpServers || []).filter((s) => s.enabled);

  const runtime = nodeRuntime();
  for (const s of enabled.filter((x) => x.builtin)) {
    const resolvedArgs = (s.args || []).map((a) => (a === '__BUILTIN_OS_MCP__' ? builtinMcpPath : a));
    const env = { ...runtime.env, ...(s.env || {}) };
    mcpServers[s.id] = { command: runtime.command, args: resolvedArgs, ...(Object.keys(env).length ? { env } : {}) };
  }
  // Every other server goes through Nimbus's Hub bridge, as it does for Antigravity: the hub holds each
  // account's own sign-in (a second GitHub or Notion account stays apart from the first), finds the
  // program on Windows, and shows approval cards. Listing them here directly would connect without any
  // of that.
  if (enabled.some((x) => !x.builtin)) {
    mcpServers[NIMBUS_HUB_MCP_NAME] = {
      command: runtime.command,
      args: [path.join(path.dirname(builtinMcpPath), 'nimbus-hub-mcp.mjs')],
      ...(Object.keys(runtime.env).length ? { env: runtime.env } : {}),
    };
  }

  const outPath = path.join(dataDir, 'nimbus-runtime-mcp.json');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(outPath, JSON.stringify({ mcpServers }, null, 2) + '\n', 'utf8');
  return outPath;
}

/**
 * Also ensures `~/.gemini/settings.json` has `nimbus-os-control` registered
 * so `gemini` CLI immediately inherits Nimbus's 24-tool OS Control MCP.
 */
export async function ensureGeminiCliMcpRegistered(builtinMcpPath: string): Promise<void> {
  const settingsPath = path.join(os.homedir(), '.gemini', 'settings.json');
  try {
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    // ~/.gemini/settings.json is a third-party file: shape is not ours to guarantee
    let json: any = {};
    try {
      json = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
    } catch {
      json = {};
    }
    if (!json.mcpServers || typeof json.mcpServers !== 'object') json.mcpServers = {};
    // Run by Nimbus's own runtime: a computer without Node (most new Windows users) can still start it
    const rt = nodeRuntime();
    const current = json.mcpServers['nimbus-os-control'];
    const stale = current?.command === 'node' && rt.command !== 'node';
    if (!current || stale) {
      json.mcpServers['nimbus-os-control'] = {
        command: rt.command,
        args: [builtinMcpPath],
        ...(Object.keys(rt.env).length ? { env: rt.env } : {}),
      };
      await fs.writeFile(settingsPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
    }
  } catch {
    // non-fatal if read-only in sandbox
  }
}

let grokMcpChecked = false;
/**
 * Registers Nimbus's OS server with the Grok CLI. Grok takes a command and no environment, so it gets a
 * small launcher that runs the server on Nimbus's own runtime: most computers (new Windows users above
 * all) have no `node` of their own. A registration from an older Nimbus that used `node` is replaced.
 */
export async function ensureGrokCliMcpRegistered(builtinMcpPath: string, dataDir: string): Promise<void> {
  if (grokMcpChecked) return;
  grokMcpChecked = true;
  const grokBin = await findBinary('grok');
  if (!grokBin) return;
  try {
    const rt = nodeRuntime();
    const launcher = launcherFile({ name: 'nimbus-os-control', program: rt.command, script: builtinMcpPath, env: rt.env, dir: path.join(dataDir, 'launchers') });
    const configPath = path.join(os.homedir(), '.grok', 'config.toml');
    const existing = await fs.readFile(configPath, 'utf8').catch(() => '');
    if (existing.includes(launcher) || existing.includes(launcher.replace(/\\/g, '\\\\'))) return;
    if (existing.includes('nimbus-os-control')) await runCli(grokBin, ['mcp', 'remove', 'nimbus-os-control']);
    await runCli(grokBin, ['mcp', 'add', 'nimbus-os-control', '--', launcher]);
  } catch {
    // non-fatal
  }
}

/** Runs a CLI (a .cmd on Windows too) and waits for it, up to 8 s. */
function runCli(bin: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { env: getEnrichedEnv(), windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => child.kill(), 8000);
    child.on('error', () => resolve(-1));
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code ?? -1);
    });
  });
}

const HUMAN_ASSISTANT_RULE =
  'You are Nimbus. Use connected tools and verify results. Ask before outward or irreversible actions; never bypass a denial. ';

/** Voice and prep stay whole. The job text fills whatever room is left under the CLI rules cap. */
export function mergeCliRules(systemInstructions?: string, prepNote?: string): string {
  const head = `${HUMAN_ASSISTANT_RULE}${prepNote ? ` ${prepNote}` : ''}`;
  const tail = ` ${CLOUD_VOICE_RULE}`;
  // Only the optional job description is shortened; holds, verification and reply rules stay whole.
  const room = Math.max(0, 1800 - head.length - tail.length - 1);
  return `${head}${systemInstructions && room ? ` ${systemInstructions.slice(0, room)}` : ''}${tail}`;
}

async function getLightweightCwd(): Promise<string> {
  const dir = path.join(os.tmpdir(), 'nimbus-agent-cwd');
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** Nimbus's tools (the runtime MCP config) in the shape Codex's profile takes. */
async function codexServersFrom(mcpConfigPath?: string | null): Promise<CodexMcpServer[]> {
  if (!mcpConfigPath) return [];
  try {
    const json = JSON.parse(await fs.readFile(mcpConfigPath, 'utf8')) as { mcpServers?: Record<string, McpConfigEntry> };
    return Object.entries(json.mcpServers || {}).map(([id, e]) =>
      'url' in e ? { id, url: e.url, headers: e.headers } : { id, command: e.command, args: e.args, env: e.env }
    );
  } catch {
    return [];
  }
}

/**
 * Builds command + arguments for each native headless streaming CLI agent.
 */
const ROUTING_MODES = ['auto', 'fast', 'max', 'default'];

/**
 * How much a CLI engine thinks and how far it may go on one message, routed the way Antigravity and
 * ChatGPT are: Auto reads the message, Fast keeps it light, Max always goes deep. A model picked by
 * hand is passed as is; a routing mode is never passed as a model name.
 */
export function routeCliTurn(prompt: string, setting: string | undefined, known?: Route): { model: string | null; route: Route; effort: 'low' | 'medium' | 'high' | 'xhigh'; maxTurns: number } {
  const pinned = setting && !ROUTING_MODES.includes(setting) ? setting : null;
  let route = known ?? classify(prompt).route;
  if (setting === 'fast' && route !== 'fast') route = 'task';
  if (setting === 'max' && (route === 'fast' || route === 'task' || route === 'worker')) route = 'deep';
  const plan: Record<Route, { effort: 'low' | 'medium' | 'high'; maxTurns: number }> = {
    fast: { effort: 'low', maxTurns: 8 },
    task: { effort: 'low', maxTurns: 20 },
    write: { effort: 'medium', maxTurns: 12 },
    deep: { effort: 'high', maxTurns: 30 },
    long: { effort: 'high', maxTurns: 60 },
    worker: { effort: 'medium', maxTurns: 40 },
  };
  const { effort, maxTurns } = plan[route];
  return { model: pinned, route, effort: setting === 'max' && effort === 'high' ? 'xhigh' : effort, maxTurns };
}

async function buildCliInvocation({
  engineId,
  binPath,
  prompt,
  systemInstructions,
  prepNote,
  safetyMode,
  sessionId,
  mcpConfigPath,
  model,
  effort,
  route,
}: CliInvocationOptions): Promise<CliInvocation> {
  // Never pass ~ as cwd (prevents CLI agents from indexing the entire home folder!)
  const cwd = await getLightweightCwd();
  const mergedRules = mergeCliRules(systemInstructions, prepNote);

  if (engineId === 'cli-codex') {
    await writeNimbusProfile((['strict', 'smart', 'auto'].includes(String(safetyMode)) ? safetyMode : 'smart') as CodexSafety, await codexServersFrom(mcpConfigPath));
    // A routing mode (Auto / Fast / Max) or no model: route this message here
    const routed = effort && model && !['auto', 'fast', 'max', 'default'].includes(model) ? { model, effort } : routeChatgpt({ prompt, setting: model, route });
    // "-": the message comes on stdin
    const args = codexArgs({ prompt: '-', instructions: '', model: routed.model, effort: routed.effort, sessionId, cwd });
    return { cmd: binPath, args, cwd, stdin: `[Instructions: ${mergedRules}]\n\n${prompt}` };
  }

  if (engineId === 'cli-grok') {
    const perm = safetyMode === 'strict' ? 'default' : safetyMode === 'smart' ? 'acceptEdits' : 'bypassPermissions';
    const turn = routeCliTurn(prompt, model, route);
    const resolvedModel = turn.model ?? 'grok-4.7-build-fast';
    const args = [
      '-p',
      prompt,
      '-m',
      resolvedModel,
      '--output-format',
      'streaming-json',
      '--permission-mode',
      perm,
      '--reasoning-effort',
      turn.effort,
      '--no-plan',
      '--no-memory',
      '--max-turns',
      String(turn.maxTurns),
      '--cwd',
      cwd,
      '--rules',
      mergedRules,
    ];
    if (safetyMode !== 'strict') args.push('--always-approve');
    if (sessionId) args.push('--resume', sessionId);
    return { cmd: binPath, args, cwd };
  }

  if (engineId === 'cli-claude') {
    const perm = safetyMode === 'strict' ? 'default' : safetyMode === 'smart' ? 'acceptEdits' : 'bypassPermissions';
    // The message comes on stdin
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      perm,
      '--append-system-prompt',
      mergedRules,
    ];
    if (mcpConfigPath) args.push('--mcp-config', mcpConfigPath);
    if (sessionId) args.push('--resume', sessionId);
    const claudeModel = routeCliTurn(prompt, model, route).model;
    if (claudeModel) args.push('--model', claudeModel);
    return { cmd: binPath, args, cwd, stdin: prompt };
  }

  if (engineId === 'cli-gemini') {
    const approval = safetyMode === 'strict' ? 'default' : safetyMode === 'smart' ? 'auto_edit' : 'yolo';
    const fullPrompt = `[Instructions: ${mergedRules}]\n\n${prompt}`;
    const args = ['-p', fullPrompt, '-o', 'stream-json', '--approval-mode', approval];
    if (sessionId) args.push('--resume', sessionId);
    const geminiModel = routeCliTurn(prompt, model, route).model;
    if (geminiModel) args.push('-m', geminiModel);
    return { cmd: binPath, args, cwd };
  }

  const fullPrompt = `[Instructions: ${mergedRules}]\n\n${prompt}`;
  const args = ['-p', fullPrompt, '--output-format', 'stream-json'];
  if (safetyMode !== 'strict') args.push('--dangerously-skip-permissions');
  const otherModel = routeCliTurn(prompt, model, route).model;
  if (otherModel) args.push('--model', otherModel);
  return { cmd: binPath, args, cwd };
}

/**
 * Extracts text delta, final text, tool calls, and session_id from any CLI's NDJSON stream line.
 * Handles Claude Code `stream-json`, Grok `streaming-json`, Gemini CLI `stream-json`, and Antigravity `stream-json`.
 */
// `any`: raw NDJSON from four different third-party CLIs
function parseNdjsonEvent(obj: any): ParsedCliEvent | null {
  if (!obj || typeof obj !== 'object') return null;

  const out: ParsedCliEvent = {
    sessionId: obj.session_id || obj.sessionId || obj.conversation_id || null,
    deltaText: '',
    replaceText: '',
    toolStart: null,
    toolEnd: null,
    isFinal: false,
  };

  // Anthropic / Claude / Grok stream_event content_block_delta
  if (obj.type === 'stream_event' && obj.event) {
    const ev = obj.event;
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
      out.deltaText = ev.delta.text;
    } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
      out.toolStart = {
        id: ev.content_block.id || `t_${Date.now()}`,
        name: ev.content_block.name || 'tool',
        args: ev.content_block.input || {},
      };
    }
    return out;
  }

  // Grok Build `streaming-json` primary token event: {"type":"text","data":"Hello"}
  if (obj.type === 'text') {
    if (typeof obj.data === 'string') out.deltaText = obj.data;
    else if (typeof obj.text === 'string') out.deltaText = obj.text;
    return out;
  }

  // Grok Build `streaming-json` end event: {"type":"end","sessionId":"..."}
  if (obj.type === 'end') {
    out.isFinal = true;
    if (obj.sessionId) out.sessionId = obj.sessionId;
    return out;
  }

  // Direct text delta shapes (Grok / Gemini / Agy)
  if (obj.type === 'text_delta' || obj.type === 'content_delta' || obj.type === 'delta') {
    if (typeof obj.data === 'string') out.deltaText = obj.data;
    else if (typeof obj.delta === 'string') out.deltaText = obj.delta;
    else if (typeof obj.text === 'string') out.deltaText = obj.text;
    else if (typeof obj.content === 'string') out.deltaText = obj.content;
    return out;
  }

  // Gemini CLI `message` events (role: assistant, delta: true)
  if (obj.type === 'message' && (obj.role === 'assistant' || obj.role === 'model')) {
    if (typeof obj.content === 'string') {
      if (obj.delta) out.deltaText = obj.content;
      else out.replaceText = obj.content;
    }
    return out;
  }

  // Claude / Grok `assistant` message with content blocks
  if (obj.type === 'assistant' && obj.message) {
    const content = obj.message.content;
    if (typeof content === 'string') {
      out.replaceText = content;
    } else if (Array.isArray(content)) {
      let text = '';
      for (const blk of content) {
        if (blk.type === 'text' && blk.text) text += blk.text;
        if (blk.type === 'tool_use') {
          out.toolStart = {
            id: blk.id || `t_${Date.now()}`,
            name: blk.name || 'tool',
            args: blk.input || {},
          };
        }
      }
      if (text) out.replaceText = text;
    }
    return out;
  }

  // Tool use / tool result events (Gemini / Grok / Claude)
  if (obj.type === 'tool_use' || obj.type === 'tool_call') {
    out.toolStart = {
      id: obj.tool_id || obj.id || `t_${Date.now()}`,
      name: obj.tool_name || obj.name || 'tool',
      args: obj.parameters || obj.input || obj.args || {},
    };
    return out;
  }
  if (obj.type === 'tool_result') {
    out.toolEnd = {
      id: obj.tool_id || obj.id || null,
      name: obj.tool_name || obj.name || null,
      status: obj.status === 'error' || obj.is_error ? 'error' : 'done',
      output:
        typeof obj.output === 'string'
          ? obj.output
          : typeof obj.content === 'string'
            ? obj.content
            : JSON.stringify(obj.output || obj.content || ''),
    };
    return out;
  }

  // Error event (Grok / Claude / Gemini)
  if (obj.type === 'error') {
    out.errorMessage = obj.message || obj.error || JSON.stringify(obj);
    return out;
  }

  // Final result event
  if (obj.type === 'result') {
    out.isFinal = true;
    if (obj.is_error && obj.result) {
      out.errorMessage = String(obj.result);
    } else if (typeof obj.result === 'string' && obj.result.trim()) {
      out.replaceText = obj.result.trim();
    } else if (typeof obj.text === 'string' && obj.text.trim()) {
      out.replaceText = obj.text.trim();
    }
    return out;
  }

  return out;
}

function codexToParsed(e: ReturnType<typeof parseCodexEvent>): ParsedCliEvent | null {
  if (!e) return null;
  // Codex sends whole messages; the latest one is the reply so far
  return { sessionId: e.sessionId, deltaText: '', replaceText: e.replaceText, toolStart: e.toolStart, toolEnd: e.toolEnd, isFinal: e.isFinal || Boolean(e.replaceText), ...(e.errorMessage ? { errorMessage: e.errorMessage } : {}), ...(e.checklist ? { checklist: e.checklist } : {}) };
}

/**
 * Spawns the selected signed-in native agent CLI in headless streaming-JSON mode,
 * streaming live text & tool events directly into Nimbus without leaving the Nimbus UI.
 */
export async function runNativeCliAgent({
  engineId,
  prompt,
  systemInstructions,
  prepNote,
  safetyMode = 'smart',
  sessionId = null,
  mcpConfigPath = null,
  model = 'default',
  effort,
  route,
  onPartialText,
  onToolStart,
  onToolEnd,
  onChecklist,
  registerCancel,
}: CliRunOptions): Promise<CliRunResult> {
  const spec = CLI_SPECS.find((s) => s.id === engineId);
  if (!spec) throw new Error(`Unknown CLI bot engine: ${engineId}`);
  const binPath = await findBinary(spec.binary);
  if (!binPath) {
    throw new Error(`${spec.name} (\`${spec.binary}\`) is not installed on PATH. Pick another detected bot runtime in the composer.`);
  }

  const { cmd, args, cwd, stdin } = await buildCliInvocation({
    engineId,
    binPath,
    prompt,
    systemInstructions,
    prepNote,
    safetyMode,
    sessionId,
    mcpConfigPath,
    model,
    effort,
    route,
  });

  return new Promise<CliRunResult>((resolve, reject) => {
    const env = getEnrichedEnv();
    const child = spawn(cmd, args, {
      cwd,
      env,
      stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }) as unknown as import('node:child_process').ChildProcessWithoutNullStreams;
    if (stdin !== undefined) {
      child.stdin.on('error', () => {}); // an engine that exits early closes the pipe
      child.stdin.end(stdin);
    }

    let cancelled = false;
    if (typeof registerCancel === 'function') {
      registerCancel(() => {
        cancelled = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      });
    }

    // An engine that says nothing for this long is stuck (a hidden login or permission prompt, a dead
    // connection): stop it and say so, so the chat and any lead waiting on it never show "working" for ever.
    let idleOut = false;
    let idle: NodeJS.Timeout | undefined;
    const quiet = (): void => {
      if (idle) clearTimeout(idle);
      idle = setTimeout(() => {
        idleOut = true;
        try { child.kill('SIGTERM'); } catch { /* gone */ }
        setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 5000).unref();
      }, CLI_IDLE_LIMIT_MS);
      idle.unref?.();
    };
    quiet();

    let stdoutBuf = '';
    let stderrText = '';
    let streamError = '';
    let accumulatedText = '';
    let plainFallback = '';
    let discoveredSessionId: string | null = sessionId;

    const handleLine = (line: string): void => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (!trimmed.startsWith('{')) {
        plainFallback += (plainFallback ? '\n' : '') + trimmed;
        if (!accumulatedText && typeof onPartialText === 'function') {
          onPartialText(plainFallback);
        }
        return;
      }
      try {
        const obj = JSON.parse(trimmed);
        const parsed = engineId === 'cli-codex' ? codexToParsed(parseCodexEvent(obj)) : parseNdjsonEvent(obj);
        if (!parsed) return;
        if (parsed.sessionId) discoveredSessionId = parsed.sessionId;
        if (parsed.errorMessage) {
          streamError = parsed.errorMessage;
          return;
        }
        if (parsed.toolStart && typeof onToolStart === 'function') {
          onToolStart(parsed.toolStart);
        }
        if (parsed.toolEnd && typeof onToolEnd === 'function') {
          onToolEnd(parsed.toolEnd);
        }
        if (parsed.checklist?.length && typeof onChecklist === 'function') onChecklist(parsed.checklist);
        if (parsed.deltaText) {
          accumulatedText += parsed.deltaText;
          if (typeof onPartialText === 'function') onPartialText(accumulatedText);
        } else if (parsed.replaceText) {
          if (parsed.isFinal || parsed.replaceText.length >= accumulatedText.length) {
            accumulatedText = parsed.replaceText;
            if (typeof onPartialText === 'function') onPartialText(accumulatedText);
          }
        }
      } catch {
        plainFallback += (plainFallback ? '\n' : '') + trimmed;
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      quiet();
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() || '';
      for (const l of lines) handleLine(l);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrText += chunk.toString('utf8');
    });

    child.on('error', (err) => { if (idle) clearTimeout(idle); reject(err); });

    child.on('close', (code) => {
      if (idle) clearTimeout(idle);
      if (stdoutBuf.trim()) handleLine(stdoutBuf);
      const finalText = (accumulatedText || plainFallback).trim();
      if (idleOut && !cancelled) {
        return reject(new Error(`${spec.name} stopped answering for ${Math.round(CLI_IDLE_LIMIT_MS / 60000)} minutes, so Nimbus stopped this turn. Say "continue" to try again.`));
      }
      if (cancelled) {
        return resolve({
          text: finalText || 'Stopped.',
          sessionId: discoveredSessionId,
          cancelled: true,
        });
      }
      if (streamError && !accumulatedText) {
        return reject(new Error(engineId === "cli-codex" ? streamError : `${spec.name}: ${streamError}`));
      }
      if (code !== 0 && !finalText) {
        return reject(new Error(`${spec.binary} exited ${code}: ${stderrText.trim().slice(0, 320) || 'no output'}`));
      }
      resolve({
        text: finalText || 'Done.',
        sessionId: discoveredSessionId,
        cancelled: false,
      });
    });
  });
}

/** How long an engine may say nothing before its turn is stopped. */
export const CLI_IDLE_LIMIT_MS = 10 * 60 * 1000;

const ENGINE_NAMES: Record<string, string> = {
  'cli-agy': 'Antigravity',
  'cli-gemini': 'Gemini',
  'cli-grok': 'Grok',
  'cli-claude': 'Claude',
  'cli-codex': 'ChatGPT',
};

/**
 * An engine's failure, said the way an Antigravity bot says it: what happened and what to do,
 * naming the engine the user picked. `retry` is true for a busy service or a dropped connection.
 */
export function cliFailure(engineId: string, message: unknown): { kind: ErrorKind; text: string; retry: boolean } {
  // The command-line tools' own sign-in wording: "Not logged in", "Please run /login", "Invalid API key"
  const kind: ErrorKind = /not logged in|\/login\b|please log ?in|invalid api key|unauthori[sz]ed|authentication (failed|required)/i.test(String(message || ''))
    ? 'auth'
    : classifyError(message);
  const engine = ENGINE_NAMES[engineId] || 'the engine';
  const text: Record<ErrorKind, string> = {
    quota: `Your ${engine} usage limit has been reached. Please try again after it resets.`,
    auth: `Please sign in to ${engine} on this computer, then try again.`,
    overloaded: `${engine} is busy. Please try again in a minute.`,
    network: 'The connection was lost. Check your internet connection, then try again.',
    model_access: 'That model is not available for your account. Choose another in Settings.',
    model: 'I could not finish that. Please try again.',
  };
  return { kind, text: text[kind], retry: kind === 'overloaded' || kind === 'network' };
}
