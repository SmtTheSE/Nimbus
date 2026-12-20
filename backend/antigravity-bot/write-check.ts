/**
 * Flags replies that claim a write the disk does not back up. Antigravity's own write tools are
 * checked from the transcript (file exists, content matches when it was given); sentences like
 * "I saved it to ~/Documents/a.md" are checked against the real path.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyFileContent } from '../../mcp-server/write-verify.mjs';

export interface WriteCall {
  name: string;
  args: Record<string, unknown>;
}

const WRITE_TOOLS = new Set(['write_to_file', 'write_file', 'os_fs_write', 'nimbus-os-control.os_fs_write', 'os_fs_write_csv', 'nimbus-os-control.os_fs_write_csv']);
const EDIT_TOOLS = new Set(['replace_file_content', 'multi_replace_file_content', 'edit_file']);
const PATH_KEYS = ['TargetFile', 'Path', 'filePath', 'path', 'file_path'];
const CONTENT_KEYS = ['CodeContent', 'Content', 'content', 'file_text'];
const CLAIM = /\b(created|saved|wrote|written|updated|exported|generated|added|renamed|moved|edited)\b/i;
const PATH_TOKEN = /(?:~[\\/]|\/|[A-Za-z]:\\)[^\s"'`<>|*?()\[\]{}]*[^\s"'`<>|*?()\[\]{}.,;:!]/g;
// Words right before a path that mean it is gone or a source, not something written
const NOT_WRITTEN = /\b(deleted|removed|trashed|from|emptied|cleared)\s+(?:\S+\s+){0,2}$/i;
// HTTP method immediately preceding a route (e.g. "POST /api/webhooks/...")
const HTTP_METHOD = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+$/i;
// Fenced code or report blocks (```nimbus-report ... ```, ```ts ... ```) are not prose write claims
const FENCED_BLOCK = /```[\s\S]*?```/g;

/**
 * Paths a sentence names as written: a real path token (starts the word, ~/ or multi-segment /dir/file
 * or Windows drive, not a URL, slash command, HTTP route, glob pattern, fraction or date), not one
 * named as deleted or as a source.
 */
