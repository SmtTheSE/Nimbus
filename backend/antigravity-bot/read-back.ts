/**
 * Read-back for sends and calendar changes: after a turn, Nimbus looks the result up where it
 * should now be, instead of trusting the tool's answer.
 *
 *   Calendar event  `gcalendar readonly get <id> --cal <cal> --json`: it exists, is not cancelled,
 *                   and its title matches the --summary that was asked for.
 *   Gmail           `gmail readonly get <id> --json`: it exists, sits in Sent (not Drafts), and its
 *                   subject matches the --subject that was asked for.
 *   Messages        the Messages history (chat.db): a message from you with the same text, sent
 *                   during this turn, with no delivery error.
 *   Apple Mail      the Sent mailbox: a message with the same subject, sent during this turn.
 *
 * Planning (what to look up) is pure; running the lookups goes through an injected runner, so the
 * whole thing is tested without Google or a Mac.
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { shellWords } from '../../mcp-server/permissions.mjs';
import { pairResults, sendKindOf, type CallWithStep, type WriteResult } from './write-check.ts';

/** How the original call ran the CLI: the same program and account are used to read it back. */
export interface CliOrigin {
  /** The program path from the command line, or null for the bare name. */
  exe: string | null;
  /** `VAR=value` assignments in front of it (Antigravity passes the account as AGY_ACCOUNT). */
  env: Record<string, string>;
}

export type ReadBack =
  | { type: 'gcalendar'; what: string; id: string; cal: string; summary: string | null; via: CliOrigin }
  | { type: 'gmail'; what: string; id: string; subject: string | null; via: CliOrigin }
  | { type: 'messages'; what: string; text: string }
  | { type: 'mail_app'; what: string; subject: string }
  /** A send Nimbus cannot look up. It is reported as not checked, never passed as fine. */
  | { type: 'blocked'; what: string; reason: string };

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ReadBackDeps {
  /** Runs a program without a shell. */
  run: (file: string, args: string[], timeoutMs: number, env?: Record<string, string>) => Promise<RunResult>;
  /** Where Antigravity keeps its gmail / gcalendar launchers. */
  binDir: string;
  /** Start of the turn: Messages and Mail are only searched from here on. */
  sinceMs: number;
  platform?: NodeJS.Platform;
  home?: string;
  /** Pause between retries while Mail or Messages catch up. */
  sleep?: (ms: number) => Promise<void>;
  /** Sends Nimbus could not look up itself (see isUncheckedNote); logged, not shown to the user. */
  onUnchecked?: (note: string) => void;
}

/**
 * A note that says Nimbus could not look (no sign-in in Nimbus's own process, a tool it cannot query,
 * no Full Disk Access, not macOS), as opposed to a lookup that found something wrong. Every read-back
 * plan is for a call the tool itself reported as done (failures are flagged by findUnconfirmedSends),
 * so warning the user that Nimbus could not look only adds noise: Gmail's own "Sent: ID=…" stands.
 * A tool answer with no id at all is not this: that send stays flagged.
 */
