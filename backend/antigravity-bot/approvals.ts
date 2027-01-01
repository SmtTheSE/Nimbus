/**
 * Approval gate for Antigravity Bot.
 *
 * Antigravity runs its own tools, so the gate has to live inside Antigravity. It uses Antigravity's
 * documented PreToolUse hook (~/.gemini/config/hooks.json): before every run_command, Antigravity
 * runs scripts/approval-hook.mjs with the conversation id and the exact command. For the bot's own
 * conversations the hook answers `force_ask` for outward-facing or irreversible commands, so
 * Antigravity stops at that step and waits. Nimbus shows the user an approval card and answers
 * through HandleCascadeUserInteraction. The user's own Antigravity conversations are never touched.
 *
 * (Per-message permissionsConfig grants are ignored under Antigravity's TURBO preset and inside its
 * command sandbox — verified live — so they cannot be the enforcement.)
 *
 * Rule syntax is Antigravity's: `command(<binary and subcommand prefix>)`.
 *
 * What is allowed is decided by the shared device-permission engine (mcp-server/permissions.mjs):
 * category settings (Files, Shell, Mail, Messages, Computer use: Always / Ask / Never), locked
 * credential and control files, and the user's own allow / ask / deny rules on top.
 */
import { draftLessonNote } from '../../shared/draft-lessons.ts';
import os from 'node:os';
import { classifyCommand, classifyMcpCall, classifyToolCall, decide, mcpCommandLine, shellWords, simpleCommands, unsafeToRemember, withoutFileText, DEFAULT_MODES, expandPath } from '../../mcp-server/permissions.mjs';
import { isAutonomous } from '../../mcp-server/autonomous.mjs';
import { readSignInPause } from '../../mcp-server/sign-in-pause.mjs';
import { emailOf, emailsInLine, holdSend, noteSent } from '../../mcp-server/send-check.mjs';
import type { PermissionAction, PermissionDecision, PermissionModes } from '../../mcp-server/permissions.mjs';
import { planShellDelete, trashCommand } from '../../mcp-server/safe-delete.mjs';
import { controlRefusal, markDriving } from '../../mcp-server/computer-use.mjs';
import { EDITED_DRAFT_PREFIX } from '../../shared/approval-text.ts';
import { KIND_KEY, KIND_LABEL, STANDING_KINDS, calendarCovered, standingOwner, usedToday, type StandingKind, type StandingOrders } from '../../shared/standing.ts';
import { readOrders, readUses, recordUse, withStandingLock } from '../standing-store.ts';

/** Rule lists the user keeps: `command(...)` / `mcp(server/tool)` patterns. */
export interface ApprovalRules {
  allow?: string[];
  ask?: string[];
  deny?: string[];
}

/** Effective rules after merging the built-in lists with the user's own. */
export interface PermissionsConfig {
  allow: string[];
  ask: string[];
  deny: string[];
}

export type ApprovalDecision = 'once' | 'always' | 'deny';
export type ApprovalVerdict = 'allow' | 'deny' | 'ask';

/** A step Antigravity is holding for a permission decision. */
export interface PendingApproval {
  stepIndex: number;
  trajectoryId: string;
  /** 'command', 'mcp', or the lower-cased step type. */
  action: string;
  target: string;
  description: string;
  reason: string;
  suggestedPattern: string;
  /** What the tool would be called with, when the engine says (object or JSON text). */
  args?: unknown;
  /** The tool ("server/tool") a command goes through, when it is not the engine's own terminal. */
  via?: string;
}

/** A pending approval the bot is holding for the user (persisted on the session). */
export interface Approval extends PendingApproval {
  id: string;
  pattern: string;
  requestedAt: string;
  expiresAt: string;
  /** The part the user can rewrite before it goes out (a message body, else the whole action). */
  draft?: string;
  /** What the tool would be called with, when that is not the command itself. */
  details?: string;
  /** Set when this action follows an edit: whether it carries the user's text. */
  draftCheck?: { expected: string; matches: boolean };
}

export interface DecisionFromText {
  decision: ApprovalDecision;
  instruction?: string;
  /** The user rewrote the draft: the original is denied and the bot re-issues it with this text. */
  editedDraft?: string;
}

/** What Antigravity's PreToolUse hook sends on stdin (only the fields Nimbus reads). */
export interface HookPayload {
  conversationId?: string;
  cwd?: string;
  /** Where the conversation keeps its files: under antigravity-cli/ for the headless engine (`agy`). */
  artifactDirectoryPath?: string;
  transcriptPath?: string;
  toolCall?: { name?: string; args?: Record<string, unknown> & { CommandLine?: string; commandLine?: string } };
}

/** The slice of the bot's state file the hook reads. */
export interface HookState {
  sessions?: Record<string, { conversationId?: string | null; botName?: string; scope?: string[] | null; editedCommand?: EditedCommand | null }>;
  approvalRules?: ApprovalRules;
}

export type HookResult = Record<string, never> | { decision: 'deny' | 'force_ask'; reason: string };

/** A decided tool call: the engine's verdict plus what the call would touch. */
export interface CallVerdict extends PermissionDecision {
  actions: PermissionAction[];
  /** "Always allow" must not be offered (the call runs hidden code or touches a locked file). */
  noRemember: boolean;
}

/** Actions that leave the machine or cannot be undone. The user can "Always allow" any of them. */
export const DEFAULT_ASK: string[] = [
  // (Sending mail is the Mail > Send permission, not a rule.)
  // Calendar: invites and changes other people see
  'command(gcalendar mutate create)',
  'command(gcalendar mutate quick-add)',
  'command(gcalendar mutate recurring)',
  'command(gcalendar mutate update)',
  'command(gcalendar mutate delete)',
  'command(gcalendar mutate rsvp)',
  // Drive / Docs: sharing and permanent deletion
  'command(gdrive mutate share)',
  'command(gdrive mutate remove-permission)',
  'command(gdrive mutate empty-trash)',
  'command(gdocs mutate delete-doc)',
  // Code and packages that publish
  'command(git push)',
  'command(gh pr create)',
  'command(gh pr merge)',
  'command(gh issue create)',
  'command(gh release create)',
  'command(npm publish)',
  // Bulk deletion
  'command(rm -rf)',
  'command(rm -r)',
];



