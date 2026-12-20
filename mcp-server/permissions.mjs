/**
 * Nimbus device permissions: one policy engine shared by every place that enforces it.
 *
 *   - the Antigravity PreToolUse hook (scripts/approval-hook.ts): every tool the bot calls in Antigravity
 *   - the Antigravity bot (backend/antigravity-bot/bot.ts): MCP steps Antigravity holds for a decision
 *   - this folder's OS MCP server (os-control-mcp.mjs): re-checked at the moment a tool runs, for any client
 *   - the Nimbus MCP hub (backend/mcp-hub.ts): tool calls made by Nimbus's own orchestrator
 *
 * Model: five categories, each split into "look" and "act" (the same split as Gmail scopes or macOS
 * Screen Recording vs Accessibility). Every permission is Always, Ask or Never.
 *
 * Precedence (strictest first; the first that applies decides):
 *   1. Locked: credential stores and Nimbus's own permission files. Nothing unlocks these.
 *   2. Never (category setting)          -> deny
 *   3. The user's "never allow" rules    -> deny
 *   4. The user's "always allow" rules   -> allow (narrow exceptions to Ask; they cannot beat Never)
 *   5. The user's "ask first" rules      -> ask
 *   6. Ask (category setting)            -> ask
 *   7. Opaque shell (runs code we cannot read: eval, sh -c, curl | sh, base64 -d | ...) -> ask
 *   8. Built-in ask-first list (git push, publishing, calendar invites, ...) -> ask
 *   9. Otherwise                         -> allow
 *
 * Fail-closed: a policy file that cannot be read or parsed counts as Never for everything.
 * Pattern matching is a convenience, not a sandbox: it decides when to ask, and the locked paths
 * and Never are re-checked where the tool actually runs (the MCP server).
 *
 * Zero dependencies, plain ESM: it runs inside the MCP server (any Node), the compiled hook and the
 * TypeScript backend. Types live in permissions.d.mts.
 */
import { memoryKind } from './memory-file.mjs';
import { roadmapKind } from './roadmap-file.mjs';
import { AUTONOMOUS_FILE } from './autonomous.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---- categories ------------------------------------------------------------------------------

/** @type {ReadonlyArray<{id: string, label: string, actions: ReadonlyArray<{id: string, label: string, verb: string}>, note?: string}>} */
export const CATEGORIES = Object.freeze([
  {
    id: 'files',
    label: 'Files',
    actions: [
      { id: 'read', label: 'Read', verb: 'read files' },
      { id: 'change', label: 'Create, change or delete', verb: 'change files' },
    ],
  },
  {
    id: 'shell',
    label: 'Shell',
    actions: [{ id: 'run', label: 'Run commands', verb: 'run commands' }],
    note: 'Command-line tools for mail, messages or files also need this.',
  },
  {
    id: 'mail',
    label: 'Mail',
    actions: [
      { id: 'read', label: 'Read', verb: 'read your mail' },
      { id: 'send', label: 'Send or change', verb: 'send or change mail' },
    ],
  },
  {
    id: 'messages',
    label: 'Messages',
    actions: [
      { id: 'read', label: 'Read', verb: 'read your messages' },
      { id: 'send', label: 'Send', verb: 'send messages' },
    ],
  },
  {
    id: 'computer',
    label: 'Computer use',
    actions: [
      { id: 'see', label: 'See screen and clipboard', verb: 'look at your screen or clipboard' },
      { id: 'control', label: 'Control mouse, keyboard and windows', verb: 'control your mouse, keyboard or windows' },
    ],
  },
]);

export const MODES = Object.freeze(['always', 'ask', 'never']);

/** Defaults keep everyday work smooth and put anything private or outward-facing behind a question. */
export const DEFAULT_MODES = Object.freeze({
  'files.read': 'always',
  'files.change': 'always',
  'shell.run': 'always',
  'mail.read': 'always',
  'mail.send': 'ask',
  'messages.read': 'always',
  'messages.send': 'ask',
  'computer.see': 'ask',
  'computer.control': 'ask',
});

export const PERMISSION_KEYS = Object.freeze(Object.keys(DEFAULT_MODES));

/** Actions that speak for the user outside this computer. Switching one to Always is an explicit opt-in. */
export const SEND_KEYS = Object.freeze(['mail.send', 'messages.send']);

/** The send permissions that `next` would newly switch to Always (each needs the user's confirmation). */
export function sendOptIns(current = {}, next = {}) {
  return SEND_KEYS.filter((k) => next?.[k] === 'always' && current?.[k] !== 'always');
}

const actionInfo = (key) => {
  const [cat, act] = key.split('.');
  const c = CATEGORIES.find((x) => x.id === cat);
  const a = c?.actions.find((x) => x.id === act);
  return { category: c?.label || cat, action: a?.label || act, verb: a?.verb || key };
};

// ---- policy file -----------------------------------------------------------------------------

/** Nimbus's data folder (same rule as backend/store.ts getDataDir; tests check they agree). */
export function defaultDataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.NIMBUS_DATA_DIR) return env.NIMBUS_DATA_DIR;
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'NimbusOrchestrator');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'NimbusOrchestrator');
  return path.join(home, '.config', 'nimbus-orchestrator');
}

export const POLICY_FILE = 'permissions.json';
export const AUDIT_FILE = path.join('logs', 'permissions.jsonl');

/**
 * Validates modes. Unknown keys are dropped; a known key with a bad value becomes 'never'
 * (fail-closed) and is reported in `problems`.
 */
export function normalizeModes(input) {
  const modes = { ...DEFAULT_MODES };
  const problems = [];
  if (input && typeof input === 'object') {
    for (const key of PERMISSION_KEYS) {
      if (!(key in input)) continue;
      if (MODES.includes(input[key])) modes[key] = input[key];
      else {
        modes[key] = 'never';
        problems.push(`${key} has an invalid value`);
      }
    }
  }
  return { modes, problems };
}

/**
 * Reads the policy. Missing file -> defaults (first run). Unreadable or corrupt -> everything Never,
 * with `error` set so callers can say why.
 */
export function loadPolicy(dataDir = defaultDataDir()) {
  const file = path.join(dataDir, POLICY_FILE);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return { modes: { ...DEFAULT_MODES }, source: 'default', error: null };
    return lockedDown(`could not read ${POLICY_FILE} (${err?.code || err?.message})`);
  }
  try {
    const parsed = JSON.parse(raw);
    const { modes, problems } = normalizeModes(parsed?.modes);
    return { modes, source: 'file', error: problems.length ? problems.join('; ') : null };
  } catch {
    return lockedDown(`${POLICY_FILE} is not valid JSON`);
  }
}