export function isUncheckedNote(problem: string): boolean {
  if (/has no (message|event) id/.test(problem)) return false;
  return /could not be checked|could not be read back/.test(problem);
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** The value after a flag: `--subject "Re: lunch"` or `--subject=Re: lunch`. */
function flag(words: string[], name: string): string | null {
  for (let i = 0; i < words.length; i++) {
    if (words[i] === name && i + 1 < words.length) return words[i + 1];
    if (words[i].startsWith(`${name}=`)) return words[i].slice(name.length + 1);
  }
  return null;
}

/** The id a Workspace tool reported: JSON "id" first, then "ID: ..." in plain text. */
export function idFromOutput(output: string): string | null {
  const json = /"(?:id|messageId|message_id|eventId|event_id)"\s*:\s*"([A-Za-z0-9_\-@.]{6,})"/.exec(output);
  if (json) return json[1];
  const text = /\b(?:message|event)?\s*id\s*[:=]\s*["'`]?([A-Za-z0-9_\-@.]{6,})/i.exec(output);
  return text ? text[1] : null;
}

/** Unescapes an AppleScript string literal body (\" \\ \n \t \r). */
const AS_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' };
const asUnescape = (s: string) => s.replace(/\\(["\\ntr])/g, (_, c: string) => AS_ESCAPES[c]);

const ENV_ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
// Only Antigravity's own account settings are carried over: never PATH, NODE_OPTIONS, DYLD_* and the like
const PASSED_ENV = /^AGY_[A-Z0-9_]+$/;
const NO_VIA: CliOrigin = { exe: null, env: {} };

/** Splits a command line on ; && || | and newlines that are outside quotes. */
function segments(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '\\' && q === '"' && i + 1 < line.length) {
        cur += ch + line[++i];
        continue;
      }
      if (ch === q) q = null;
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === ';' || ch === '\n' || ch === '|' || (ch === '&' && line[i + 1] === '&')) {
      out.push(cur);
      cur = '';
      if ((ch === '|' || ch === '&') && line[i + 1] === ch) i++;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * The CLI call that holds `tool` (gmail / gcalendar), skipping `cd x &&` and the like: its words
 * from the program on, and how it was run.
 */
function cliCall(line: string, tool: string): { words: string[]; via: CliOrigin } | null {
  for (const seg of segments(line)) {
    const w = shellWords(seg.trim(), { windows: false });
    if (!w) continue;
    const i = w.findIndex((x) => path.basename(x) === tool || path.basename(x) === `${tool}.exe`);
    if (i < 0) continue;
    const env: Record<string, string> = {};
    for (const x of w.slice(0, i)) {
      const m = ENV_ASSIGN.exec(x);
      if (m && PASSED_ENV.test(m[1])) env[m[1]] = m[2];
    }
    return { words: w.slice(i), via: { exe: w[i].includes('/') ? w[i] : null, env } };
  }
  return null;
}

/** A change names its event: that id is as good as one in the answer (long answers come back cut off). */
function changedEventId(c: CallWithStep, line: string): string | null {
  const w = line ? cliCall(line, 'gcalendar')?.words : null;
  if (w) return w[2] === 'update' && /^[A-Za-z0-9_@.-]{6,}$/.test(w[3] || '') && !w[3].startsWith('-') ? w[3] : null;
  const inner = (c.args.Arguments ?? c.args.arguments ?? c.args) as Record<string, unknown>;
  return inner && typeof inner === 'object' ? str(inner.eventId) ?? str(inner.event_id) : null;
}

/**
 * What to read back for each outward call that reported success. Failed calls are left to
 * findUnconfirmedSends (it quotes the tool's error); calls still running are delivered later by the
 * inbox. Every other send gets a lookup, or a 'blocked' entry saying why it cannot be checked.
 */
export function planReadBacks(calls: CallWithStep[], results: WriteResult[]): ReadBack[] {
  const plans: ReadBack[] = [];
  for (const { call: c, result: r } of pairResults(calls, results)) {
    const s = sendKindOf(c);
    if (!s) continue;
    if (!r || r.status !== 'done' || r.error) continue;
    const line = str(c.args.CommandLine) || str(c.args.commandLine) || '';
    const tool = `${str(c.args.ToolName) || str(c.args.toolName) || ''} ${c.name}`.toLowerCase();

    const blocked = (reason: string) => plans.push({ type: 'blocked', what: s.what, reason });

    if (s.kind === 'event') {
      const id = idFromOutput(r.output) ?? changedEventId(c, line);
      if (!id) {
        blocked("the tool's answer has no event id to look it up by");
        continue;
      }
      const cli = line ? cliCall(line, 'gcalendar') : null;
      if ((line && !cli) || (!line && !/calendar/.test(tool))) {
        blocked('Nimbus can only look up Google Calendar events');
        continue;
      }
      const w = cli?.words ?? null;
      const isCreate = w ? /^(create|recurring)$/.test(w[2] || '') : /create|insert/.test(tool);
      plans.push({
        type: 'gcalendar',
        what: s.what,
        id,
        cal: (w && flag(w, '--cal')) || str(c.args.calendarId) || 'primary',
        summary: isCreate ? (w ? flag(w, '--summary') : str(c.args.summary)) : null,
        via: cli?.via ?? NO_VIA,
      });
      continue;
    }

    if (line && /application\s+"Messages"/i.test(line)) {
      const m = /\bsend\s+"((?:[^"\\]|\\.)*)"/i.exec(line);
      if (m && m[1].trim()) plans.push({ type: 'messages', what: s.what, text: asUnescape(m[1]) });
      else blocked('Nimbus could not tell from the script what text was sent');
      continue;
    }
    if (line && /application\s+"Mail"/i.test(line)) {
      const m = /\bsubject\s*:\s*"((?:[^"\\]|\\.)*)"/i.exec(line);
      if (m && m[1].trim()) plans.push({ type: 'mail_app', what: s.what, subject: asUnescape(m[1]) });
      else blocked('the email has no subject in the script to look it up by');
      continue;
    }
    if (line && /application\s+"Microsoft Outlook"/i.test(line)) {
      blocked('Outlook sends are not read back yet');
      continue;
    }

    // Gmail, through the CLI or an MCP tool
    const id = idFromOutput(r.output);
    if (!id) {
      blocked("the tool's answer has no message id to look it up by");
      continue;
    }
    const cli = line ? cliCall(line, 'gmail') : null;
    if ((line && !cli) || (!line && !/gmail|google/.test(tool))) {
      blocked('Nimbus can only look up Gmail messages');
      continue;
    }
    const w = cli?.words ?? null;
    const isSend = w ? w[2] === 'send' || w[2] === 'send-with-attachment' : /send_?(mail|email|message)/.test(tool);
    plans.push({ type: 'gmail', what: s.what, id, subject: isSend ? (w ? flag(w, '--subject') : str(c.args.subject)) : null, via: cli?.via ?? NO_VIA });
  }
  return plans;
}