export function claimedPaths(sentence: string): string[] {
  const out: string[] = [];
  for (const m of sentence.matchAll(PATH_TOKEN)) {
    const raw = m[0];
    const at = m.index ?? 0;
    const end = at + raw.length;
    const before = sentence.slice(0, at);
    const after = sentence.slice(end);
    if (at > 0 && !/[\s"'`(]$/.test(before)) continue; // inside a word, a URL (https://) or a number (3/4)
    if (!/^(~[\\/]|\/[A-Za-z._]|[A-Za-z]:\\)/.test(raw)) continue; // /4, /05/2026 are not paths
    if (NOT_WRITTEN.test(before)) continue;
    if (HTTP_METHOD.test(before)) continue; // GET /api/routines, POST /api/webhooks/...
    if (/^[*?<{]/.test(after)) continue; // glob or template prefix (~/.gemini/.../nimbus-* or /api/webhooks/<id>)
    if (/\/:[A-Za-z_]/.test(raw) || /\/$/.test(raw)) continue; // route params (/api/webhooks/:id) or truncated dir prefix
    // Single-segment Unix /word (like /fanout, /skill-name, /deep) and /api/... are commands/routes, not files
    if (raw.startsWith('/')) {
      if (!/^\/[^/\s]+\/[^/\s]+/.test(raw)) continue;
      if (/^\/api\//i.test(raw)) continue;
    }
    out.push(raw);
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const pick = (args: Record<string, unknown>, keys: string[]): string | null => {
  for (const k of keys) {
    const v = str(args[k]);
    if (v) return v;
  }
  return null;
};

function resolveHome(p: string, home: string): string {
  return p.startsWith('~/') || p.startsWith('~\\') ? path.join(home, p.slice(2)) : p;
}

/** Problems found with the writes a turn made or claimed. Empty means nothing to flag. */
export function findUnverifiedWrites(reply: string, calls: WriteCall[], home = os.homedir()): string[] {
  const problems: string[] = [];
  const checked = new Set<string>();
  for (const c of calls) {
    const isWrite = WRITE_TOOLS.has(c.name);
    if (!isWrite && !EDIT_TOOLS.has(c.name)) continue;
    const target = pick(c.args, PATH_KEYS);
    if (!target) continue;
    const p = resolveHome(target, home);
    if (!path.isAbsolute(p)) continue;
    checked.add(p);
    const content = pick(c.args, CONTENT_KEYS);
    if (isWrite && content !== null && c.name !== 'write_to_file' && c.name !== 'write_file') {
      const r = verifyFileContent(p, content);
      if (!r.ok) problems.push(r.reason ?? `${p} did not check out`);
    } else if (!fs.existsSync(p)) {
      problems.push(`${p} does not exist after the write`);
    }
  }
  const prose = reply.replace(FENCED_BLOCK, ' ');
  for (const sentence of prose.split(/(?<=[.!?\n])\s+/)) {
    if (!CLAIM.test(sentence)) continue;
    for (const raw of claimedPaths(sentence)) {
      const p = resolveHome(raw, home);
      if (!path.isAbsolute(p) || checked.has(p)) continue;
      checked.add(p);
      if (!fs.existsSync(p)) problems.push(`${p} does not exist, though the reply says it was written`);
    }
  }
  return problems;
}

/** Appends a plain warning to the reply when a claimed write fails its check. */
export function flagUnverifiedWrites(reply: string, calls: WriteCall[], home?: string): string {
  if (!reply) return reply;
  const problems = findUnverifiedWrites(reply, calls, home);
  if (!problems.length) return reply;
  const lines = problems.slice(0, 5).map((p) => `- ${p}`).join('\n');
  return `${reply}\n\n⚠️ Not verified: I checked the disk and something doesn't match.\n${lines}\nTreat that work as not done until it is checked again.`;
}

// ---- sends and calendar events ------------------------------------------------------------------
//
// First the tool's own answer: an error is flagged here, quoting it. Then read-back.ts looks each one up
// where it should now be (Calendar, Gmail, Messages history, Mail's Sent mailbox) and passes what it
// could not find in as `readBackProblems`. A reply that says something was sent or scheduled in a
// turn that ran no tools at all is flagged too.

export interface WriteResult {
  step: number;
  status: 'error' | 'running' | 'done';
  output: string;
  error: string | null;
}

export interface CallWithStep extends WriteCall {
  step: number;
}

type SendKind = 'event' | 'mail' | 'message';

/**
 * Pairs each tool call with its own result: every call takes the first unused result after its
 * step, so a read's output never stands in for a send's.
 */
export function pairResults<C extends CallWithStep>(calls: C[], results: WriteResult[]): Array<{ call: C; result: WriteResult | null }> {
  const used = new Set<number>();
  const sorted = [...results].sort((a, b) => a.step - b.step);
  return [...calls]
    .sort((a, b) => a.step - b.step)
    .map((call) => {
      const idx = sorted.findIndex((r, i) => !used.has(i) && r.step > call.step);
      if (idx >= 0) used.add(idx);
      return { call, result: idx >= 0 ? sorted[idx] : null };
    });
}

/** What an outward action is, from its command line or MCP tool name; null for anything else. */
export function sendKindOf(call: WriteCall): { kind: SendKind; what: string } | null {
  const line = str(call.args.CommandLine) || str(call.args.commandLine) || '';
  if (line) {
    // Reading the help page, or a trial run, changes nothing
    if (/\s(?:--help|-h|--dry-run)(?=\s|["']?$)/.test(line.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (q) => (/\s/.test(q.slice(1, -1)) && !/^["'](?:gmail|gcalendar)\b/.test(q) ? '""' : q)))) return null;
    if (/\bgcalendar\s+mutate\s+(create|quick-add|recurring|update)\b/.test(line)) return { kind: 'event', what: 'the calendar event' };
    if (/\bgmail\s+mutate\s+(send|reply|forward)\b/.test(line)) return { kind: 'mail', what: 'the email' };
    if (/application\s+"Messages"[\s\S]*\bsend\b/i.test(line)) return { kind: 'message', what: 'the message' };
    if (/application\s+"(Mail|Microsoft Outlook)"[\s\S]*\bsend\b/i.test(line)) return { kind: 'message', what: 'the email' };
    return null;
  }
  const tool = `${str(call.args.ToolName) || str(call.args.toolName) || ''} ${call.name}`.toLowerCase();
  if (/(create|insert|quick_add|update)_?event/.test(tool)) return { kind: 'event', what: 'the calendar event' };
  if (/send_?(message|mail|email)|reply_?(to_)?(message|mail|email)|forward/.test(tool)) return { kind: 'mail', what: 'the message' };
  return null;
}

const FAILURE = /\b(error|failed|failure|denied|not found|invalid|unauthori[sz]ed|forbidden|exception)\b/i;
const SEND_CLAIM = /\bI(?:'ve| have)?\s+(?:just\s+|already\s+)?(?:sent|emailed|replied|texted|scheduled|invited|booked|added (?:it|the event|this) to your calendar|created (?:an? |the )?(?:event|invite|meeting))\b|\b(?:has|have) been (?:sent|scheduled|booked)\b/i;

/** Problems with this turn's sends and calendar changes. Empty means nothing to flag. */
export function findUnconfirmedSends(reply: string, calls: CallWithStep[], results: WriteResult[]): string[] {
  const problems: string[] = [];
  let outward = 0;
  for (const { call: c, result: r } of pairResults(calls, results)) {
    const s = sendKindOf(c);
    if (!s) continue;
    outward++;
    if (!r || r.status === 'running') continue; // still going: the inbox delivers the outcome later
    const text = `${r.output}\n${r.error || ''}`;
    if (r.status === 'error' || r.error) problems.push(`${s.what} did not go through: ${(r.error || r.output).trim().slice(0, 160) || 'the tool reported an error'}`);
    else if (s.kind === 'message' && FAILURE.test(text)) problems.push(`${s.what} may not have been sent: ${text.trim().slice(0, 160)}`);
  }
  if (!outward && !calls.length && !results.length && SEND_CLAIM.test(reply)) {
    problems.push('the reply says something was sent or scheduled, but no tool ran in this turn');
  }
  return problems;
}

/** Appends a plain warning when a send or calendar change is not confirmed. */
export function flagUnconfirmedSends(reply: string, calls: CallWithStep[], results: WriteResult[], readBackProblems: string[] = []): string {
  if (!reply) return reply;
  const problems = [...findUnconfirmedSends(reply, calls, results), ...readBackProblems];
  if (!problems.length) return reply;
  const lines = problems.slice(0, 5).map((p) => `- ${p}`).join('\n');
  return `${reply}\n\n⚠️ Not confirmed:\n${lines}\nCheck it before you count on it.`;
}
