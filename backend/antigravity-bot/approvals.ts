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
import { classifyCommand, classifyMcpCall, classifyToolCall, decide, unsafeToRemember, DEFAULT_MODES } from '../../mcp-server/permissions.mjs';
import type { PermissionAction, PermissionDecision, PermissionModes } from '../../mcp-server/permissions.mjs';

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
}

/** A pending approval the bot is holding for the user (persisted on the session). */
export interface Approval extends PendingApproval {
  id: string;
  pattern: string;
  requestedAt: string;
  expiresAt: string;
}

export interface DecisionFromText {
  decision: ApprovalDecision;
  instruction?: string;
}

/** What Antigravity's PreToolUse hook sends on stdin (only the fields Nimbus reads). */
export interface HookPayload {
  conversationId?: string;
  cwd?: string;
  toolCall?: { name?: string; args?: Record<string, unknown> & { CommandLine?: string; commandLine?: string } };
}

/** The slice of the bot's state file the hook reads. */
export interface HookState {
  sessions?: Record<string, { conversationId?: string | null }>;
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


export const DECISIONS: ApprovalDecision[] = ['once', 'always', 'deny'];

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
}

/** Which of the user's rules (and the built-in ask-first list) match a call. */
export function matchRules(call: RuleTarget, rules: ApprovalRules = {}): { rule: 'allow' | 'ask' | 'deny' | null; ruleName?: string; builtinAsk: string | null } {
  if (call.kind === 'other' || !call.target) return { rule: null, builtinAsk: null };
  const eff = buildPermissionsConfig(rules);
  const userAsk = unique(rules.ask || []);
  const any = (list: string[]): string | undefined =>
    list.find((p) => (call.kind === 'mcp' ? mcpMatches(call.target, p) : commandMatches(call.target, p)));
  const denied = any(eff.deny);
  if (denied) return { rule: 'deny', ruleName: describeRule(denied), builtinAsk: null };
  // An allow rule must cover every command in the line: `git push` does not allow `git push && rm -rf ~`
  const allowed = call.kind === 'mcp' ? any(eff.allow) : commandCovered(call.target, eff.allow);
  if (allowed) return { rule: 'allow', ruleName: describeRule(allowed), builtinAsk: null };
  const asked = any(userAsk.filter((p) => !eff.allow.includes(p)));
  if (asked) return { rule: 'ask', ruleName: describeRule(asked), builtinAsk: null };
  const builtin = any(eff.ask);
  return { rule: null, builtinAsk: builtin ? describeRule(builtin) : null };
}

const describeRule = (p: string): string => p.replace(/^(command|mcp)\((.+)\)$/, '$2');

/** Decides one call with the category settings and the user's rules. */
export function evaluateCall(actions: PermissionAction[], call: RuleTarget, rules: ApprovalRules = {}, modes: PermissionModes = DEFAULT_MODES): CallVerdict {
  const verdict = decide(actions, modes, matchRules(call, rules));
  return { ...verdict, actions, noRemember: unsafeToRemember(actions) };
}

/**
 * What to do with a step Antigravity is holding: 'allow' or 'deny' by settings and rules, or 'ask'
 * the user. The bot never approves on its own judgment.
 */
export function approvalVerdict(approval: Pick<PendingApproval, 'action' | 'target'>, rules: ApprovalRules = {}, modes: PermissionModes = DEFAULT_MODES): CallVerdict {
  const call: RuleTarget = { kind: approval.action === 'mcp' ? 'mcp' : approval.action === 'command' ? 'command' : 'other', target: approval.target };
  let actions: PermissionAction[] = [];
  if (call.kind === 'mcp') {
    const [server, tool = ''] = approval.target.split('/');
    actions = classifyMcpCall(server, tool, {});
  } else if (call.kind === 'command') actions = classifyCommand(approval.target);
  const v = evaluateCall(actions, call, rules, modes);
  // Antigravity held this step for a reason: with nothing that says "allow", the user decides
  if (v.decision === 'allow' && !actions.length && v.code !== 'rule:allow') return { ...v, decision: 'ask', code: 'unclassified', reason: 'Nimbus has no setting for this action, so it asks.', agentReason: 'Nimbus has no setting for this action, so it asks.' };
  return v;
}

/** Finds a step Antigravity is holding for a permission decision, from GetCascadeTrajectorySteps. */
// Steps are raw language-server JSON, so they stay loosely typed here.
export function findPendingApproval(steps: any[] = []): PendingApproval | null {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (!/WAITING/.test(s?.status || '')) continue;
    const spec = s.requestedInteraction?.permission || s.requestedInteraction?.runCommand || findPermissionSpec(s);
    const info = s.metadata?.sourceTrajectoryStepInfo || {};
    const command = commandOf(s);
    const resource = spec?.resource || {};
    return {
      stepIndex: Number(info.stepIndex ?? i),
      trajectoryId: info.trajectoryId || s.metadata?.trajectoryId || '',
      action: resource.action || (command ? 'command' : (s.type || '').replace('CORTEX_STEP_TYPE_', '').toLowerCase()),
      target: resource.target || command || '',
      description: spec?.actionDescription || '',
      reason: spec?.reason || '',
      suggestedPattern: spec?.suggestedPersistPattern || '',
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
    const words = approval.target
      .replace(/^(\s*[A-Z_][A-Z0-9_]*=\S+\s+)+/, '') // drop leading VAR=value
      .trim()
      .split(/\s+/);
    const bin = (words[0] || '').split('/').pop();
    const subs = words.slice(1).filter((w) => /^[a-z][\w-]*$/.test(w)).slice(0, 2);
    return `command(${[bin, ...subs].join(' ')})`;
  }
  return '';
}