function lockedDown(error) {
  const modes = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, 'never']));
  return { modes, source: 'locked', error };
}

/** Writes the policy atomically (temp file + rename) with owner-only permissions. */
export function savePolicy(dataDir, modesInput) {
  const { modes, problems } = normalizeModes(modesInput);
  if (problems.length) throw new Error(problems.join('; '));
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, POLICY_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, modes, updatedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return modes;
}

// ---- paths -----------------------------------------------------------------------------------

/** Expands ~ and resolves relative paths against `cwd`. */
export function expandPath(p, { cwd = process.cwd(), home = os.homedir() } = {}) {
  let s = String(p || '').trim().replace(/^file:\/\//, '');
  s = s.replace(/^["']|["']$/g, '');
  if (s === '~') return home;
  if (s.startsWith('~/') || s.startsWith('~\\')) s = path.join(home, s.slice(2));
  else if (/^(\$HOME|\$env:USERPROFILE|%USERPROFILE%)[\\/]/i.test(s)) s = path.join(home, s.replace(/^(\$HOME|\$env:USERPROFILE|%USERPROFILE%)[\\/]/i, ''));
  return path.resolve(cwd, s);
}

/** Real path of `p`, or of its nearest existing parent joined with the rest (for files not yet created). */
function realish(p) {
  let cur = p;
  const rest = [];
  for (let i = 0; i < 64; i++) {
    try {
      return path.join(fs.realpathSync.native(cur), ...rest.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return p;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
  return p;
}

const norm = (p) => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p);
const under = (p, dir) => {
  const a = norm(p);
  const b = norm(dir);
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
};

/** Places that hold passwords, keys or session cookies. The bot can neither read nor change them. */
export function credentialPaths(home = os.homedir()) {
  const lib = path.join(home, 'Library');
  const appSup = path.join(lib, 'Application Support');
  return [
    path.join(home, '.ssh'),
    path.join(home, '.gnupg'),
    path.join(home, '.aws'),
    path.join(home, '.azure'),
    path.join(home, '.kube'),
    path.join(home, '.docker', 'config.json'),
    path.join(home, '.netrc'),
    path.join(home, '.npmrc'),
    path.join(home, '.pypirc'),
    path.join(home, '.git-credentials'),
    path.join(home, '.password-store'),
    path.join(home, '.config', 'gcloud'),
    path.join(home, '.config', 'gh', 'hosts.yml'),
    path.join(lib, 'Keychains'),
    path.join(lib, 'Cookies'),
    path.join(lib, 'Group Containers', '2BUA8C4S2C.com.1password'),
    path.join(lib, 'Safari'),
    path.join(lib, 'Containers', 'com.apple.Safari'),
    path.join(appSup, 'Google', 'Chrome'),
    path.join(appSup, 'BraveSoftware'),
    path.join(appSup, 'Microsoft Edge'),
    path.join(appSup, 'Arc'),
    path.join(appSup, 'Firefox'),
    path.join(appSup, 'com.apple.TCC'),
    path.join(home, '.mozilla'),
    path.join(home, '.config', 'google-chrome'),
    path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data'),
    path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'),
    path.join(home, 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'User Data'),
    path.join(home, 'AppData', 'Roaming', 'Mozilla', 'Firefox'),
    path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Credentials'),
  ];
}

/** Files that decide what the bot may do. The bot can read them but never change them. */
export function controlPaths(dataDir = defaultDataDir(), home = os.homedir()) {
  return [
    path.join(dataDir, POLICY_FILE),
    path.join(dataDir, AUTONOMOUS_FILE),
    path.join(dataDir, 'standing.json'),
    path.join(dataDir, 'antigravity-bot.json'),
    path.join(dataDir, 'logs'),
    path.join(dataDir, 'driving.json'),
    path.join(dataDir, 'sign-in-pause.json'),
    path.join(dataDir, 'nimbus-runtime-mcp.json'),
    path.join(dataDir, 'runner.lock'),
    path.join(home, '.gemini', 'config', 'hooks.json'),
    path.join(home, '.gemini', 'antigravity', 'mcp_config.json'),
    path.join(home, '.gemini', 'settings.json'),
    path.join(home, 'Library', 'LaunchAgents'),
  ];
}

/** Nimbus's own secrets: API keys and MCP server settings (state file), and the gateway token. */
export function nimbusSecretPaths(dataDir = defaultDataDir()) {
  return [path.join(dataDir, 'nimbus-state.json'), path.join(dataDir, 'gateway-token'), path.join(dataDir, 'vault.json'), path.join(dataDir, 'reports')];
}

const MAIL_DATA = (home) => [path.join(home, 'Library', 'Mail'), path.join(home, 'Library', 'Containers', 'com.apple.mail')];
const MESSAGES_DATA = (home) => [path.join(home, 'Library', 'Messages')];

/** Basenames that are secrets wherever they live. */
const SECRET_NAME = /^(\.env(\..+)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|p12|pfx|key|keychain-db)|credentials(\.json)?|token\.json|service[-_]account.*\.json)$/i;

/**
 * Classifies one path the bot wants to read or change.
 * @returns {{key: string, target: string, locked?: string}[]} one or more actions
 */
export function classifyPath(rawPath, kind, ctx = {}) {
  if (!String(rawPath || '').trim()) return [{ key: `files.${kind}`, target: '(path not given)' }];
  const home = ctx.home || os.homedir();
  const dataDir = ctx.dataDir || defaultDataDir();
  const requested = expandPath(rawPath, { cwd: ctx.cwd, home });
  // Check both the path as written and where it really points (symlinks): deny if either matches
  const candidates = [...new Set([requested, realish(requested)])];
  const target = shortPath(requested, home);
  const any = (dirs) => candidates.some((c) => dirs.some((d) => under(c, d)));

  if (any(credentialPaths(home)) || any(nimbusSecretPaths(dataDir)) || candidates.some((c) => SECRET_NAME.test(path.basename(c)))) {
    return [{ key: `files.${kind}`, target, locked: 'credentials' }];
  }
  if (kind === 'change' && any(controlPaths(dataDir, home))) {
    return [{ key: 'files.change', target, locked: 'control' }];
  }
  if (kind === 'change' && !ctx.memoryWrite && candidates.some((c) => memoryKind(dataDir, c))) {
    return [{ key: 'files.change', target, locked: 'memory' }];
  }
  if (kind === 'change' && !ctx.roadmapWrite && candidates.some((c) => roadmapKind(dataDir, c))) {
    return [{ key: 'files.change', target, locked: 'roadmap' }];
  }
  if (any(MAIL_DATA(home))) {
    return kind === 'read' ? [{ key: 'mail.read', target }] : [{ key: 'mail.send', target, locked: 'mailstore' }];
  }
  if (any(MESSAGES_DATA(home))) {
    return kind === 'read' ? [{ key: 'messages.read', target }] : [{ key: 'messages.send', target, locked: 'mailstore' }];
  }
  return [{ key: `files.${kind}`, target }];
}

export function shortPath(p, home = os.homedir()) {
  return under(p, home) ? '~' + p.slice(home.length) : p;
}

// ---- shell commands --------------------------------------------------------------------------

const WRAPPERS = new Set(['sudo', 'doas', 'env', 'exec', 'command', 'builtin', 'nohup', 'nice', 'time', 'timeout', 'caffeinate', 'stdbuf', 'ionice', 'xargs', 'watch']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'pwsh', 'powershell', 'powershell.exe', 'cmd', 'cmd.exe']);
const INTERPRETERS = new Set(['python', 'python3', 'python2', 'node', 'deno', 'bun', 'perl', 'ruby', 'php', 'lua', 'osascript', 'swift', 'jxa']);
const FILE_CHANGE = new Set(['rm', 'rmdir', 'unlink', 'mv', 'cp', 'mkdir', 'touch', 'chmod', 'chown', 'chgrp', 'ln', 'tee', 'truncate', 'dd', 'shred', 'srm', 'trash', 'rsync', 'install', 'ditto', 'unzip', 'patch', 'xattr', 'setfacl']);
const FILE_READ = new Set(['cat', 'less', 'more', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'find', 'fd', 'ls', 'stat', 'file', 'wc', 'diff', 'cmp', 'md5', 'md5sum', 'shasum', 'sha256sum', 'strings', 'xxd', 'hexdump', 'od', 'base64', 'jq', 'yq', 'sort', 'uniq', 'cut', 'awk', 'sed', 'tar', 'zip', 'mdls', 'mdfind', 'plutil', 'sqlite3', 'open', 'tree', 'du']);
// PowerShell / cmd equivalents (names are compared lower-cased)
for (const c of ['del', 'erase', 'rd', 'remove-item', 'ri', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'copy-item', 'copy', 'cpi', 'move-item', 'move', 'mi', 'rename-item', 'ren', 'rni', 'new-item', 'ni', 'md', 'clear-content', 'expand-archive', 'icacls', 'attrib']) FILE_CHANGE.add(c);
for (const c of ['type', 'get-content', 'gc', 'get-childitem', 'gci', 'dir', 'select-string', 'sls', 'get-item', 'gi', 'findstr', 'get-filehash', 'test-path']) FILE_READ.add(c);
const MAIL_SEND_BIN = new Set(['mail', 'mailx', 'sendmail', 'msmtp', 'mutt', 'neomutt']);

/**
 * Splits a command line into words, honouring quotes. Returns null when quotes don't balance.
 * On Windows (PowerShell / cmd) a backslash is a path separator, not an escape.
 */
export function shellWords(segment, { windows = process.platform === 'win32' } = {}) {
  const out = [];
  let cur = '';
  let q = null;
  let has = false;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (q) {
      // PowerShell writes a single quote inside single quotes as ''
      if (windows && q === "'" && ch === "'" && segment[i + 1] === "'") cur += segment[++i];
      else if (ch === q) q = null;
      else if (ch === '\\' && q === '"' && !windows && i + 1 < segment.length) cur += segment[++i];
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      has = true;
      continue;
    }
    if (ch === '\\' && !windows && i + 1 < segment.length) {
      cur += segment[++i];
      has = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
      continue;
    }
    cur += ch;
    has = true;
  }
  if (q) return null;
  if (cur || has) out.push(cur);
  return out;
}

/**
 * The line without text that is only written somewhere: `cat << 'EOF' > file` followed by the file. Those
 * lines are contents, not commands. Kept whole when the text goes on to something that could run it (a pipe,
 * a shell, or a command made of its output); without quotes around EOF, what `$(...)` in it runs is kept.
 */
export function withoutFileText(line) {
  const text = String(line || '');
  if (!text.includes('<<')) return text;
  return text.replace(/\b(cat|tee)\b([^\n|;&<]*)<<-?[ \t]*(['"]?)(\w+)\3([^\n|]*)\n(?:([\s\S]*?)\n)??[ \t]*\4(?=\s*(?:\n|\)|$))/g, (whole, program, before, quote, _end, after, body = '', at) => {
    const ahead = text.slice(0, at);
    if (/(?:^|[;&|\n({])\s*(?:\$\(|`)\s*$/.test(ahead)) return whole; // $(cat <<EOF ...) as the command itself
    if (/[<>]\(/.test(before + after)) return whole; // handed to another program: > >(bash)
    // Only a cat the shell would really run: not the word in a comment, or inside quotes
    if (!/(?:^|[;&|\n({`])[ \t]*$/.test(ahead)) return whole;
    if (!/(?:\$\(|`)\s*$/.test(ahead) && shellWords(ahead.replace(/\n/g, ' '), { windows: false }) === null) return whole;
    const runs = quote ? [] : substitutions(body).map((x) => `\n${x}`);
    return `${program}${before}${after}${runs.join('')}`;
  });
}

/** Pulls the bodies of $(...) and `...` out so they are classified too. */
function substitutions(line) {
  const found = [];
  const re = /\$\(([^()]*(?:\([^()]*\)[^()]*)*)\)|`([^`]*)`|[<>]\(([^()]*)\)/g;
  let m;
  while ((m = re.exec(line))) found.push(m[1] ?? m[2] ?? m[3] ?? '');
  return found;
}

/** Splits on control operators outside quotes: && || ; | & newlines. */
function splitSegments(line, windows = process.platform === 'win32') {
  const segs = [];
  let cur = '';
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    // \" does not open or close a quote, and \; does not end a command
    if (ch === '\\' && !windows && q !== "'" && i + 1 < line.length && /["'\\`$;|&]/.test(line[i + 1])) {
      cur += ch + line[++i];
      continue;
    }
    if (q) {
      if (ch === q) q = null;
      cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === '\n' || ch === ';' || ch === '|' || ch === '&') {
      // keep redirections like 2>&1 and &> intact
      if (ch === '&' && (line[i - 1] === '>' || line[i + 1] === '>')) {
        cur += ch;
        continue;
      }
      segs.push({ text: cur, pipedFrom: line[i - 1] !== '|' && ch === '|' && line[i + 1] !== '|' });
      cur = '';
      if ((ch === '|' || ch === '&') && line[i + 1] === ch) i++;
      continue;
    }
    cur += ch;
  }
  segs.push({ text: cur, pipedFrom: false });
  // segs[i].pipedFrom means segs[i] pipes INTO segs[i+1]
  return segs.map((s, i) => ({ text: s.text.trim(), pipedInto: i > 0 && segs[i - 1].pipedFrom })).filter((s) => s.text);
}

/** Words of the shell itself before a command, and a function's opening. */
const SHELL_WORD = /^(?:(?:if|then|elif|else|while|until|do|time|!)(?:\s+|$)|[\w-]+\s*\(\)\s*\{?\s*|[({]+\s*)/;
/** What only closes or opens a block: no command of its own. */
const SHELL_ONLY = /^(?:fi|done|esac|then|else|do|[)}]+|#.*|for\s+\w+\s+in\b[^`]*)$/;
/** `case x in a) git push;;`: what stands before the command of one choice. */
const CASE_WORD = /^case\s+\S+\s+in\s+|^[\w*?.|"'-]+\)\s+/;
const LEADING_VAR = /^[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|[^\s'"]*)(?:\s+|$)/;

/**
 * Every command a line would run, each on its own and as written: split outside quotes (&& || ; | & and
 * new lines), with what `$(...)` and backticks run, and without what only stands in front of a command
 * (VAR=value, `then`, `(`, sudo, timeout 60, xargs -n 1...). `wrapped` marks one that had such a program
 * in front, whose options may still hide where the command starts.
 */
export function simpleCommands(whole, depth = 0) {
  const line = withoutFileText(whole).replace(/\\\r?\n/g, ' '); // a line that goes on after \
  const out = [];
  for (const { text } of splitSegments(line)) {
    let s = text.trim();
    let wrapped = false;
    for (let guard = 0; guard < 24 && s; guard++) {
      const before = s;
      s = s.replace(CASE_WORD, '').replace(SHELL_WORD, '').replace(LEADING_VAR, '');
      const first = /^(\S+)\s+/.exec(s);
      if (first && WRAPPERS.has(base(first[1]))) {
        wrapped = true;
        s = s.slice(first[0].length).replace(/^(?:(?:-\S+|\d[\w.]*|\{\})\s+)+/, '');
      }
      if (s === before) break;
    }
    // "(git push)": the bracket that closes the group is not part of the command
    const count = (c) => s.split(c).length - 1;
    while (/[)}]$/.test(s) && (count(')') > count('(') || count('}') > count('{'))) s = s.slice(0, -1).trimEnd();
    if (s && !SHELL_ONLY.test(s)) out.push({ text: s, wrapped });
    // find -exec runs a command of its own
    const runs = /^(?:\S*\/)?(?:find|fd)\s/.test(s) ? s.split(/\s(?:-exec(?:dir)?|-ok(?:dir)?|-x|-X|--exec(?:-batch)?)\s+/).slice(1) : [];
    for (const r of runs) out.push({ text: r.replace(/\s*(?:\\;|[+]|';'|";")\s*$/, ''), wrapped: true });
  }
  if (depth < 4) for (const inner of substitutions(line)) out.push(...simpleCommands(inner, depth + 1));
  return out;
}

const base = (w) => String(w || '').split(/[\\/]/).pop().toLowerCase();

/** Removes leading VAR=value, wrappers and their flags, and `( {` grouping. */
function stripWrappers(words) {
  let w = words.slice();
  for (let guard = 0; guard < 16 && w.length; guard++) {
    if (/^[({]+$/.test(w[0])) {
      w = w.slice(1);
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) {
      w = w.slice(1);
      continue;
    }
    const b = base(w[0]);
    if (!WRAPPERS.has(b)) break;
    w = w.slice(1);
    // drop the wrapper's own options (and timeout's duration)
    while (w.length && (/^-/.test(w[0]) || (b === 'timeout' && /^\d/.test(w[0])) || (b === 'env' && /=/.test(w[0])))) w = w.slice(1);
  }
  return w;
}

const looksLikePath = (w) =>
  /^(~|\/|\.\.?[\\/]|\$HOME[\\/]|\$env:USERPROFILE[\\/]|%USERPROFILE%[\\/]|[A-Za-z]:[\\/]|\\\\)/i.test(w) ||
  (/[\\/]/.test(w) && !/^[a-z]+:\/\//i.test(w) && !/^-/.test(w));

/** AppleScript / JXA text -> what it touches. */
export function classifyAppleScript(script) {
  const s = String(script || '');
  const actions = [];
  const app = (name) => new RegExp(`(application|app)\\s*\\(?\\s*["']${name}["']`, 'i').test(s);
  if (app('Mail') || app('Microsoft Outlook')) actions.push({ key: /\b(send|reply|forward|delete|move|make new outgoing message)\b/i.test(s) ? 'mail.send' : 'mail.read', target: 'Mail app' });
  if (app('Messages')) actions.push({ key: /\bsend\b/i.test(s) ? 'messages.send' : 'messages.read', target: 'Messages app' });
  if (app('System Events')) actions.push({ key: /\b(keystroke|key code|click|perform action|set value)\b/i.test(s) ? 'computer.control' : 'computer.see', target: 'System Events' });
  if (app('Finder') && /\b(delete|move|duplicate|make new|set name)\b/i.test(s)) {
    // Finder changes files (moving them to the Trash included): the same checks as any file change
    const files = [...s.matchAll(/POSIX file\s+"((?:[^"\\]|\\.)*)"/gi)].map((m) => m[1].replace(/\\(.)/g, '$1'));
    if (files.length) for (const f of files) actions.push(...classifyPath(f, 'change'));
    else actions.push({ key: 'files.change', target: 'Finder' });
  }
  if (/do shell script/i.test(s)) actions.push({ key: 'shell.run', target: 'do shell script', opaque: true });
  return actions;
}

/**
 * Classifies a shell command line. Always includes shell.run; adds files/mail/messages/computer
 * actions for what the command touches. `opaque` marks code we cannot read ahead of time.
 */
function codeInArgs(bin, args) {
  for (const a of args) {
    if (a === '--') return false;
    if (a === '-' || /^<</.test(a)) return true; // read from what follows
    if (!a.startsWith('-')) return false; // the script; the rest is for it
    if (/^--(?:eval|print)\b/.test(a) || /^-(?:c|e|E|r|p|pe|ep)$/.test(a) || (/^python/.test(bin) && /^-[A-Za-z]*c/.test(a))) return true;
    if (a === '-m' && /^python/.test(bin)) return false; // a module, with its own options
  }
  return false;
}

export function classifyCommand(line, ctx = {}) {
  const text = withoutFileText(line);
  const actions = [{ key: 'shell.run', target: text.trim().slice(0, 300) }];
  const pieces = [text, ...substitutions(text)];
  if (pieces.length > 1) actions[0].opaqueHint = 'substitution';

  for (const piece of pieces) {
    const segs = splitSegments(piece, ctx.windows);
    for (const seg of segs) {
      const raw = shellWords(seg.text, ctx.windows === undefined ? {} : { windows: ctx.windows });
      if (!raw) {
        actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: 'unbalanced quotes' });
        continue;
      }
      // redirections: `> file`, `>> file`, `2> file`, `&> file`
      const words = [];
      for (let i = 0; i < raw.length; i++) {
        const m = /^(\d*|&)(>>?|>\|)(.*)$/.exec(raw[i]);
        if (m) {
          const dest = m[3] || raw[++i];
          if (dest && !/^&\d$/.test(dest) && dest !== '/dev/null' && !/^\/dev\/(stdout|stderr|fd\/\d)$/.test(dest)) actions.push(...classifyPath(dest, 'change', ctx));
          continue;
        }
        if (/^<$/.test(raw[i])) {
          if (raw[i + 1]) actions.push(...classifyPath(raw[++i], 'read', ctx));
          continue;
        }
        words.push(raw[i]);
      }
      const w = stripWrappers(words);
      if (!w.length) continue;
      const bin = base(w[0]);
      const args = w.slice(1);
      const argText = args.join(' ');

      // Code we cannot read ahead of time
      // `$(echo git) push`, `$x`: the program itself is only known when it runs
      if (/^(?:\$\(|`|\$\{?\w+\}?$)/.test(w[0])) actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: 'a program named by a variable' });
      // git -c alias.x='!...' and the like run a program of their own
      if (bin === 'git' && args.some((a, i) => args[i - 1] === '-c' && /^(?:alias\.|core\.(?:pager|editor|sshcommand|fsmonitor|hookspath|askpass)|credential|diff\.|pager\.|filter\.|sequence\.)/i.test(a))) actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: 'git -c' });
      if (bin === 'eval' || bin === 'source' || bin === '.') actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: bin });
      if (SHELLS.has(bin) && (args.includes('-c') || seg.pipedInto || args.some((a) => /^-\w*c\w*$/.test(a)))) {
        const ci = args.findIndex((a) => /^-\w*c\w*$/.test(a));
        const inner = ci >= 0 ? args[ci + 1] : '';
        actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: `${bin} -c` });
        if (inner) actions.push(...classifyCommand(inner, ctx).filter((a) => a.key !== 'shell.run' || a.opaque));
      } else if (SHELLS.has(bin) && args[0] && !args[0].startsWith('-')) {
        actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: `runs script ${args[0]}` });
      }
      if (INTERPRETERS.has(bin)) {
        if (bin === 'osascript') {
          const script = args.filter((_, i) => args[i - 1] === '-e').join('\n');
          const as = classifyAppleScript(script);
          actions.push(...as);
          if (!script || seg.pipedInto) actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: 'osascript from a file or pipe' });
        } else if (seg.pipedInto || codeInArgs(bin, args) || !args.length) {
          actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: `${bin} code` });
        }
      }
      if ((bin === 'base64' && /(^|\s)(-d|-D|--decode)\b/.test(argText)) || (bin === 'xxd' && /-r/.test(argText))) {
        actions.push({ key: 'shell.run', target: seg.text.slice(0, 200), opaque: 'decodes hidden content' });
      }
      if (bin === 'find' && /(^|\s)-(exec|execdir|ok|delete)\b/.test(argText)) {
        const ei = args.findIndex((a) => /^-(exec|execdir|ok)$/.test(a));
        if (ei >= 0) {
          const end = args.findIndex((a, i) => i > ei && /^(;|\\;|\+)$/.test(a));
          actions.push(...classifyCommand(args.slice(ei + 1, end > 0 ? end : undefined).join(' '), ctx).filter((a) => a.key !== 'shell.run' || a.opaque));
        }
        if (args.includes('-delete')) actions.push({ key: 'files.change', target: argText.slice(0, 200) });
      }

      // What the command touches
      if (bin === 'gmail' || bin === 'gws' || bin === 'himalaya') {
        actions.push({ key: /\b(mutate|send|reply|forward|delete|trash|modify|draft)\b/i.test(argText) ? 'mail.send' : 'mail.read', target: `${bin} ${argText}`.slice(0, 200) });
      } else if (MAIL_SEND_BIN.has(bin)) {
        actions.push({ key: 'mail.send', target: `${bin} ${argText}`.slice(0, 200) });
      } else if (/^(imsg|imessage|imessage-cli|messages-cli|bluebubbles)$/.test(bin)) {
        actions.push({ key: /\bsend\b/i.test(argText) ? 'messages.send' : 'messages.read', target: `${bin} ${argText}`.slice(0, 200) });
      } else if (bin === 'screencapture' || bin === 'pbpaste' || bin === 'screenshot') {
        actions.push({ key: 'computer.see', target: bin });
      } else if (bin === 'cliclick' || bin === 'xdotool' || bin === 'ydotool' || bin === 'pbcopy') {
        actions.push({ key: 'computer.control', target: bin });
      }

      const sedInPlace = (bin === 'sed' || bin === 'perl') && args.some((a) => /^-i/.test(a) || /^-\w*i\w*$/.test(a) && bin === 'perl');
      const tarExtract = bin === 'tar' && /^-?\w*x/.test(args[0] || '');
      const kind = FILE_CHANGE.has(bin) || sedInPlace || tarExtract ? 'change' : FILE_READ.has(bin) ? 'read' : null;
      const pathArgs = args.filter((a) => !a.startsWith('-') && looksLikePath(a));
      if (kind) {
        for (const p of pathArgs) actions.push(...classifyPath(p, kind, ctx));
        if (!pathArgs.length) actions.push({ key: `files.${kind}`, target: `${bin} ${argText}`.slice(0, 200) });
      } else {
        // Unknown programs: any path they mention is at least read
        for (const p of pathArgs) actions.push(...classifyPath(p, 'read', ctx).filter((a) => a.locked || a.key !== 'files.read'));
      }
      if (/^(curl|wget)$/.test(bin) && /(^|\s)(-o|-O|--output)\b/.test(argText)) actions.push({ key: 'files.change', target: `${bin} download` });
    }
  }
  return actions;
}

// ---- tool calls ------------------------------------------------------------------------------

/** Collects path-like string values from tool arguments (keys such as TargetFile, AbsolutePath). */
export function pathArgs(args) {
  const out = [];
  const walk = (v, key, depth) => {
    if (depth > 3 || v == null) return;
    if (typeof v === 'string') {
      if (/(path|file|dir|directory|folder|uri|source|destination|target|cwd)s?$/i.test(key) && v.trim()) out.push(v);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x) => walk(x, key, depth + 1));
    if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  walk(args, '', 0);
  return [...new Set(out)];
}

const HOOK_READ = new Set(['view_file', 'view_file_outline', 'view_code_item', 'view_content_chunk', 'list_directory', 'list_dir', 'grep_search', 'find', 'find_by_name', 'read_notebook', 'code_search', 'find_all_references']);
const HOOK_CHANGE = new Set(['code_action', 'file_change', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'write_blob', 'edit_notebook', 'delete_file', 'delete_directory', 'move', 'git_commit', 'propose_code']);
const HOOK_SHELL = new Set(['run_command', 'shell_exec', 'send_command_input']);

/**
 * Classifies an Antigravity tool call as the PreToolUse hook sees it. Antigravity names hook tools
 * after their step type (run_command, code_action, mcp_tool, ...); model-facing names are accepted too.
 */
export function classifyToolCall(name, args = {}, ctx = {}) {
  const tool = String(name || '').toLowerCase();
  const get = (...keys) => {
    for (const k of keys) for (const [ak, av] of Object.entries(args || {})) if (ak.toLowerCase() === k.toLowerCase() && typeof av === 'string') return av;
    return '';
  };
  if (HOOK_SHELL.has(tool)) {
    const line = get('CommandLine', 'command', 'commandLine', 'Input', 'input');
    const cwd = get('Cwd', 'cwd') || ctx.cwd;
    return line ? classifyCommand(line, { ...ctx, cwd }) : [{ key: 'shell.run', target: tool }];
  }
  if (HOOK_CHANGE.has(tool) || HOOK_READ.has(tool)) {
    const kind = HOOK_CHANGE.has(tool) ? 'change' : 'read';
    const paths = pathArgs(args);
    return paths.length ? paths.flatMap((p) => classifyPath(p, kind, ctx)) : [{ key: `files.${kind}`, target: tool }];
  }
  if (tool === 'clipboard') return [{ key: 'computer.see', target: 'clipboard' }];
  if (tool === 'mcp_tool' || tool === 'call_mcp_tool') {
    const server = get('ServerName', 'serverName', 'server', 'server_name');
    const t = get('ToolName', 'toolName', 'tool', 'name', 'tool_name');
    const inner = args?.Arguments ?? args?.arguments ?? args?.args ?? args?.Input ?? {};
    let parsed = inner;
    if (typeof inner === 'string') {
      try {
        parsed = JSON.parse(inner);
      } catch {
        parsed = {};
      }
    }
    return classifyMcpCall(server, t, parsed, ctx);
  }
  const m = /^mcp_(.+?)_(os_\w+)$/.exec(tool);
  if (m) return classifyMcpCall(m[1].replace(/_/g, '-'), m[2], args, ctx);
  const fast = /^mcp_agy-fast_fast_(\w+)$/.exec(tool);
  if (fast) return classifyAgyFast(fast[1], args, ctx);
  return [];
}

/**
 * agy-fast (bundled with Nimbus): each tool is checked as what it really does, the same as Antigravity's
 * own tools. Searching and reading are file reads, apply_edits changes files, run_checks runs commands.
 */
export function classifyAgyFast(tool, args = {}, ctx = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const home = ctx.home || os.homedir();
  const cwd = typeof a.cwd === 'string' && a.cwd.trim() ? expandPath(a.cwd, { cwd: ctx.cwd || home, home }) : ctx.cwd || home;
  const at = (p) => expandPath(p, { cwd, home });
  const list = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => typeof v === 'string' && v.trim();
  const reads = (paths) => (paths.length ? paths : [cwd]).flatMap((p) => classifyPath(at(p), 'read', ctx));
  switch (String(tool || '').toLowerCase()) {
    case 'batch_search':
      return reads(list(a.queries).map((q) => q?.path).filter(str));
    case 'quick_outline':
      return reads(list(a.paths).filter(str));
    case 'read_slices':
      return reads([...list(a.slices).map((x) => x?.path), ...list(a.outlines), ...list(a.lineRanges).map((r) => String(r).replace(/:[\d,\s-]+$/, ''))].filter(str));
    case 'apply_edits': {
      const paths = list(a.edits).map((e) => e?.path).filter(str);
      return paths.length ? paths.flatMap((p) => classifyPath(at(p), 'change', ctx)) : [{ key: 'files.change', target: 'agy-fast apply_edits' }];
    }
    case 'run_checks': {
      const cmds = list(a.commands).filter((c) => str(c?.command));
      if (!cmds.length) return [{ key: 'shell.run', target: 'agy-fast run_checks', opaque: 'no command given' }];
      return cmds.flatMap((c) => classifyCommand(c.command, { ...ctx, cwd: str(c.cwd) ? at(c.cwd) : cwd }));
    }
    default:
      return [{ key: 'shell.run', target: `agy-fast ${tool}`, opaque: 'unknown agy-fast tool' }];
  }
}

/** "gmail you@x.com: mutate send --to …" as an approval shows it. */
function googleTarget(a) {
  const args = Array.isArray(a?.args) ? a.args.map(String).join(' ') : '';
  return `${a?.app || 'google'}${a?.account ? ` ${a.account}` : ''}: ${args}`.slice(0, 200);
}

const OS_TOOLS = {
  os_ax_find: (a) => [{ key: 'computer.see', target: a?.app || 'accessibility tree' }],
  os_ax_action: (a) => [{ key: 'computer.control', target: `${a?.action || 'press'} ${a?.label || a?.query || a?.role || 'element'}`.trim() }],
  os_screenshot: () => [{ key: 'computer.see', target: 'screenshot' }],
  os_clipboard_read: () => [{ key: 'computer.see', target: 'clipboard' }],
  os_browser_active_tab: () => [{ key: 'computer.see', target: 'active browser tab' }],
  os_clipboard_write: () => [{ key: 'computer.control', target: 'clipboard' }],
  // Google accounts signed in in Nimbus: Gmail follows your mail settings; changes elsewhere always ask
  os_google_read: (a) => (/mail/i.test(String(a?.app || '')) ? [{ key: 'mail.read', target: googleTarget(a) }] : []),
  os_google_act: (a) => (/mail/i.test(String(a?.app || '')) ? [{ key: 'mail.send', target: googleTarget(a) }] : []),
  os_pointer: (a) => [{ key: 'computer.control', target: `${a?.action || 'pointer'} at ${a?.x ?? '?'},${a?.y ?? '?'}` }],
  os_ui_type: (a) => [{ key: 'computer.control', target: a?.text ? 'typing text' : `key ${a?.key || ''}`.trim() }],
  os_window_manage: () => [{ key: 'computer.control', target: 'windows' }],
  os_power: (a) => [{ key: 'computer.control', target: a?.action === 'sleep' ? 'put the computer to sleep' : a?.action === 'display_off' ? 'turn the screen off' : 'lock the screen' }],
  os_quit_app: (a) => [{ key: 'computer.control', target: `quit ${a?.appName || a?.name || 'app'}` }],
  os_fs_list: (a, ctx) => classifyPath(a?.dirPath || a?.path || '~', 'read', ctx),
  os_fs_read: (a, ctx) => classifyPath(a?.filePath || a?.path || '', 'read', ctx),
  os_pdf_text: (a, ctx) => classifyPath(a?.filePath || '', 'read', ctx),
  os_fs_search: (a, ctx) => classifyPath(a?.dirPath || '~', 'read', ctx),
  os_search_files: (a, ctx) => classifyPath(a?.dirPath || a?.scope || '~', 'read', ctx),
  os_reveal_file: (a, ctx) => classifyPath(a?.targetPath || '', 'read', ctx),
  os_fs_write: (a, ctx) => classifyPath(a?.filePath || '', 'change', ctx),
  os_fs_write_csv: (a, ctx) => classifyPath(a?.filePath || '', 'change', ctx),
  os_memory_read: (a, ctx) => classifyPath(a?.filePath || '', 'read', ctx),
  os_memory_write: (a, ctx) => classifyPath(a?.filePath || '', 'change', { ...ctx, memoryWrite: true }),
  os_roadmap_read: (a, ctx) => classifyPath(roadmapTarget(a, ctx), 'read', ctx),
  os_roadmap_write: (a, ctx) => classifyPath(roadmapTarget(a, ctx), 'change', { ...ctx, roadmapWrite: true }),
  os_shell_exec: (a, ctx) => classifyCommand(a?.command || '', { ...ctx, cwd: a?.cwd ? expandPath(a.cwd, { home: ctx.home }) : ctx.cwd || ctx.home || os.homedir() }),
  os_run_automation_script: (a) => {
    const script = String(a?.script || '');
    const as = classifyAppleScript(script);
    // PowerShell or unrecognised scripts are arbitrary code
    return [{ key: 'shell.run', target: script.slice(0, 200), opaque: as.length ? undefined : 'automation script' }, ...as];
  },
};

/**
 * The command lines a tool call would run when the tool is a shell by another name (Nimbus's own
 * os_shell_exec, agy-fast's run_checks, another server's `exec`): they are judged as commands, the same as
 * the ones typed in the terminal. '' for every other tool.
 */
export function mcpCommandLine(server, tool, args = {}) {
  let a = args;
  if (typeof a === 'string') {
    try {
      a = JSON.parse(a);
    } catch {
      return '';
    }
  }
  if (!a || typeof a !== 'object') return '';
  const t = String(tool || '').toLowerCase();
  if (String(server || '').toLowerCase().includes('agy-fast')) {
    return /run_checks$/.test(t) && Array.isArray(a.commands) ? a.commands.map((c) => c?.command).filter((c) => typeof c === 'string' && c.trim()).join('\n') : '';
  }
  return /(shell|exec|terminal|bash|command)/.test(t) && typeof a.command === 'string' ? a.command : '';
}

/** Classifies an MCP tool call: exact rules for Nimbus's OS server, name hints for others. */
function roadmapTarget(args, ctx) {
  const dataDir = ctx?.dataDir || defaultDataDir();
  const id = String(args?.projectId || '').trim();
  if (!/^[a-z0-9_-]{1,80}$/i.test(id)) return path.join(dataDir, 'roadmap', '_missing.json');
  return path.join(dataDir, 'roadmap', `${id}.json`);
}

export function classifyMcpCall(server, tool, args = {}, ctx = {}) {
  const s = String(server || '').toLowerCase();
  const t = String(tool || '').toLowerCase();
  if (OS_TOOLS[t] && (!s || s.includes('nimbus'))) return OS_TOOLS[t](args || {}, ctx);
  if (s.includes('nimbus') && t.startsWith('os_')) return [];
  if (s.includes('agy-fast')) return classifyAgyFast(t, args, ctx);
  const hay = `${s} ${t}`;
  const acts = /(send|reply|forward|post|delete|trash|archive|modify|update|label|move|create|draft|react|edit)/.test(t);
  if (/(gmail|mail|email|outlook|inbox)/.test(hay)) return [{ key: acts ? 'mail.send' : 'mail.read', target: `${server}/${tool}` }];
  if (/(imessage|messages|sms|whatsapp|telegram|signal|slack|discord|teams|chat)/.test(hay)) return [{ key: acts ? 'messages.send' : 'messages.read', target: `${server}/${tool}` }];
  if (/(screenshot|screen|computer|mouse|keyboard|click|type_text|keystroke)/.test(hay)) return [{ key: /(screenshot|screen_?read|capture)/.test(t) ? 'computer.see' : 'computer.control', target: `${server}/${tool}` }];
  if (/(shell|exec|terminal|bash|command)/.test(t)) {
    const line = typeof args?.command === 'string' ? args.command : '';
    return line ? classifyCommand(line, ctx) : [{ key: 'shell.run', target: `${server}/${tool}`, opaque: 'remote command' }];
  }
  const paths = pathArgs(args);
  if (paths.length && /(write|edit|create|delete|move|rename|copy|mkdir|remove)/.test(t)) return paths.flatMap((p) => classifyPath(p, 'change', ctx));
  if (paths.length) return paths.flatMap((p) => classifyPath(p, 'read', ctx));
  return [];
}

// ---- deciding --------------------------------------------------------------------------------

const LOCKED_TEXT = {
  credentials: (verb, target) => `Nimbus never lets the bot ${verb === 'read files' ? 'read' : 'change'} ${target}: it holds passwords, keys or sign-in cookies.`,
  control: (_verb, target) => `Nimbus never lets the bot change ${target}: that file decides what the bot is allowed to do.`,
  mailstore: (_verb, target) => `Nimbus never lets the bot change ${target} directly: that is your mail or messages database.`,
  memory: (_verb, target) => `${target} is a memory file other bots may be changing at the same moment, so it is only changed through os_memory_write.`,
  roadmap: (_verb, target) => `${target} is a roadmap file other bots may be changing at the same moment, so it is only changed through os_roadmap_write.`,
};
/** What the bot should do instead, for locks that have a safe route. */
const LOCKED_INSTEAD = {
  memory: 'Read it with os_memory_read, then write the complete new text with os_memory_write and the hash you got.',
  roadmap: 'Read it with os_roadmap_read, then write the complete new JSON with os_roadmap_write and the hash you got.',
};

/**
 * Decides a set of actions.
 * @param {Array<{key: string, target: string, locked?: string, opaque?: string|boolean}>} actions
 * @param {Record<string, string>} modes
 * @param {{rule?: 'allow'|'deny'|'ask'|null, ruleName?: string, builtinAsk?: string|null, autonomous?: boolean}} [extra]
 *   `rule`: the user's own rule that matched this call (allow / ask / deny), `builtinAsk`: a built-in ask-first pattern that matched.
 * @returns {{decision: 'allow'|'ask'|'deny', code: string, key: string|null, target: string, reason: string, agentReason: string}}
 */
export function decide(actions, modes = DEFAULT_MODES, extra = {}) {
  const list = actions.length ? actions : [];
  const mode = (k) => (MODES.includes(modes?.[k]) ? modes[k] : 'never');
  const res = (decision, code, a, reason) => ({
    decision,
    code,
    key: a?.key || null,
    target: a?.target || '',
    reason,
    agentReason:
      decision !== 'deny'
        ? reason
        : LOCKED_INSTEAD[code.slice('locked:'.length)]
          ? `${reason} ${LOCKED_INSTEAD[code.slice('locked:'.length)]}`
          : code.startsWith('locked:')
          ? `${reason} This cannot be allowed. Do not try to do it another way; tell the user what you could not do.`
          : `${reason} Do not try to do this another way; if it is needed, tell the user they can change it in Nimbus Studio > Permissions.`,
  });

  const locked = list.find((a) => a.locked);
  if (locked) return res('deny', `locked:${locked.locked}`, locked, LOCKED_TEXT[locked.locked](actionInfo(locked.key).verb, locked.target));

  // A "Sign in once" card is waiting (mcp-server/sign-in-pause.mjs): the person is typing a password, so
  // no screen access at all, not even in Autonomous mode
  const screen = extra.signInPause ? list.find((a) => String(a.key || '').startsWith('computer.')) : null;
  if (screen) {
    const reason = `Screen viewing and control are paused while the user signs in to ${extra.signInPause.site}.`;
    return { ...res('deny', 'paused:sign-in', screen, reason), agentReason: `${reason} Do not try another way. End your turn; carry on when the user says they are signed in.` };
  }

  // Autonomous mode bypasses Ask / Never / rules / opaque / built-in asks. Locked paths already returned above.
  if (extra.autonomous) {
    return res('allow', 'autonomous', list[0], 'Allowed because Autonomous mode is on. This was not asked.');
  }

  const never = list.find((a) => mode(a.key) === 'never');
  if (never) {
    const i = actionInfo(never.key);
    return res('deny', 'never', never, `${i.category} > ${i.action} is set to Never in Nimbus, so the bot can't ${i.verb}${never.target ? ` (${never.target.slice(0, 120)})` : ''}.`);
  }
  if (extra.rule === 'deny') return res('deny', 'rule:deny', list[0], `You set Nimbus to never allow ${extra.ruleName || 'this'}.`);
  if (extra.rule === 'allow') return res('allow', 'rule:allow', list[0], `You set Nimbus to always allow ${extra.ruleName || 'this'}.`);
  if (extra.rule === 'ask') return res('ask', 'rule:ask', list[0], `You set Nimbus to ask before ${extra.ruleName || 'this'}.`);

  const ask = list.find((a) => mode(a.key) === 'ask');
  if (ask) {
    const i = actionInfo(ask.key);
    return res('ask', 'ask', ask, `Nimbus asks before the bot can ${i.verb} (${i.category} > ${i.action} is set to Ask).`);
  }
  const opaque = list.find((a) => a.opaque);
  if (opaque) return res('ask', 'opaque', opaque, `Nimbus can't tell ahead of time what this command will do (${opaque.opaque === true ? 'hidden code' : opaque.opaque}), so it asks first.`);
  if (extra.builtinAsk) return res('ask', 'builtin', list[0], `Nimbus asks before ${extra.builtinAsk}.`);
  return res('allow', 'always', list[0], 'Allowed by your Nimbus permissions.');
}

/** True when any action is opaque or locked: "Always allow" must not be offered for such calls. */
export function unsafeToRemember(actions) {
  return actions.some((a) => a.opaque || a.locked);
}

// ---- audit log -------------------------------------------------------------------------------

const AUDIT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Appends one decision to <dataDir>/logs/permissions.jsonl (owner-only). Records what was decided and
 * why, never file contents or message text. Never throws: auditing must not break enforcement.
 */
export function audit(dataDir, entry) {
  try {
    const file = path.join(dataDir, AUDIT_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      if (fs.statSync(file).size > AUDIT_MAX_BYTES) fs.renameSync(file, `${file}.1`);
    } catch {
      /* no file yet */
    }
    const line = JSON.stringify({
      at: new Date().toISOString(),
      source: entry.source,
      conversationId: entry.conversationId || undefined,
      tool: entry.tool ? String(entry.tool).slice(0, 120) : undefined,
      decision: entry.decision,
      code: entry.code,
      key: entry.key || undefined,
      target: entry.target ? String(entry.target).replace(/\s+/g, ' ').slice(0, 200) : undefined,
    });
    fs.appendFileSync(file, line + '\n', { mode: 0o600 });
  } catch {
    /* ignore */
  }
}

/** Last `n` audit entries, newest first. */
export function readAudit(dataDir, n = 50) {
  try {
    const lines = fs.readFileSync(path.join(dataDir, AUDIT_FILE), 'utf8').trim().split('\n');
    return lines
      .slice(-n)
      .reverse()
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}