// ---- reading back ---------------------------------------------------------------------------------

/** Finds the first value under any of `keys`, anywhere in a parsed JSON value. */
function deepFind(v: unknown, keys: string[], depth = 0): unknown {
  if (!v || typeof v !== 'object' || depth > 6) return undefined;
  if (Array.isArray(v)) {
    for (const x of v) {
      const f = deepFind(x, keys, depth + 1);
      if (f !== undefined) return f;
    }
    return undefined;
  }
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (keys.includes(k.toLowerCase())) return o[k];
  // Gmail's raw form keeps the subject in payload.headers: [{ name: 'Subject', value }]
  if (typeof o.name === 'string' && keys.includes(o.name.toLowerCase()) && 'value' in o) return o.value;
  for (const x of Object.values(o)) {
    const f = deepFind(x, keys, depth + 1);
    if (f !== undefined) return f;
  }
  return undefined;
}

function parseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(s.slice(a, b + 1));
      } catch {
        /* fall through */
      }
    }
    return null;
  }
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const NOT_FOUND = /\b(not found|404|no such|does not exist|notfound)\b/i;
const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 140);

/**
 * The program to read back with. Nimbus runs it in its own process (which may have Full Disk
 * Access), so it only ever runs Antigravity's own CLI: the program the bot named is used only when
 * it really is that tool inside Antigravity's folders (~/.gemini), else Antigravity's launcher.
 */
