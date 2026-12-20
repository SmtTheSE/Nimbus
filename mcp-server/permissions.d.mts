/** Types for permissions.mjs (the shared Nimbus device-permission engine). */

export type PermissionMode = 'always' | 'ask' | 'never';
export type PermissionKey =
  | 'files.read'
  | 'files.change'
  | 'shell.run'
  | 'mail.read'
  | 'mail.send'
  | 'messages.read'
  | 'messages.send'
  | 'computer.see'
  | 'computer.control';
export type PermissionModes = Record<PermissionKey, PermissionMode>;

export interface PermissionCategory {
  id: string;
  label: string;
  note?: string;
  actions: ReadonlyArray<{ id: string; label: string; verb: string }>;
}

/** One thing a tool call would do. */
export interface PermissionAction {
  key: PermissionKey | string;
  target: string;
  /** Credential store, Nimbus control file or mail/messages database: nothing unlocks it. */
  locked?: 'credentials' | 'control' | 'mailstore';
  /** Runs code that cannot be read ahead of time (eval, sh -c, curl | sh, ...). */
  opaque?: string | boolean;
  opaqueHint?: string;
}

export interface PermissionDecision {
  decision: 'allow' | 'ask' | 'deny';
  /** locked:<why> | never | rule:deny | rule:allow | ask | opaque | builtin | always */
  code: string;
  key: string | null;
  target: string;
  /** Plain-language reason for the user. */
  reason: string;
  /** The same, plus "don't try another way" for denials: what the model sees. */
  agentReason: string;
}

export interface PolicyLoad {
  modes: PermissionModes;
  source: 'default' | 'file' | 'locked';
  error: string | null;
}

export interface ClassifyContext {
  /** Parse commands as PowerShell / cmd (backslash is a path separator). Defaults to this platform. */
  windows?: boolean;
  cwd?: string;
  home?: string;
  dataDir?: string;
}

export interface AuditEntry {
  at?: string;
  source: 'hook' | 'bot' | 'mcp-server' | 'hub' | string;
  conversationId?: string;
  tool?: string;
  decision: string;
  code: string;
  key?: string | null;
  target?: string;
}

export const CATEGORIES: ReadonlyArray<PermissionCategory>;
export const MODES: ReadonlyArray<PermissionMode>;
export const DEFAULT_MODES: Readonly<PermissionModes>;
export const PERMISSION_KEYS: ReadonlyArray<PermissionKey>;
export const POLICY_FILE: string;
export const AUDIT_FILE: string;

export function defaultDataDir(env?: NodeJS.ProcessEnv, platform?: string, home?: string): string;
export function normalizeModes(input: unknown): { modes: PermissionModes; problems: string[] };
export function loadPolicy(dataDir?: string): PolicyLoad;
export function savePolicy(dataDir: string, modes: unknown): PermissionModes;
export function expandPath(p: string, opts?: { cwd?: string; home?: string }): string;
export function shortPath(p: string, home?: string): string;
export function credentialPaths(home?: string): string[];
export function controlPaths(dataDir?: string, home?: string): string[];
export function nimbusSecretPaths(dataDir?: string): string[];
export const SEND_KEYS: readonly string[];
export function sendOptIns(current?: Record<string, unknown>, next?: Record<string, unknown>): string[];
export function classifyPath(rawPath: string, kind: 'read' | 'change', ctx?: ClassifyContext): PermissionAction[];
export function shellWords(segment: string, opts?: { windows?: boolean }): string[] | null;
export function classifyAppleScript(script: string): PermissionAction[];
export function classifyCommand(line: string, ctx?: ClassifyContext): PermissionAction[];
/** Every command a line would run, split outside quotes, with what $(...) runs. */
export function simpleCommands(line: string): { text: string; wrapped: boolean }[];
/** The line without the contents of files it writes (`cat << 'EOF' > file`). */
export function withoutFileText(line: string): string;
/** The command lines an MCP call would run when its tool is a shell by another name; '' otherwise. */
export function mcpCommandLine(server: string, tool: string, args?: unknown): string;
export function pathArgs(args: unknown): string[];
export function classifyToolCall(name: string, args?: Record<string, unknown>, ctx?: ClassifyContext): PermissionAction[];
export function classifyMcpCall(server: string, tool: string, args?: Record<string, unknown>, ctx?: ClassifyContext): PermissionAction[];
export function decide(
  actions: PermissionAction[],
  modes?: Partial<PermissionModes> | Record<string, string>,
  extra?: { rule?: 'allow' | 'deny' | 'ask' | null; ruleName?: string; builtinAsk?: string | null; autonomous?: boolean; signInPause?: { site: string } | null }
): PermissionDecision;
export function unsafeToRemember(actions: PermissionAction[]): boolean;
export function audit(dataDir: string, entry: AuditEntry): void;
export function readAudit(dataDir: string, n?: number): AuditEntry[];
