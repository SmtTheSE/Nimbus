/**
 * Nimbus's own Antigravity engine: `agy acp`, Antigravity's headless agent, spoken to over the Agent
 * Client Protocol (JSON-RPC, one message per line on stdin/stdout). With it, bots run without the
 * Antigravity app open. These are the engine's rules that need no process: framing, how a held
 * permission request looks to the bot, which option answers it, and where the engine's language
 * server listens. Pure and deterministic: see tests/acp-engine.test.ts.
 */

/** Splits what arrived on stdout into whole lines; the unfinished tail waits for more. */
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  return { lines: parts.map((l) => l.replace(/\r$/, '')).filter((l) => l.trim()), rest };
}

/** One option in a permission request ("allow_once", "allow_always", "reject_once", ...). */
export interface PermissionOption {
  optionId: string;
  name?: string;
  kind?: string;
}

/** What the engine sends when a tool call needs the user's OK (session/request_permission). */
export interface PermissionRequest {
  sessionId?: string;
  toolCall?: {
    toolCallId?: string;
    name?: string;
    title?: string;
    kind?: string;
    args?: Record<string, unknown>;
    rawInput?: Record<string, unknown>;
  };
  options?: PermissionOption[];
  _meta?: { antigravity?: { autoReview?: { trigger?: { type?: string; detail?: string } } } };
}

/**
 * A held request as the bot reads held steps from the app's language server (findPendingApproval):
 * status WAITING, the command or MCP tool it would run, and an index the answer is matched by.
 */
export function heldStepFor(req: PermissionRequest, stepIndex: number): Record<string, unknown> {
  const call = req.toolCall || {};
  const args = (call.args || call.rawInput || {}) as Record<string, unknown>;
  const name = String(call.name || '');
  const command = String(args.CommandLine ?? args.commandLine ?? '');
  const server = String(args.ServerName ?? args.serverName ?? '');
  const tool = String(args.ToolName ?? args.toolName ?? '');
  const reason = String(req._meta?.antigravity?.autoReview?.trigger?.detail || '');
  const resource = command
    ? { action: 'command', target: command }
    : server && tool
      ? { action: 'mcp', target: `${server}/${tool}`, args: args.Arguments ?? args.arguments }
      : { action: (name || call.kind || 'tool').toLowerCase(), target: String(call.title || '') };
  return {
    status: 'CORTEX_STEP_STATUS_WAITING',
    type: command ? 'CORTEX_STEP_TYPE_RUN_COMMAND' : `CORTEX_STEP_TYPE_${(name || 'tool').toUpperCase()}`,
    ...(command ? { runCommand: { commandLine: command } } : {}),
    requestedInteraction: { permission: { resource, actionDescription: String(call.title || ''), reason } },
    metadata: { sourceTrajectoryStepInfo: { stepIndex, trajectoryId: String(call.toolCallId || '') } },
  };
}

/**
 * The option that carries the user's answer: "allow for this conversation" when asked and offered,
 * else allow once; a "no" is reject once. Null when the request offers nothing that fits.
 */
export function optionFor(options: readonly PermissionOption[] | undefined, allow: boolean, always = false): string | null {
  const list = Array.isArray(options) ? options : [];
  const byKind = (kind: string) => list.find((o) => o?.kind === kind)?.optionId;
  if (allow) return (always && byKind('allow_always')) || byKind('allow_once') || byKind('allow_always') || list.find((o) => /^allow/i.test(o?.optionId || ''))?.optionId || null;
  return byKind('reject_once') || byKind('reject_always') || list.find((o) => /^(deny|reject)/i.test(o?.optionId || ''))?.optionId || null;
}

/** The engine's language server prints the port it serves plain HTTP on; quota and account reads use it. */
export function httpPortFromLog(text: string): number | null {
  let port: number | null = null;
  for (const m of text.matchAll(/listening on (?:random )?port at (\d{2,5}) for HTTP\b(?!S)/g)) port = Number(m[1]);
  return port && port < 65536 ? port : null;
}

/**
 * The token the engine's language server asks its local programs for (1.6.1 and later), from the file the
 * engine writes for them. Only the file of this very engine counts: same process, same port.
 */
export function lsTokenFrom(text: string, pid: number, port: number): string | null {
  try {
    const d = JSON.parse(text) as { pid?: unknown; httpPort?: unknown; csrfToken?: unknown };
    return d.pid === pid && d.httpPort === port && typeof d.csrfToken === 'string' && /^[\x21-\x7e]{1,512}$/.test(d.csrfToken) ? d.csrfToken : null;
  } catch {
    return null;
  }
}

/** True when the language server refused Nimbus itself, which says nothing about the Google sign-in. */
export function isRefusedProgram(message: string): boolean {
  return /csrf/i.test(message);
}

/** The key Antigravity's plugin manifests (binaries.json) use for this computer. */
export function pluginPlatformKey(platform: string, arch: string): string | null {
  const os = platform === 'darwin' ? 'darwin' : platform === 'win32' ? 'windows' : platform === 'linux' ? 'linux' : null;
  const cpu = arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'amd64' : null;
  return os && cpu ? `${os}_${cpu}` : null;
}

/**
 * Plugin binaries (Gmail, Calendar, Drive, Docs, Sheets) the engine would otherwise download on
 * first use, one by one, minutes each: copied from the app's verified copies instead. A copy is made
 * only when the app's file has exactly the digest the plugin's manifest pins for this computer, and
 * the engine's own copy is missing or wrong; the engine checks the digest again before it runs one.
 */
export function pluginsToSeed(
  plugins: readonly { name: string; expected: string | null; appDigest: string | null; engineDigest: string | null }[],
): string[] {
  return plugins
    .filter((p) => p.expected && /^[a-f0-9]{64}$/.test(p.expected) && p.appDigest === p.expected && p.engineDigest !== p.expected)
    .map((p) => p.name);
}

/** "gemini-4-neon-high" style models the engine lists, from session/new or session/load. */
export function engineModels(result: unknown): string[] {
  const list = (result as { models?: { availableModels?: unknown } } | null)?.models?.availableModels;
  if (!Array.isArray(list)) return [];
  return list.map((m) => (m as { modelId?: unknown })?.modelId).filter((id): id is string => typeof id === 'string' && /^[\w.-]{1,80}$/.test(id));
}

/** True when an engine error means the user is not signed in to Antigravity. */
export function isSignInError(message: string): boolean {
  return !isRefusedProgram(message) && /not logged in|log ?in with google|unauthenticated|auth(entication)? required|sign.?in/i.test(message);
}