export function cliPath(via: CliOrigin, binDir: string, tool: string, home: string): string {
  const own = via.exe && (via.exe.startsWith('~/') ? path.join(home, via.exe.slice(2)) : via.exe);
  if (own && path.isAbsolute(own) && fs.existsSync(own)) {
    try {
      const real = fs.realpathSync(own);
      const root = fs.realpathSync(path.join(home, '.gemini'));
      if (path.basename(real).replace(/\.exe$/i, '') === tool && real.startsWith(root + path.sep)) return real;
    } catch {
      /* fall back to the launcher */
    }
  }
  const p = path.join(binDir, tool);
  return fs.existsSync(p) ? p : tool;
}

async function readCalendar(p: Extract<ReadBack, { type: 'gcalendar' }>, deps: ReadBackDeps): Promise<string | null> {
  const exe = cliPath(p.via, deps.binDir, 'gcalendar', deps.home ?? os.homedir());
  const r = await deps.run(exe, ['readonly', 'get', p.id, '--cal', p.cal, '--json'], 20000, p.via.env);
  const out = `${r.stdout}\n${r.stderr}`;
  if (r.code !== 0) {
    return NOT_FOUND.test(out)
      ? `${p.what} is not in the calendar: looking up event ${p.id} found nothing`
      : `${p.what} could not be read back from the calendar: ${short(out) || `exit ${r.code}`}`;
  }
  const ev = parseJson(r.stdout);
  if (!ev) return `${p.what} could not be read back: the calendar's answer was not readable`;
  const status = deepFind(ev, ['status']);
  if (status === 'cancelled') return `${p.what} is cancelled in the calendar`;
  const summary = deepFind(ev, ['summary', 'title']);
  if (p.summary && typeof summary === 'string' && norm(summary) !== norm(p.summary)) {
    return `${p.what} in the calendar is titled "${summary}", not "${p.summary}"`;
  }
  return null;
}

async function readGmail(p: Extract<ReadBack, { type: 'gmail' }>, deps: ReadBackDeps): Promise<string | null> {
  const exe = cliPath(p.via, deps.binDir, 'gmail', deps.home ?? os.homedir());
  const r = await deps.run(exe, ['readonly', 'get', p.id, '--json'], 20000, p.via.env);
  const out = `${r.stdout}\n${r.stderr}`;
  if (r.code !== 0) {
    return NOT_FOUND.test(out)
      ? `${p.what} is not in Gmail: looking up message ${p.id} found nothing`
      : `${p.what} could not be read back from Gmail: ${short(out) || `exit ${r.code}`}`;
  }
  const msg = parseJson(r.stdout);
  if (!msg) return `${p.what} could not be read back: Gmail's answer was not readable`;
  const labels = deepFind(msg, ['labelids', 'labels']);
  if (Array.isArray(labels) && labels.length) {
    const ls = labels.map((l) => String(l).toUpperCase());
    if (!ls.includes('SENT')) return ls.includes('DRAFT') ? `${p.what} is still a draft in Gmail, not sent` : `${p.what} is in Gmail but not in Sent`;
  }
  const subject = deepFind(msg, ['subject']);
  if (p.subject && typeof subject === 'string' && !norm(subject).includes(norm(p.subject))) {
    return `${p.what} in Gmail has the subject "${subject}", not "${p.subject}"`;
  }
  return null;
}