/** Default time a background approval waits before it is treated as "not approved". */
export const APPROVAL_TTL_MS = 30 * 60 * 1000;

const unique = (xs: string[]): string[] => [...new Set(xs.filter(Boolean))];

/** Effective rules: built-in ask-first list plus the user's own. "Always allow" wins over a built-in ask. */
export function buildPermissionsConfig(rules: ApprovalRules = {}): PermissionsConfig {
  const userAllow = unique(rules.allow || []);
  const userAsk = unique(rules.ask || []);
  const deny = unique(rules.deny || []);
  const allow = userAllow.filter((p) => !deny.includes(p));
  const ask = unique([...DEFAULT_ASK, ...userAsk]).filter((p) => !userAllow.includes(p) && !deny.includes(p));
  return { allow, ask, deny };
}

/** mcp(server/tool) rule match; `*` works for either part: mcp(github/*). */
export function mcpMatches(target: unknown, pattern: unknown): boolean {
  const m = /^mcp\((.+)\)$/.exec(String(pattern).trim());
  if (!m) return false;
  const [ws, wt = '*'] = m[1].split('/');
  const [s, t = ''] = String(target).split('/');
  return (ws === '*' || ws === s) && (wt === '*' || wt === t);
}

/** A tool call in the two shapes rules know about: a shell command line or an MCP server/tool. */
export interface RuleTarget {
  kind: 'command' | 'mcp' | 'other';
  target: string;
  /** A command that goes through another tool: rules for that tool ("server/tool") count as well. */
  via?: string;
}

/** Which of the user's rules (and the built-in ask-first list) match a call. */
export function matchRules(call: RuleTarget, rules: ApprovalRules = {}): { rule: 'allow' | 'ask' | 'deny' | null; ruleName?: string; builtinAsk: string | null } {
  if (call.kind === 'other' || !call.target) return { rule: null, builtinAsk: null };
  const eff = buildPermissionsConfig(rules);
  const userAsk = unique(rules.ask || []);
  const viaTool = (list: string[]): string | undefined => (call.via ? list.find((p) => mcpMatches(call.via, p)) : undefined);
  const any = (list: string[]): string | undefined =>
    list.find((p) => (call.kind === 'mcp' ? mcpMatches(call.target, p) : commandMatches(call.target, p))) ?? viaTool(list);
  const denied = any(eff.deny);
  if (denied) return { rule: 'deny', ruleName: describeRule(denied), builtinAsk: null };
  // An allow rule must cover every command in the line: `git push` does not allow `git push && rm -rf ~`
  const allowed = call.kind === 'mcp' ? any(eff.allow) : commandCovered(call.target, eff.allow);
  if (allowed) return { rule: 'allow', ruleName: describeRule(allowed), builtinAsk: null };
  const asked = any(userAsk.filter((p) => !eff.allow.includes(p)));
  if (asked) return { rule: 'ask', ruleName: describeRule(asked), builtinAsk: null };
  const builtin = any(eff.ask);
  // "Always" for a whole tool was given without seeing this command: it does not cover pushing or publishing
  const tool = builtin ? undefined : viaTool(eff.allow);
  if (tool) return { rule: 'allow', ruleName: describeRule(tool), builtinAsk: null };
  return { rule: null, builtinAsk: builtin ? describeRule(builtin) : null };
}

const describeRule = (p: string): string => p.replace(/^(command|mcp)\((.+)\)$/, '$2');

/** Decides one call with the category settings and the user's rules. */
export function evaluateCall(actions: PermissionAction[], call: RuleTarget, rules: ApprovalRules = {}, modes: PermissionModes = DEFAULT_MODES, extra: { autonomous?: boolean; signInPause?: { site: string } | null } = {}): CallVerdict {
  const verdict = decide(actions, modes, { ...matchRules(call, rules), autonomous: extra.autonomous, signInPause: extra.signInPause });
  return { ...verdict, actions, noRemember: unsafeToRemember(actions) };
}

/**
 * What to do with a step Antigravity is holding: 'allow' or 'deny' by settings and rules, or 'ask'
 * the user. The bot never approves on its own judgment.
 */
export function approvalVerdict(approval: Pick<PendingApproval, 'action' | 'target' | 'via'>, rules: ApprovalRules = {}, modes: PermissionModes = DEFAULT_MODES, extra: { autonomous?: boolean } = {}): CallVerdict {
  const call: RuleTarget = { kind: approval.action === 'mcp' ? 'mcp' : approval.action === 'command' ? 'command' : 'other', target: approval.target, ...(approval.via ? { via: approval.via } : {}) };
  let actions: PermissionAction[] = [];
  if (call.kind === 'mcp') {
    const [server, tool = ''] = approval.target.split('/');
    actions = classifyMcpCall(server, tool, {});
  } else if (call.kind === 'command') actions = classifyCommand(approval.target);
  const v = evaluateCall(actions, call, rules, modes, extra);
  // Nimbus's own tools that only tell you something (a notification, a reminder you asked for) never wait for an OK
  if (v.decision === 'allow' && !actions.length && call.kind === 'mcp' && isHarmlessNimbusTool(approval.target)) return { ...v, code: 'harmless', reason: 'Only tells you something.', agentReason: '' };
  // Antigravity held this step for a reason: with nothing that says "allow" (a rule of yours, or Autonomous
  // mode, which lets the bot act on anything not locked), the user decides
  if (v.decision === 'allow' && !actions.length && v.code !== 'rule:allow' && v.code !== 'autonomous') return { ...v, decision: 'ask', code: 'unclassified', reason: 'Nimbus has no setting for this action, so it asks.', agentReason: 'Nimbus has no setting for this action, so it asks.' };
  return v;
}

/** Nimbus OS tools that send nothing anywhere and touch nothing outside Nimbus: they show you something, or keep your reminders and lists.
 * The Vault's tools ask by themselves where you said so, and always before a card. */