/** Card text for chat surfaces that cannot render buttons. */
export function formatApproval(lead: string, approval: Pick<PendingApproval, 'action' | 'target' | 'description' | 'reason'>): string {
  const what = approval.description || (approval.action === 'command' ? 'run this command' : approval.action);
  const lines: string[] = [];
  if (lead) lines.push(lead.trim(), '');
  lines.push(`**Needs your OK:** ${what}`);
  if (approval.target) lines.push('```', approval.target.slice(0, 800), '```');
  if (approval.reason) lines.push(`_${approval.reason}_`);
  lines.push('', 'Reply **yes** to allow once, **always** to allow this from now on, or **no** (you can say what to do instead).');
  return lines.join('\n');
}

/** Maps a plain chat reply to a decision. Anything else counts as "no, do this instead". */
export function decisionFromText(text: string = ''): DecisionFromText {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, '');
  if (/^(y|yes|ok|okay|approve|approved|allow|allow once|go|go ahead|do it|send it|sure)$/.test(t)) return { decision: 'once' };
  if (/^(always|always allow|allow always|yes always)$/.test(t)) return { decision: 'always' };
  if (/^(n|no|nope|deny|denied|don'?t|stop|cancel)$/.test(t)) return { decision: 'deny' };
  return { decision: 'deny', instruction: text.trim() };
}

// ---- the hook's decision (pure, shared by scripts/approval-hook.mjs and tests) -----------------

/** Splits a shell line into simple commands (&&, ||, ;, |, newlines), each without leading VAR=value. */
export function commandSegments(line: unknown = ''): string[] {
  return String(line)
    .split(/&&|\|\||;|\||\n/)
    .map((seg) => seg.trim().replace(/^\(+\s*/, '').replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S*)\s+)+/, '').replace(/^(?:sudo|exec|command|env)\s+/, ''))
    .filter(Boolean);
}

/** Words of a simple command, with the binary reduced to its basename (/x/y/gmail -> gmail). */
function words(segment: string): string[] {
  const ws = segment.split(/\s+/);
  if (ws[0]) ws[0] = ws[0].replace(/^["']|["']$/g, '').split('/').pop() as string; // split() always yields at least one part
  return ws;
}

/** True when every simple command in `line` is matched by one of the allow patterns. Returns the first pattern used. */
export function commandCovered(line: unknown, patterns: string[]): string | undefined {
  const segs = commandSegments(line);
  if (!segs.length) return undefined;
  let first: string | undefined;
  for (const seg of segs) {
    const p = patterns.find((x) => commandMatches(seg, x));
    if (!p) return undefined;
    first ??= p;
  }
  return first;
}

/** True when any simple command in `line` starts with the pattern's words: command(gmail mutate send). */
export function commandMatches(line: unknown, pattern: unknown): boolean {
  const m = /^command\((.+)\)$/.exec(String(pattern).trim());
  if (!m) return false;
  const want = m[1].trim();
  if (want === '*') return true;
  const wantWords = want.split(/\s+/);
  return commandSegments(line).some((seg) => {
    const have = words(seg);
    return wantWords.every((w, i) => have[i] === w);
  });
}

/** True when `conversationId` is one of the bot's own conversations (only those are gated). */
export function ownsConversation(state: HookState, conversationId: string | undefined): boolean {
  return !!conversationId && Object.values(state.sessions || {}).some((s) => s.conversationId === conversationId);
}

/** Decides a tool call as Antigravity's PreToolUse hook sees it (any tool, not just run_command). */
export function hookVerdict(payload: HookPayload, state: HookState, modes: PermissionModes = DEFAULT_MODES, ctx: { dataDir?: string; home?: string } = {}): CallVerdict | null {
  const name = String(payload.toolCall?.name || 'run_command');
  const args = (payload.toolCall?.args || {}) as Record<string, unknown>;
  const actions = classifyToolCall(name, args, { ...ctx, cwd: payload.cwd });
  if (!actions.length) return null;
  const line = String(args.CommandLine || args.commandLine || '');
  const lower = name.toLowerCase();
  const call: RuleTarget = line
    ? { kind: 'command', target: line }
    : lower === 'mcp_tool' || lower === 'call_mcp_tool'
      ? { kind: 'mcp', target: `${String(args.ServerName || args.serverName || '')}/${String(args.ToolName || args.toolName || '')}` }
      : { kind: 'other', target: '' };
  return evaluateCall(actions, call, state.approvalRules || {}, modes);
}

/**
 * What the PreToolUse hook answers. `state` is the bot's state file ({sessions, approvalRules}).
 * Only conversations the bot owns are gated; anything else gets {} (no opinion). Allowed calls also
 * get {}: Antigravity's own settings still apply on top.
 */
export function hookDecision(payload: HookPayload = {}, state: HookState = {}, modes: PermissionModes = DEFAULT_MODES, ctx: { dataDir?: string; home?: string } = {}): HookResult {
  if (!ownsConversation(state, payload.conversationId)) return {};
  const v = hookVerdict(payload, state, modes, ctx);
  if (!v || v.decision === 'allow') return {};
  return v.decision === 'deny' ? { decision: 'deny', reason: v.agentReason } : { decision: 'force_ask', reason: v.reason };
}