/** Seconds between 1970 and 2001, the epoch Messages stores dates from. */
const APPLE_EPOCH_S = 978307200;
const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function readMessages(p: Extract<ReadBack, { type: 'messages' }>, deps: ReadBackDeps): Promise<string | null> {
  const db = path.join(deps.home ?? os.homedir(), 'Library', 'Messages', 'chat.db');
  // Messages stores dates in nanoseconds since 2001; allow a minute of clock slack
  const since = (Math.floor(deps.sinceMs / 1000) - APPLE_EPOCH_S - 60) * 1e9;
  // Newer macOS keeps the text only in attributedBody, so match the raw bytes there too
  const needle = p.text.trim().slice(0, 200);
  const q =
    `SELECT error FROM message WHERE is_from_me = 1 AND date > ${since} AND ` +
    `(instr(text, ${sqlText(needle)}) > 0 OR instr(attributedBody, CAST(${sqlText(needle)} AS BLOB)) > 0) ` +
    'ORDER BY ROWID DESC LIMIT 1;';
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await deps.run('sqlite3', ['-readonly', db, q], 10000);
    if (r.code !== 0) {
      const err = `${r.stderr} ${r.stdout}`;
      if (/authorization denied|not authorized|operation not permitted|unable to open/i.test(err)) {
        return `${p.what} could not be read back: Nimbus needs Full Disk Access to read Messages history (System Settings > Privacy & Security > Full Disk Access)`;
      }
      return `${p.what} could not be read back from Messages: ${short(err)}`;
    }
    const row = r.stdout.trim();
    if (row) return row === '0' ? null : `${p.what} failed to send: Messages shows a delivery error (code ${row})`;
    await (deps.sleep ?? defaultSleep)(1500);
  }
  return `${p.what} is not in Messages: nothing with that text was sent during this turn`;
}

async function readMailApp(p: Extract<ReadBack, { type: 'mail_app' }>, deps: ReadBackDeps): Promise<string | null> {
  const minutes = Math.max(2, Math.ceil((Date.now() - deps.sinceMs) / 60000) + 1);
  const script = `tell application "Mail" to get subject of (every message of sent mailbox whose date sent > ((current date) - ${minutes * 60}))`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await deps.run('osascript', ['-e', script], 15000);
    if (r.code !== 0) return `${p.what} could not be read back from Mail: ${short(r.stderr || r.stdout)}`;
    if (norm(r.stdout).includes(norm(p.subject))) return null;
    await (deps.sleep ?? defaultSleep)(2000);
  }
  return `${p.what} is not in Mail's Sent mailbox: nothing titled "${p.subject}" was sent during this turn`;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Reads every planned send back. Returns one problem line per send that did not check out. */
export async function readBack(plans: ReadBack[], deps: ReadBackDeps): Promise<string[]> {
  const problems: string[] = [];
  const platform = deps.platform ?? process.platform;
  for (const p of plans.slice(0, 6)) {
    try {
      let problem: string | null = null;
      if (p.type === 'blocked') problem = `${p.what} could not be checked: ${p.reason}`;
      else if (p.type === 'gcalendar') problem = await readCalendar(p, deps);
      else if (p.type === 'gmail') problem = await readGmail(p, deps);
      else if (platform !== 'darwin') problem = `${p.what} could not be checked: Messages and Mail are only read back on macOS`;
      else if (p.type === 'messages') problem = await readMessages(p, deps);
      else problem = await readMailApp(p, deps);
      if (problem) problems.push(problem);
    } catch (e) {
      problems.push(`${p.what} could not be read back: ${short(String((e as Error)?.message || e))}`);
    }
  }
  // What was found wrong is the user's to know; what Nimbus could not look at goes to the log
  for (const note of problems.filter(isUncheckedNote)) deps.onUnchecked?.(note);
  return problems.filter((problem) => !isUncheckedNote(problem));
}

/** The real runner: execFile, no shell, never throws. */
export function execRunner(file: string, args: string[], timeoutMs: number, env: Record<string, string> = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const opts = { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: { ...process.env, ...env } };
    execFile(file, args, opts, (err, stdout, stderr) => {
      const code = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? Number((err as { code: number }).code) : 1) : 0;
      resolve({ code, stdout: String(stdout || ''), stderr: String(stderr || (err && !stdout ? err.message : '') || '') });
    });
  });
}

/** Where Antigravity installs its Workspace CLIs. */
export function antigravityBinDir(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  return path.join(env.ANTIGRAVITY_APP_DATA_DIR || path.join(home, '.gemini', 'antigravity'), 'bin');
}