const HARMLESS_NIMBUS_TOOLS = new Set(['os_notify', 'os_reminder_set', 'os_follow_up', 'os_show_me', 'os_google_read', 'os_list', 'os_vault_list', 'os_vault_sign_in', 'os_vault_new_login', 'os_vault_card', 'os_system_info', 'os_list_apps', 'os_list_windows']);

/** "nimbus-os-control/os_notify" and the like. A rule of yours that says "ask" or "deny" still wins. */
export function isHarmlessNimbusTool(target: string): boolean {
  const [server = '', tool = ''] = target.split('/');
  return /nimbus/i.test(server) && HARMLESS_NIMBUS_TOOLS.has(tool.toLowerCase());
}

/** Finds a step Antigravity is holding for a permission decision, from GetCascadeTrajectorySteps. */
// Steps are raw language-server JSON, so they stay loosely typed here.
/** The command an MCP call ("server/tool") would run; '' when the tool is not a shell. */
function viaCommand(target: string, args: unknown): string {
  const at = target.indexOf('/');
  return mcpCommandLine(target.slice(0, Math.max(0, at)), target.slice(at + 1), args).trim();
}

export function findPendingApproval(steps: any[] = []): PendingApproval | null {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (!/WAITING/.test(s?.status || '')) continue;
    const spec = s.requestedInteraction?.permission || s.requestedInteraction?.runCommand || findPermissionSpec(s);
    const info = s.metadata?.sourceTrajectoryStepInfo || {};
    const command = commandOf(s);
    const resource = spec?.resource || {};
    // A shell by another name: it is held, judged and shown as the command it would run
    const line = resource.action === 'mcp' ? viaCommand(String(resource.target || ''), resource.args) : '';
    if (line) {
      return {
        stepIndex: Number(info.stepIndex ?? i),
        trajectoryId: info.trajectoryId || s.metadata?.trajectoryId || '',
        action: 'command',
        target: line,
        description: '',
        reason: spec?.reason || '',
        suggestedPattern: '',
        args: resource.args,
        via: String(resource.target),
      };
    }
    return {
      stepIndex: Number(info.stepIndex ?? i),
      trajectoryId: info.trajectoryId || s.metadata?.trajectoryId || '',
      action: resource.action || (command ? 'command' : (s.type || '').replace('CORTEX_STEP_TYPE_', '').toLowerCase()),
      target: resource.target || command || '',
      description: spec?.actionDescription || '',
      reason: spec?.reason || '',
      suggestedPattern: spec?.suggestedPersistPattern || '',
      ...(resource.args !== undefined ? { args: resource.args } : {}),
    };
  }
  return null;
}

