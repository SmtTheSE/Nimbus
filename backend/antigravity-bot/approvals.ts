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
 */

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
  toolCall?: { args?: { CommandLine?: string; commandLine?: string } };
}

/** The slice of the bot's state file the hook reads. */
export interface HookState {
  sessions?: Record<string, { conversationId?: string | null }>;
  approvalRules?: ApprovalRules;
}

export type HookResult = Record<string, never> | { decision: 'deny' | 'force_ask'; reason: string };

/** Actions that leave the machine or cannot be undone. The user can "Always allow" any of them. */
export const DEFAULT_ASK: string[] = [
  // Gmail: anything that sends mail as the user
  'command(gmail mutate send)',
  'command(gmail mutate send-draft)',
  'command(gmail mutate send-with-attachment)',
  'command(gmail mutate reply)',
  'command(gmail mutate forward)',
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

/**
 * Antigravity itself holds MCP tool calls that no grant covers. These read-only Nimbus OS tools are
 * answered "allow" by rule so the bot can look things up without a card each time. The user can
 * switch any of them back to "ask". Screenshots, clipboard and browser tabs are deliberately not here.
 */
export const DEFAULT_ALLOW: string[] = [
  'mcp(nimbus-os-control/os_system_info)',
  'mcp(nimbus-os-control/os_list_apps)',
  'mcp(nimbus-os-control/os_list_windows)',
  'mcp(nimbus-os-control/os_fs_list)',
  'mcp(nimbus-os-control/os_fs_read)',
  'mcp(nimbus-os-control/os_fs_search)',
  'mcp(nimbus-os-control/os_search_files)',
  'mcp(nimbus-os-control/os_reveal_file)',
  'mcp(nimbus-os-control/os_notify)',
];

export const DECISIONS: ApprovalDecision[] = ['once', 'always', 'deny'];

/** Default time a background approval waits before it is treated as "not approved". */
export const APPROVAL_TTL_MS = 30 * 60 * 1000;

const unique = (xs: string[]): string[] => [...new Set(xs.filter(Boolean))];

/** Effective rules: built-in ask-first list plus the user's own. "Always allow" wins over ask. */
export function buildPermissionsConfig(rules: ApprovalRules = {}): PermissionsConfig {
  const userAllow = unique(rules.allow || []);
  const userAsk = unique(rules.ask || []);
  const deny = unique(rules.deny || []);
  // The user's own lists win over the built-in ones
  const allow = unique([...userAllow, ...DEFAULT_ALLOW]).filter((p) => !deny.includes(p) && !(userAsk.includes(p) && !userAllow.includes(p)));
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

/**
 * What to do with a step Antigravity is holding: 'allow' or 'deny' by the user's rules, or 'ask' the
 * user. Anything no rule covers is asked: the bot never approves on its own judgment.
 */
export function approvalVerdict(approval: Pick<PendingApproval, 'action' | 'target'>, rules: ApprovalRules = {}): ApprovalVerdict {
  const eff = buildPermissionsConfig(rules);
  const match = (p: string): boolean => (approval.action === 'mcp' ? mcpMatches(approval.target, p) : approval.action === 'command' && commandMatches(approval.target, p));
  if (eff.deny.some(match)) return 'deny';
  if (eff.ask.some(match)) return 'ask';
  if (eff.allow.some(match)) return 'allow';
  return 'ask';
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

/**
 * What the PreToolUse hook answers. `state` is the bot's state file ({sessions, approvalRules}).
 * Only conversations the bot owns are gated; anything else gets {} (no opinion).
 */
export function hookDecision(payload: HookPayload = {}, state: HookState = {}): HookResult {
  const convId = payload.conversationId;
  const owned = Object.values(state.sessions || {}).some((s) => s.conversationId === convId);
  if (!owned) return {};
  const line = payload.toolCall?.args?.CommandLine || payload.toolCall?.args?.commandLine || '';
  if (!line) return {};
  const rules = buildPermissionsConfig(state.approvalRules || {});
  const hit = (list: string[]): string | undefined => list.find((p) => commandMatches(line, p));
  const denied = hit(rules.deny);
  if (denied) return { decision: 'deny', reason: `You set Nimbus to never allow ${denied}.` };
  const ask = hit(rules.ask);
  if (ask) return { decision: 'force_ask', reason: `Nimbus asks before ${ask.replace(/^command\((.+)\)$/, '$1')}.` };
  return {};
}