function findPermissionSpec(step: any, depth = 0): any {
  if (!step || typeof step !== 'object' || depth > 4) return null;
  if (step.permission && typeof step.permission === 'object') return step.permission;
  for (const v of Object.values(step)) {
    const hit = findPermissionSpec(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function commandOf(step: any): string {
  const rc = step.runCommand || {};
  return rc.commandLine || rc.proposedCommandLine || rc.command || '';
}

/** The pattern "Always allow" saves: Antigravity's suggestion, else the binary + subcommands. */
export function patternFor(approval: Pick<PendingApproval, 'action' | 'target' | 'suggestedPattern'>): string {
  // Never offer "always" for a command that runs hidden code or touches a locked file
  if (approval.action === 'command' && unsafeToRemember(classifyCommand(approval.target))) return '';
  if (approval.suggestedPattern) return approval.suggestedPattern;
  if (approval.action === 'mcp' && approval.target) return `mcp(${approval.target})`;
  if (approval.action === 'command' && approval.target) {
    // `cd app && npm test` is about npm test
    const each = simpleCommands(approval.target).map((c) => c.text);
    const words = (each.find((c) => !HARMLESS.test(c)) ?? each[0] ?? approval.target).trim().split(/\s+/);
    const bin = (words[0] || '').split('/').pop();
    const subs = words.slice(1).filter((w) => /^[a-z][\w-]*$/.test(w)).slice(0, 2);
    return `command(${[bin, ...subs].join(' ')})`;
  }
  return '';
}

/** Card text for chat surfaces that cannot render buttons. */
const SECRET_NAME = /pass(?:word|code|phrase)?$|secret|token|api_?key|authorization|cookie/i;
/** What a tool would be called with, for the person who has to say yes: one "name: value" a line. */
export function approvalDetails(approval: Pick<PendingApproval, 'action' | 'args'>): string {
  if (approval.action !== 'mcp') return '';
  let a = approval.args;
  if (typeof a === 'string') {
    try {
      a = JSON.parse(a);
    } catch {
      return (a as string).slice(0, 800);
    }
  }
  if (!a || typeof a !== 'object') return '';
  const text = Object.entries(a as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${SECRET_NAME.test(k) ? '(hidden)' : typeof v === 'string' ? v : JSON.stringify(v, (key, x) => (key && SECRET_NAME.test(key) ? '(hidden)' : x))}`)
    .join('\n');
  return text.length > 800 ? `${text.slice(0, 800)}…` : text;
}

export function formatApproval(lead: string, approval: Pick<PendingApproval, 'action' | 'target' | 'description' | 'reason' | 'args' | 'via'> & Pick<Approval, 'draftCheck'>): string {
  const what = (approval.via ? '' : approval.description) || (approval.action === 'command' ? 'run this command' : approval.action);
  const lines: string[] = [];
  if (lead) lines.push(lead.trim(), '');
  lines.push(`Needs your OK: ${what}. Go ahead?`);
  const details = approvalDetails(approval);
  if (approval.target) lines.push('```', approval.target.slice(0, 800), ...(details ? [details] : []), '```');
  if (approval.reason) lines.push(`_${approval.reason}_`);
  if (approval.draftCheck && !approval.draftCheck.matches) lines.push('', '**This is not the text you wrote.** Check it before you allow it, or edit it again.');
  lines.push('', 'Reply **yes** for this time, **always** for this action from now on, or **no** to stop. You can also edit it.');
  return lines.join('\n');
}

// ---- edit before send -------------------------------------------------------------------------

export { EDITED_DRAFT_PREFIX };

/** The quoted strings in a command line, unescaped (double and single quotes). */
function quotedStrings(line: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]);
  return out;
}

/** Text fields an MCP call carries in its JSON arguments (body, text, message, content...). */
function jsonTexts(target: string): string[] {
  const start = target.indexOf('{');
  if (start < 0) return [];
  try {
    const args = JSON.parse(target.slice(start)) as Record<string, unknown>;
    return Object.values(args).filter((v): v is string => typeof v === 'string');
  } catch {
    return [];
  }
}

/** Fields that hold the words a person writes, most likely first. */
const TEXT_FIELDS = ['body', 'text', 'message', 'content', 'description', 'summary', 'subject'];

/** The value of the first text field the action names: `--body "..."` on a command line, or a JSON key. */
function textField(target: string): string | null {
  const start = target.indexOf('{');
  if (start >= 0) {
    try {
      const args = JSON.parse(target.slice(start)) as Record<string, unknown>;
      for (const k of TEXT_FIELDS) if (typeof args[k] === 'string' && args[k]) return args[k] as string;
    } catch {
      /* not JSON: try flags */
    }
  }
  const words = shellWords(target, { windows: false });
  if (!words) return null;
  for (const k of TEXT_FIELDS) {
    for (let i = 0; i < words.length; i++) {
      if (words[i] === `--${k}` && i + 1 < words.length) return words[i + 1];
      if (words[i].startsWith(`--${k}=`)) return words[i].slice(k.length + 3);
    }
  }
  return null;
}

/**
 * The part of a held action a person would want to rewrite: its body / text / message field when it
 * names one, else the longest piece of prose in it, else the whole action. Short values (addresses,
 * flags, calendar names) never win over a named text field.
 */
export function draftOf(target: string = ''): string {
  const named = textField(target);
  if (named && named.trim()) return named;
  const prose = [...quotedStrings(target), ...jsonTexts(target)].filter((t) => t.trim().length >= 8 && /\s/.test(t.trim()));
  if (!prose.length) return target;
  return prose.reduce((a, b) => (b.length > a.length ? b : a));
}

/** Compares text the way a person reads it: escapes decoded (\n is a line break), quotes and spacing aside. */
const norm = (t: string): string =>
  t
    .replace(/\\[ntr]/g, ' ')
    .replace(/\\(.)/g, '$1')
    .replace(/["'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * True when the re-issued action carries exactly the user's edited text: one of its text values
 * equals the edit. Text added around it (a signature, a PS) makes it not match.
 */
export function draftMatches(target: string, draft: string): boolean {
  const want = norm(draft);
  if (!want) return false;
  const candidates = [draftOf(target), ...quotedStrings(target), ...jsonTexts(target)];
  return candidates.some((c) => norm(c) === want);
}

/** True when the "edit" changed nothing, so it is a plain yes. */
export function draftUnchanged(original: string, edited: string): boolean {
  return norm(original) === norm(edited);
}

/**
 * The held command with the user's edit put in place of the draft, built by Nimbus (not the bot).
 * Only this exact command may run next: the hook refuses any other command of the same kind, and
 * the bot lets the exact one through without asking again, since the user already approved its text.
 */
export interface EditedCommand {
  /** The rewritten command line, quoted for the shell it runs in. */
  line: string;
  /** Its words from the program on (program as a basename), for comparing what the bot runs. */
  words: string[];
  /** The kind of action (`gmail mutate send`): any command of this kind must be the exact one. */
  kind: string[];
  expiresAt: string;
}

const ENV_WORD = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SAFE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** Quotes one word for a POSIX shell or PowerShell so it parses back to exactly itself. */
function quoteWord(w: string, windows: boolean): string {
  if (w && SAFE_WORD.test(w)) return w;
  if (windows) return `'${w.replace(/'/g, "''")}'`;
  const env = /^([A-Za-z_][A-Za-z0-9_]*=)([\s\S]*)$/.exec(w);
  if (env) return env[1] + quoteWord(env[2], false); // VAR='a b', not 'VAR=a b'
  return `'${w.replace(/'/g, `'\\''`)}'`;
}

/** Words from the program on, with the program reduced to its basename (/x/gmail -> gmail). */
export function commandWords(line: string, windows = false): string[] | null {
  const w = shellWords(line, { windows });
  if (!w) return null;
  let i = 0;
  while (i < w.length && ENV_WORD.test(w[i])) i++;
  const rest = w.slice(i);
  if (rest[0]) rest[0] = rest[0].split(/[\\/]/).pop()!.replace(/\.exe$/i, '');
  return rest;
}

/** The program and its subcommands (`gmail mutate send`): the words before the first flag or argument value. */
function commandKind(words: string[]): string[] {
  const kind: string[] = [];
  for (const w of words) {
    if (w.startsWith('-') || kind.length >= 3 || /[^a-z0-9_-]/i.test(w)) break;
    kind.push(w);
  }
  return kind;
}

/**
 * Builds the edited command: the held command with the draft replaced by the user's text. Returns
 * null when Nimbus cannot do it exactly (a chain of commands, or the draft is not one whole word of
 * the command); the bot is then asked to re-issue it, and the result is checked against the edit.
 */
export function rewriteDraft(target: string, edited: string, { windows = false, now = Date.now(), ttlMs = 15 * 60_000 } = {}): EditedCommand | null {
  if (commandSegments(target).length !== 1) return null;
  const words = shellWords(target, { windows });
  const original = draftOf(target);
  if (!words || !original || original === target) return null;
  let replaced = false;
  const next = words.map((w) => {
    if (replaced) return w;
    if (w === original) {
      replaced = true;
      return edited;
    }
    const flag = /^(--[A-Za-z][\w-]*=)([\s\S]*)$/.exec(w);
    if (flag && flag[2] === original) {
      replaced = true;
      return flag[1] + edited;
    }
    return w;
  });
  if (!replaced) return null;
  const line = next.map((w) => quoteWord(w, windows)).join(' ');
  const cw = commandWords(line, windows);
  if (!cw || !cw.length) return null;
  return { line, words: cw, kind: commandKind(cw), expiresAt: new Date(now + ttlMs).toISOString() };
}

/** How a command the bot runs compares with the edited one: the exact one, the same kind but different, or unrelated. */
export function compareToEdit(line: string, edit: EditedCommand, { windows = false, now = Date.now() } = {}): 'exact' | 'different' | 'unrelated' {
  if (now > Date.parse(edit.expiresAt)) return 'unrelated';
  const w = commandWords(line, windows);
  if (!w) return 'unrelated';
  if (w.length === edit.words.length && w.every((x, i) => x === edit.words[i])) return 'exact';
  return edit.kind.length && edit.kind.every((k, i) => w[i] === k) ? 'different' : 'unrelated';
}

/** What the bot is told when Nimbus built the edited command itself. */
export function editedCommandInstruction(edit: EditedCommand, edited: string, original = ''): string {
  return [
    'The user edited this before it went out, so the original was NOT run and must not be.',
    'Nimbus has put their text in. Run exactly this command next, copied character for character, with nothing added, removed or reworded. Only this exact command will be let through:',
    `<<<\n${edit.line}\n>>>`,
    `User's text:\n<<<\n${edited}\n>>>`,
    draftLessonNote(original, edited),
  ].filter(Boolean).join('\n');
}

/** What the bot is told when the user rewrote the draft: the original never runs. */
export function editedDraftInstruction(original: string, edited: string): string {
  return [
    'The user edited this before it went out, so the original was NOT run and must not be.',
    'Do the same action again with the user\'s text in place of the original, exactly as written, with no additions, signature or rewording.',
    `Original text:\n<<<\n${original}\n>>>`,
    `User's text:\n<<<\n${edited}\n>>>`,
    draftLessonNote(original, edited),
  ].filter(Boolean).join('\n');
}

/** Maps a plain chat reply to a decision. Anything else counts as "no, do this instead". */
export function decisionFromText(text: string = ''): DecisionFromText {
  const raw = text.trim();
  if (raw.toLowerCase().startsWith(EDITED_DRAFT_PREFIX.toLowerCase())) {
    const editedDraft = raw.slice(EDITED_DRAFT_PREFIX.length).replace(/^[ \t]*\n?/, '').trimEnd();
    if (editedDraft) return { decision: 'deny', editedDraft };
  }
  const t = raw.toLowerCase().replace(/[.!]+$/, '');
  if (/^(y|yes|ok|okay|approve|approved|allow|allow once|go|go ahead|do it|send it|sure)$/.test(t)) return { decision: 'once' };
  if (/^(always|always allow|allow always|yes always)$/.test(t)) return { decision: 'always' };
  if (/^(n|no|nope|deny|denied|don'?t|stop|cancel)$/.test(t)) return { decision: 'deny' };
  return { decision: 'deny', instruction: text.trim() };
}

// ---- the hook's decision (pure, shared by scripts/approval-hook.mjs and tests) -----------------

/** Splits a shell line into simple commands (&&, ||, ;, |, newlines), each without leading VAR=value. */
export function commandSegments(line: unknown = ''): string[] {
  return withoutFileText(String(line))
    .split(/&&|\|\||;|\||\n/)
    .map((seg) => seg.trim().replace(/^\(+\s*/, '').replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S*)\s+)+/, '').replace(/^(?:sudo|exec|command|env)\s+/, ''))
    .filter(Boolean);
}

/** Words of a simple command, with the binary reduced to its basename (/x/y/gmail -> gmail). */
function words(segment: string): string[] {
  // `git -C <folder> push` is a push: the folder and pager options before the subcommand say nothing about it
  const plain = segment.replace(/^([^\s"']*\bgit)((?:\s+(?:--no-pager|-P|(?:-C|--git-dir|--work-tree|-c(?=\s+["']?(?:user|commit|color|init|advice|merge|push)\.))[\s=]+(?:"[^"]*"|'[^']*'|[^\s"']+(?:"[^"]*"|'[^']*')?)))+)(?=\s)/, '$1')
    // npm --prefix <folder> test, yarn --cwd <folder> test, gh -R <repo> pr merge
    .replace(/^([^\s"']*\b(?:npm|pnpm|yarn|gh))((?:\s+(?:-s|--silent|(?:--prefix|--cwd|--dir|-C|-R|--repo)[\s=]+(?:"[^"]*"|'[^']*'|\S+)))+)(?=\s)/, '$1');
  const ws = plain.split(/\s+/);
  if (ws[0]) ws[0] = ws[0].replace(/^["']|["']$/g, '').split('/').pop() as string; // split() always yields at least one part
  // `git branch`, `git branch -a`, `-vv`: it only lists them
  if (ws[0] === 'git' && ws[1] === 'branch' && ws.slice(2).every((w) => /^(?:-[arvl]+|--all|--remotes|--verbose)$/.test(w))) ws.splice(2, 0, '--list');
  return ws;
}

/** The words of command(...), or null when the pattern is not one. */
const patternWords = (pattern: unknown): string[] | null => /^command\((.+)\)$/.exec(String(pattern).trim())?.[1].trim().split(/\s+/) ?? null;
const startsWith = (have: string[], want: string[], at = 0): boolean => want.every((w, i) => have[at + i] === w);
/** One simple command against one pattern. */
function segmentMatches(segment: string, pattern: unknown): boolean {
  const want = patternWords(pattern);
  if (!want) return false;
  // `python3 -m pip install x` is pip installing, not python3 running the bot's own check
  const module = /^\s*\S*\bpython3?\s+-m\s+(?!pytest\b|unittest\b|json\.tool\b|py_compile\b|http\.server\b)(.+)$/s.exec(segment)?.[1];
  if (module && startsWith(words(module), want)) return true;
  if (module && want.length === 1 && /^python3?$/.test(want[0])) return false;
  if ((want.length === 1 && want[0] === '*') || startsWith(words(segment), want)) return true;
  // git 'push' and g\it push are git push
  const plain = /["'\\]/.test(segment) ? shellWords(segment) : null;
  return !!plain && startsWith(words(plain.map((w) => w.replace(/\s+/g, '_')).join(' ')), want);
}

/** True when every simple command in `line` is matched by one of the allow patterns. Returns the first pattern used. */
export function commandCovered(line: unknown, patterns: string[]): string | undefined {
  // Split both ways (by every separator, and as the shell reads it, with what $(...) runs): all must be covered
  const segs = [...new Set([...commandSegments(line), ...simpleCommands(String(line ?? '')).map((c) => c.text)])];
  if (!segs.length) return undefined;
  let first: string | undefined;
  for (const seg of segs) {
    const p = patterns.find((x) => segmentMatches(seg, x));
    if (!p) return undefined;
    first ??= p;
  }
  return first;
}

/**
 * True when any command in `line` starts with the pattern's words: command(gmail mutate send). It looks
 * inside $(...), groups and behind programs that run another one (timeout, xargs), so an ask-first rule holds
 * however the command is written.
 */
export function commandMatches(line: unknown, pattern: unknown): boolean {
  const want = patternWords(pattern);
  if (!want) return false;
  if (commandSegments(line).some((seg) => segmentMatches(seg, pattern))) return true;
  return simpleCommands(String(line ?? '')).some(({ text, wrapped }) => {
    if (segmentMatches(text, pattern)) return true;
    if (!wrapped) return false;
    const have = words(text); // `sudo -u me git push`: an option's value may stand before the command
    return have.some((_w, at) => startsWith(words(have.slice(at).join(' ')), want));
  });
}

/** True when `conversationId` is one of the bot's own conversations (only those are gated). */
export function ownsConversation(state: HookState, conversationId: string | undefined): boolean {
  return !!conversationId && Object.values(state.sessions || {}).some((s) => s.conversationId === conversationId);
}

/** Shell redirections (`< file`, `2>&1`, `>> log`), removed to see what the program alone does. */
const REDIRECT = /\d*(?:<<?|>>?|&>)&?\s*(?:"[^"]*"|'[^']*'|[^\s;&|]+)?/g;

/** Changes folder, prints words, looks if something is there or waits, with nothing hidden inside: part of any job. */
const HARMLESS = /^(?:cd|pwd|echo|printf|date|true|false|test|which|sleep|exit)(?:\s|$)/;
/** Something hidden that could not be pulled out and judged on its own. */
const HIDDEN = /`|\$\(/;
const SUBSTITUTION = /\$\([^()]*(?:\([^()]*\)[^()]*)*\)|`[^`]*`/g;

/**
 * Why a call falls outside a bot's scope, or null when the job covers it.
 *
 * A scope lists device actions (`mail.read`, `files.change`, ...) and the programs the bot runs as
 * command patterns (`command(gdocs)`). Each simple command in a shell line is checked on its own:
 * whatever it does (read mail, change files...) must be in scope, and a program that does nothing
 * Nimbus can name (curl, python, gdocs) must match a pattern, unless the scope has `shell.run`.
 * A pattern names the program; it never adds actions (`command(gmail)` does not allow sending).
 */
export function outsideScope(actions: PermissionAction[], scope: readonly string[], line: string = ''): { key: string; target: string } | null {
  const keys = new Set(scope);
  if (!line) {
    const out = actions.find((a) => !keys.has(a.key));
    return out ? { key: out.key, target: out.target } : null;
  }
  const patterns = scope.filter((x) => x.startsWith('command('));
  // As the shell reads it; a line whose quotes don't close is split at every separator instead
  const segments = shellWords(withoutFileText(line).replace(/\n/g, ' ')) ? simpleCommands(line).map((c) => c.text) : commandSegments(line);
  for (const seg of segments) {
    const specific = classifyCommand(seg).filter((a) => a.key !== 'shell.run');
    const out = specific.find((a) => !keys.has(a.key));
    if (out) return { key: out.key, target: out.target };
    // The program itself must be one Nimbus can name, or match a pattern: a redirect (`nc host < file`)
    // makes the line read a file, but says nothing about what the program does with it
    const program = classifyCommand(seg.replace(REDIRECT, ' ')).filter((a) => a.key !== 'shell.run');
    if (!program.length && HARMLESS.test(seg) && !HIDDEN.test(seg.replace(SUBSTITUTION, ''))) continue;
    if (!program.length && !keys.has('shell.run') && !patterns.some((p) => segmentMatches(seg, p))) return { key: 'shell.run', target: seg.slice(0, 200) };
  }
  return null;
}

/**
 * A bot's scope: what its job covers (e.g. an inbox bot reads and sends mail with the gmail tool).
 * Scope only tightens: an action the settings allow but the job does not cover is asked first.
 * It never loosens a setting, and a rule the user saved with "Always allow" still wins.
 */
export function applyScope(v: CallVerdict, scope: readonly string[] | null | undefined, botName: string = 'This bot', line: string = ''): CallVerdict {
  if (!scope || v.decision !== 'allow' || v.code === 'rule:allow') return v;
  const out = outsideScope(v.actions, scope, line);
  if (!out) return v;
  const what = out.key === 'shell.run' ? `running ${out.target.split(/\s+/)[0] || 'this program'}` : out.key.replace('.', ': ');
  const reason = `${botName}'s job does not include ${what}, so it asks first.`;
  return { ...v, decision: 'ask', code: 'scope', key: out.key, target: out.target, reason, agentReason: reason };
}

/** The edited command waiting to run in `conversationId`, if the user rewrote a draft there. */
export function editedCommandOf(state: HookState, conversationId: string | undefined): EditedCommand | null {
  const s = Object.values(state.sessions || {}).find((x) => !!conversationId && x.conversationId === conversationId);
  return s?.editedCommand || null;
}

/** The scope of the bot that owns `conversationId`, if it has one. */
export function scopeOf(state: HookState, conversationId: string | undefined): { scope: string[] | null; botName?: string } {
  const s = Object.values(state.sessions || {}).find((x) => !!conversationId && x.conversationId === conversationId);
  return { scope: s?.scope || null, botName: s?.botName };
}

/**
 * Deletes in Antigravity's own shell never remove files for good. A plain `rm` / `Remove-Item` is
 * refused, and the refusal hands the model the exact command that moves the same files to the
 * Trash; deletes that can only be permanent (shred, find -delete, patterns, chains) are refused
 * with the reason. A delete the settings already refuse stays refused as it was.
 */
export function trashInstead(v: CallVerdict, line: string, opts: { platform?: string; cwd?: string | null; home?: string } = {}): CallVerdict {
  if (!line || v.decision === 'deny') return v;
  const plan = planShellDelete(line, opts as { platform?: NodeJS.Platform; cwd?: string | null; home?: string });
  if (plan.kind === 'none') return v;
  if (plan.kind === 'refuse') {
    return { ...v, decision: 'deny', code: 'trash', reason: `Not run: ${plan.reason}`, agentReason: `Not run: ${plan.reason}` };
  }
  const cmd = trashCommand(plan.paths, { platform: opts.platform });
  const agentReason = `Nimbus keeps deletes recoverable, so this delete was not run. Move the same files to the Trash with exactly this command, then carry on:\n${cmd}`;
  return { ...v, decision: 'deny', code: 'trash', reason: 'A delete was turned into a move to the Trash.', agentReason };
}

/**
 * Clicking, typing or moving windows from Antigravity's own tools (osascript keystrokes, automation
 * scripts) gets the same checks as Nimbus's control tools: refused while the user has taken over or
 * a password app is in front, and it shows the "Nimbus is driving" overlay when it runs.
 */
export function controlVerdict(v: CallVerdict, actions: PermissionAction[], ctx: { dataDir?: string; frontApp?: () => string } = {}): CallVerdict {
  if (v.decision === 'deny' || !ctx.dataDir || !actions.some((a) => a.key === 'computer.control')) return v;
  const app = ctx.frontApp ? ctx.frontApp() : '';
  const reason = controlRefusal(ctx.dataDir, app);
  if (reason) return { ...v, decision: 'deny', code: 'computer-use', key: 'computer.control', reason: `Not run: ${reason}`, agentReason: `Not run: ${reason}` };
  if (v.decision === 'allow') {
    try {
      markDriving(ctx.dataDir, { action: 'ui_type', app });
    } catch {
      /* the overlay is a courtesy; never block on it */
    }
  }
  return v;
}

/**
 * Standing permissions on top of a verdict that would ask. Only an ask from your Ask settings (mail,
 * messages) or the built-in calendar list can be lifted, and only when the bot's standing permission
 * covers every part of the call; the same engine decides again with just those lifted, so a Never, a
 * locked file, a rule of your own or a command it can't read ahead still asks or stops.
 * Returns the kinds used, the kind over its daily limit, or null when nothing applies.
 */
export function standingLift(
  base: CallVerdict,
  call: RuleTarget,
  rules: ApprovalRules,
  modes: PermissionModes,
  bot: string | undefined,
  orders: StandingOrders,
  used: Record<string, Partial<Record<StandingKind, number>>>,
): { kinds: StandingKind[] } | { over: StandingKind } | null {
  if (base.decision !== 'ask' || !bot || !orders[bot] || !['ask', 'builtin'].includes(base.code)) return null;
  const mine = orders[bot];
  const matched = matchRules(call, rules);
  if (matched.rule) return null;
  const needed = new Set<StandingKind>();
  const lifted: PermissionModes = { ...modes };
  for (const k of STANDING_KINDS) {
    const key = KIND_KEY[k];
    if (!key || modes[key as keyof PermissionModes] !== 'ask') continue;
    if (!base.actions.some((a) => a.key === key)) continue;
    if (!mine[k]) return null; // part of the call is a kind this bot may not do alone
    needed.add(k);
    (lifted as Record<string, string>)[key] = 'always';
  }
  let builtinAsk = matched.builtinAsk;
  if (builtinAsk && calendarCovered(builtinAsk)) {
    if (!mine.calendar) return null;
    needed.add('calendar');
    builtinAsk = null;
  }
  if (!needed.size) return null;
  const again = decide(base.actions, lifted, { builtinAsk });
  if (again.decision !== 'allow') return null;
  for (const k of needed) if ((used[bot]?.[k] || 0) >= (mine[k] || 0)) return { over: k };
  return { kinds: [...needed] };
}

/** Decides a tool call as Antigravity's PreToolUse hook sees it (any tool, not just run_command). */
/** The MCP tool a hook call is for, by either of the names the engine uses; null for its own tools. */
function mcpToolOf(name: string, args: Record<string, unknown>): { server: string; tool: string; args: unknown } | null {
  const lower = name.toLowerCase();
  if (lower === 'mcp_tool' || lower === 'call_mcp_tool') {
    return { server: String(args.ServerName || args.serverName || ''), tool: String(args.ToolName || args.toolName || ''), args: args.Arguments ?? args.arguments ?? args.args ?? args.Input ?? {} };
  }
  const direct = /^mcp_(.+?)_((?:os|fast)_\w+)$/.exec(lower);
  return direct ? { server: direct[1].replace(/_/g, '-'), tool: direct[2], args } : null;
}

/** A tool's arguments, which may come as JSON text; null when that text is broken. */
function objectOf(args: unknown): unknown {
  if (typeof args !== 'string') return args;
  try {
    return JSON.parse(args);
  } catch {
    return null;
  }
}

/** The folder a tool call says it runs in ('' when it does not). */
function folderOf(args: unknown): string {
  const cwd = (objectOf(args) as { cwd?: unknown } | null)?.cwd;
  return typeof cwd === 'string' ? cwd.trim() : '';
}

export function hookVerdict(
  payload: HookPayload,
  state: HookState,
  modes: PermissionModes = DEFAULT_MODES,
  ctx: { dataDir?: string; home?: string; platform?: string; frontApp?: () => string; autonomous?: boolean } = {},
): CallVerdict | null {
  const name = String(payload.toolCall?.name || 'run_command');
  const args = (payload.toolCall?.args || {}) as Record<string, unknown>;
  const actions = classifyToolCall(name, args, { ...ctx, cwd: payload.cwd });
  if (!actions.length) return null;
  const tool = mcpToolOf(name, args);
  // A shell by another name (os_shell_exec, run_checks) is judged by the command, like the terminal
  const via = tool ? mcpCommandLine(tool.server, tool.tool, tool.args).trim() : '';
  const line = String(args.CommandLine || args.commandLine || '') || via;
  const target = tool ? `${tool.server}/${tool.tool}` : '';
  const call: RuleTarget = line ? { kind: 'command', target: line, ...(via ? { via: target } : {}) } : tool ? { kind: 'mcp', target } : { kind: 'other', target: '' };
  const { scope, botName } = scopeOf(state, payload.conversationId);
  const autonomous = Boolean(ctx.autonomous) || (ctx.dataDir ? isAutonomous(ctx.dataDir) : false);
  const base = evaluateCall(actions, call, state.approvalRules || {}, modes, { autonomous, signInPause: ctx.dataDir ? readSignInPause(ctx.dataDir) : null });
  if (base.code === 'paused:sign-in') return base;
  // After an "Edit draft", only the exact edited command may run, and it needs no second OK
  const edit = line ? editedCommandOf(state, payload.conversationId) : null;
  if (edit && base.decision !== 'deny') {
    const windows = (ctx.platform || process.platform) === 'win32';
    const cmp = compareToEdit(line, edit, { windows });
    if (cmp === 'exact') return { ...base, decision: 'allow', code: 'edited', reason: 'The user approved this edited text.', agentReason: '' };
    if (cmp === 'different') {
      const reason = `Not run: the user edited this message, and only their exact version may go out. Run exactly this command, with nothing changed:\n${edit.line}`;
      return { ...base, decision: 'deny', code: 'edited', reason: 'Only the edited text may go out.', agentReason: reason };
    }
  }
  // An unfinished email, or the same one twice, goes back to the bot once, whoever may allow it (send-check.mjs)
  const google = tool?.tool === 'os_google_act' ? (objectOf(tool.args) as { app?: unknown; args?: unknown } | null) : null;
  const direct = google?.app === 'gmail' && Array.isArray(google.args) ? emailOf(google.args.map(String)) : null;
  const emails = direct ? [direct] : line ? emailsInLine(line) : [];
  const hold = base.decision === 'deny' ? '' : holdSend(ctx.dataDir, emails);
  if (hold) return { ...base, decision: 'deny', code: 'send-check', reason: hold, agentReason: hold };
  const v = autonomous ? base : withStanding(base, call, state.approvalRules || {}, modes, botName, ctx.dataDir, (x) => applyScope(x, scope, botName, line));
  // The folder the command runs in: run_command's own Cwd first, then the workspace; null when neither is known
  const at = String(args.Cwd || args.cwd || folderOf(tool?.args) || '');
  const cwd = via ? (at ? expandPath(at, { home: ctx.home }) : ctx.home || os.homedir()) : at || payload.cwd || null;
  // Nimbus's own shell moves deletes to the Trash itself (mcp-server/os-control-mcp.mjs), so nothing to redo there
  const safe = /nimbus[^/]*\/os_shell_exec$/i.test(call.via ?? '') ? v : trashInstead(v, line, { platform: ctx.platform, cwd, home: ctx.home });
  const last = controlVerdict(safe, actions, ctx);
  // One you approve yourself is not remembered: the same step may come by again after your OK
  if (last.decision === 'allow') noteSent(ctx.dataDir, emails);
  return last;
}

/** A verdict with the bot's standing permission applied; each use is logged under a lock. */
function withStanding(
  base: CallVerdict,
  call: RuleTarget,
  rules: ApprovalRules,
  modes: PermissionModes,
  botName: string | undefined,
  dataDir: string | undefined,
  scoped: (v: CallVerdict) => CallVerdict,
): CallVerdict {
  if (!dataDir || base.decision !== 'ask' || !botName) return scoped(base);
  const orders = readOrders(dataDir);
  const bot = standingOwner(orders, botName);
  if (!bot) return scoped(base);
  try {
    return withStandingLock(dataDir, () => {
      const now = new Date();
      const lift = standingLift(base, call, rules, modes, bot, orders, usedToday(readUses(dataDir, 2000), now));
      if (!lift) return scoped(base);
      if ('over' in lift) {
        const reason = `${bot} already used today's limit for ${KIND_LABEL[lift.over].noun} on its own (${orders[bot][lift.over]}), so it asks.`;
        return { ...base, reason, agentReason: reason };
      }
      const what = lift.kinds.map((k) => KIND_LABEL[k].verb).join(' and ');
      const reason = `Allowed by your standing permission: ${bot} may ${what} on its own.`;
      // The bot's job still decides: a use outside it asks, and is not counted
      const v = scoped({ ...base, decision: 'allow', code: 'standing', reason, agentReason: reason });
      if (v.decision === 'allow') for (const kind of lift.kinds) recordUse(dataDir, { bot, kind, target: base.target || call.target }, now);
      return v;
    });
  } catch {
    return scoped(base); // busy or unreadable: ask, as without a standing permission
  }
}

/**
 * What the PreToolUse hook answers. `state` is the bot's state file ({sessions, approvalRules}).
 * Only conversations the bot owns are gated; anything else gets {} (no opinion). Allowed calls also
 * get {}: Antigravity's own settings still apply on top.
 */
export function hookDecision(payload: HookPayload = {}, state: HookState = {}, modes: PermissionModes = DEFAULT_MODES, ctx: { dataDir?: string; home?: string; autonomous?: boolean } = {}): HookResult {
  if (!ownsConversation(state, payload.conversationId)) return {};
  const v = hookVerdict(payload, state, modes, ctx);
  if (!v || v.decision === 'allow') return {};
  return v.decision === 'deny' ? { decision: 'deny', reason: v.agentReason } : { decision: 'force_ask', reason: v.reason };
}
