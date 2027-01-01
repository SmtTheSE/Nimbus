import { toSecondPerson } from './pronouns.ts';
import { VERBS, ingOf, pastOf } from './verbs.ts';

/** Plain progress text; raw tool names and arguments remain in the execution trace. */
const GOOGLE_APP_NAMES: Record<string, string> = { gmail: 'Gmail', gdrive: 'Google Drive', gdocs: 'Google Docs', gsheets: 'Google Sheets', gslides: 'Google Slides', gcalendar: 'Google Calendar' };

export function unwrapToolCall(toolName: string, args?: Record<string, unknown>): { effectiveTool: string; effectiveArgs: Record<string, unknown> } {
  const raw = (toolName || '').trim();
  const a = args && typeof args === 'object' ? args : {};
  if (raw === 'call_mcp_tool' && typeof a.ToolName === 'string' && a.ToolName.trim()) {
    const inner = a.Arguments && typeof a.Arguments === 'object' ? a.Arguments as Record<string, unknown> : {};
    return { effectiveTool: bareToolName(a.ToolName.trim()), effectiveArgs: inner };
  }
  return { effectiveTool: bareToolName(raw), effectiveArgs: a };
}

/**
 * The tool's own name without the server it came through: "nimbus-os-control/os_fs_write",
 * "nimbus-os-control__os_fs_write", "mcp_nimbus-os-control_os_fs_write" and "agy-fast_fast/batch_search"
 * all describe the same step as "os_fs_write" / "batch_search".
 */
export function bareToolName(name: string): string {
  const n = String(name || '').trim();
  const slash = n.lastIndexOf('/');
  if (slash >= 0) return n.slice(slash + 1);
  const hub = n.lastIndexOf('__');
  if (hub >= 0) return n.slice(hub + 2);
  const os = /(?:^|_)(os_[a-z_]+)$/.exec(n);
  if (os && n.startsWith('mcp_')) return os[1];
  return n;
}

/**
 * Words a non-technical person should never see in a progress line: identifiers (os_fs_write, fs write),
 * paths, file types, commands and engine names. "Sending the invoice" passes; "os write config.json" does not.
 */
const TECH_WORDS = new RegExp([
  '[`{}<>\\\\/|=]', '\\b\\w+_\\w+\\b', '\\b\\w+\\.(?:tsx?|jsx?|mjs|cjs|py|json|md|ya?ml|sh|exe|db|log)\\b',
  '\\bos(?:[ _-]+\\w+|$)', '\\b(?:fs|mcp|api|cli|stdout|stderr|stdin|exec|shell|bash|zsh|sudo|argv|args|json|regex|grep|sed|awk|ripgrep|rg|cwd|env|pid|uuid|http|url|endpoint|repo|git|npm|npx|pnpm|node|tsc|typecheck|lint|subagent|orchestrat\\w*|synthesiz\\w*|llm|tokens?|gemini|gpt|claude|flash|model|antigravity|agy|acp|tool ?call|call_mcp_tool|run_command|mutate|readonly|send-draft|create-draft)\\b',
].join('|'), 'i');

/**
 * Antigravity's per-step `toolSummary`, written by the bot for this very step, as a progress line. Only
 * when it starts with a plain verb and passes the tech-word check; otherwise '' and the tool decides.
 */
export function summaryLine(summary: unknown, done = false): string {
  const text = typeof summary === 'string' ? summary.replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '') : '';
  const [first, ...rest] = text.split(' ');
  if (!first || !rest.length || !VERBS.has(first.toLowerCase())) return '';
  const form = done ? pastOf : ingOf;
  // "Compile and check X" -> "Compiling and checking X" (or "Compiled and checked X" once done)
  const tail = rest.join(' ').replace(/\b(and|then) (\w+)\b/gi, (m, joint: string, verb: string) => (VERBS.has(verb.toLowerCase()) ? `${joint} ${form(verb).toLowerCase()}` : m));
  const line = toSecondPerson(`${form(first)} ${tail}`);
  return line.length <= 60 && plainProgressLabel(line) === line ? line : '';
}

/** Model-written milestones must not expose internal identifiers or paths. */
export function plainProgressLabel(value: string, running = true): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 70 || TECH_WORDS.test(text)) {
    return running ? 'Working on it' : 'Finished this step';
  }
  return text;
}

/** Names that are secrets wherever they live: never shown, even as a file name. */
const SECRET_NAME = /^(\.env(\..+)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|p12|pfx|key|keychain-db)|credentials(\.json)?|token\.json|service[-_]account.*\.json|.*(secret|password|passwd).*)$/i;

/** Text from tool arguments, cut short, on one line, with no markup. */
function snippet(value: unknown, max = 40): string {
  const text = String(value ?? '').replace(/[`<>{}]/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The last part of a path ("recorder.ts"), or '' for a secret or a bare folder separator. */
/** Code and config files are named in words ("your file"), not by their technical names. Documents keep theirs. */
const CODE_FILE = /^\.|\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|sh|bash|zsh|ps1|json|jsonl|ya?ml|toml|ini|conf|cfg|env|lock|log|db|sqlite|sql|plist|xml|gradle|mdx?|d\.ts)$/i;

function fileName(value: unknown): string {
  const raw = String(value ?? '').trim().replace(/^file:\/\//, '').replace(/[\\/]+$/, '');
  const base = raw.split(/[\\/]/).pop() || '';
  if (!base || base === '~' || SECRET_NAME.test(base) || CODE_FILE.test(base)) return '';
  return snippet(base, 36);
}

function hostOf(value: unknown): string {
  try {
    return new URL(String(value)).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const firstString = (a: Record<string, unknown>, keys: string[]): unknown => keys.map((k) => a[k]).find((v) => typeof v === 'string' && v.trim());
const PATH_KEYS = ['AbsolutePath', 'TargetFile', 'Path', 'path', 'filePath', 'file', 'FilePath', 'DirectoryPath', 'dir', 'directory', 'folder'];

/** Several files touched at once: "3 files", or the one name. */
function filesPhrase(list: unknown): string {
  if (!Array.isArray(list) || !list.length) return '';
  const names = list.map((x) => fileName(typeof x === 'string' ? x : (x as { path?: unknown; file?: unknown })?.path ?? (x as { file?: unknown })?.file)).filter(Boolean);
  if (list.length === 1) return names[0] || '';
  return `${list.length} files`;
}

/** What a shell command is for, in everyday words. Never the command itself. */
function commandStep(command: string, running: boolean): string | null {
  const c = command.toLowerCase();
  const phrase = (doing: string, done: string) => (running ? doing : done);
  if (/\bgmail\b/.test(c)) {
    if (/\bsend\b/.test(c)) return phrase('Sending your email', 'Sent your email');
    if (/\bdraft\b/.test(c)) return phrase('Drafting your email', 'Drafted your email');
    return phrase('Checking your email', 'Checked your email');
  }
  if (/\bgcal(?:endar)?\b/.test(c)) return phrase('Checking your calendar', 'Checked your calendar');
  if (/\bgdrive\b/.test(c)) return phrase('Checking your files', 'Checked your files');
  if (/\bgdocs\b/.test(c)) return phrase('Working on your document', 'Finished the document step');
  if (/\bgsheets\b/.test(c)) return phrase('Working on your spreadsheet', 'Finished the spreadsheet step');
  if (/\b(?:test|pytest|vitest|jest|mocha)\b/.test(c)) return phrase('Running the tests', 'Ran the tests');
  if (/\b(?:tsc|typecheck|lint|eslint)\b/.test(c)) return phrase('Checking the work', 'Finished checking');
  if (/\b(?:install:app|electron-builder|dist:mac|dist:win)\b/.test(c)) return phrase('Building and installing the app', 'Built and installed the app');
  if (/\b(?:build|vite build|webpack|cargo build|make)\b/.test(c)) return phrase('Building the app', 'Built the app');
  if (/\b(?:npm|pnpm|yarn|pip|brew)\s+(?:i|install|add)\b/.test(c)) return phrase('Installing what it needs', 'Installed what it needs');
  if (/\bgit\s+push\b/.test(c)) return phrase('Pushing to GitHub', 'Pushed to GitHub');
  if (/\bgit\s+commit\b/.test(c)) return phrase('Saving a commit', 'Saved a commit');
  if (/\bgit\s+(?:pull|fetch)\b/.test(c)) return phrase('Getting the latest changes', 'Got the latest changes');
  if (/\bgit\s+(?:status|diff|log)\b/.test(c)) return phrase('Checking what changed', 'Checked what changed');
  if (/\bgh\s+pr\b/.test(c)) return phrase('Working on the pull request', 'Updated the pull request');
  if (/\b(?:curl|wget)\b/.test(c)) {
    const host = hostOf((command.match(/https?:\/\/\S+/) || [''])[0]);
    return host ? phrase(`Fetching ${host}`, `Fetched ${host}`) : phrase('Fetching a page', 'Fetched a page');
  }
  if (/\b(?:rg|grep|find|fd|ls|tree)\b/.test(c)) return phrase('Looking through the files', 'Looked through the files');
  if (/\b(?:ffmpeg|convert|magick|sips)\b/.test(c)) return phrase('Converting the media', 'Converted the media');
  if (/\b(?:open|osascript)\b/.test(c)) return phrase('Working in an app', 'Finished in the app');
  return null;
}

/** One short line for a tool step, specific to what it acts on. Unknown tools get a safe phrase, never an identifier. */
export function describeToolStep(toolName: string, args?: Record<string, unknown>, running = false): string {
  // The bot's own words for this step ("Find Nimbus repository path" -> "Finding Nimbus repository path"), when plain
  // once done, the same words in the past tense ("Set the wallpaper on every display")
  const own = summaryLine(args?.toolSummary, !running);
  if (own) return own;
  // Something of yours out of the Vault (backend/vault.ts): "your Visa 4242 on shop.com"
  if (toolName.startsWith('your ')) return `${running ? 'Using' : 'Use of'} ${toolName}`;
  const { effectiveTool, effectiveArgs: a } = unwrapToolCall(toolName, args);
  const lower = effectiveTool.toLowerCase();
  const phrase = (doing: string, done: string) => (running ? doing : done);
  // "Reading recorder.ts" / "Read recorder.ts", falling back to the generic words without a safe name
  const withName = (doing: string, done: string, name: string, generic: [string, string]) => (name ? phrase(`${doing} ${name}`, `${done} ${name}`) : phrase(...generic));

  if (lower === 'run_command' || lower === 'os_shell_exec' || lower === 'run_checks') {
    const cmds = lower === 'run_checks' && Array.isArray(a.commands) ? (a.commands as { command?: unknown }[]).map((x) => String(x?.command ?? '')) : [String(a.CommandLine || a.command || a.cmd || '')];
    for (const cmd of cmds) {
      const line = commandStep(cmd, running);
      if (line) return line;
    }
    return lower === 'run_checks' ? phrase('Running checks', 'Ran checks') : phrase('Working on your computer', 'Finished this step');
  }

  const file = fileName(firstString(a, PATH_KEYS));
  const query = snippet(firstString(a, ['query', 'Query', 'pattern', 'Pattern', 'q', 'search', 'SearchQuery', 'name']));
  const app = snippet(firstString(a, ['app', 'App', 'appName', 'application', 'bundleId']), 28);
  const host = hostOf(firstString(a, ['url', 'Url', 'URL', 'uri']));

  switch (lower) {
    case 'read_file': case 'view_file': case 'os_fs_read': case 'os_pdf_text':
      return withName('Reading', 'Read', file, ['Reading your file', 'Read your file']);
    case 'write_file': case 'write_to_file': case 'os_fs_write': case 'os_fs_write_csv':
      return withName('Writing', 'Wrote', file, ['Saving your file', 'Saved your file']);
    case 'edit_file': case 'replace_file_content': case 'multi_replace_file_content':
      return withName('Editing', 'Edited', file, ['Updating your file', 'Updated your file']);
    case 'apply_edits': {
      const f = filesPhrase(a.edits);
      return f ? phrase(`Editing ${f}`, `Edited ${f}`) : phrase('Updating your files', 'Updated your files');
    }
    case 'read_slices': {
      const f = filesPhrase(a.slices);
      return f ? phrase(`Reading ${f}`, `Read ${f}`) : phrase('Reading your files', 'Read your files');
    }
    case 'quick_outline':
      return phrase('Mapping out the code', 'Mapped out the code');
    case 'batch_search': {
      const q = Array.isArray(a.queries) ? snippet((a.queries as { pattern?: unknown }[])[0]?.pattern) : '';
      return q ? phrase(`Searching the code for ${q}`, `Searched the code for ${q}`) : phrase('Searching the code', 'Searched the code');
    }
    case 'grep_search': case 'codebase_search':
      return query ? phrase(`Searching the code for ${query}`, `Searched the code for ${query}`) : phrase('Searching the code', 'Searched the code');
    case 'list_dir': case 'os_fs_list':
      return withName('Looking in', 'Looked in', file, ['Checking your folder', 'Checked your folder']);
    case 'find_by_name': case 'os_fs_search': case 'os_search_files':
      return query && !/[\\/]/.test(query) ? phrase(`Looking for ${query}`, `Looked for ${query}`) : phrase('Looking for your files', 'Finished looking for files');
    case 'search_web':
      return query ? phrase(`Searching the web for ${query}`, `Searched the web for ${query}`) : phrase('Searching the web', 'Finished searching the web');
    case 'read_url_content': case 'browser_navigate': case 'os_open_url':
      return host ? phrase(`Opening ${host}`, `Opened ${host}`) : phrase('Opening the page', 'Opened the page');
    case 'os_open_app':
      return app ? phrase(`Opening ${app}`, `Opened ${app}`) : phrase('Opening the app', 'Opened the app');
    case 'os_quit_app':
      return app ? phrase(`Closing ${app}`, `Closed ${app}`) : phrase('Closing the app', 'Closed the app');
    case 'os_power': {
      const act = firstString(a, ['action']);
      if (act === 'sleep') return phrase('Putting the computer to sleep', 'Put the computer to sleep');
      if (act === 'display_off') return phrase('Turning the screen off', 'Turned the screen off');
      return phrase('Locking your screen', 'Locked your screen');
    }
    case 'os_reminder_set':
      return phrase('Setting your reminder', 'Set your reminder');
    case 'os_follow_up':
      return phrase('Keeping that in mind', 'Kept that in mind');
    case 'os_list':
      return phrase('Updating your list', 'Updated your list');
    case 'os_show_me':
      return phrase('Showing you on screen', 'Showed you on screen');
    case 'os_google_accounts':
      return phrase('Checking your Google accounts', 'Checked your Google accounts');
    case 'os_google_read': {
      const what = GOOGLE_APP_NAMES[String(firstString(a, ['app']) || '')] || 'Google';
      return phrase(`Reading ${what}`, `Read ${what}`);
    }
    case 'os_google_act': {
      const what = GOOGLE_APP_NAMES[String(firstString(a, ['app']) || '')] || 'Google';
      return phrase(`Working in ${what}`, `Worked in ${what}`);
    }
    case 'generate_image':
      return phrase('Making the image', 'Made the image');
  }

  const known: Record<string, [string, string]> = {
    invoke_subagent: ['Working on another part', 'Finished another part'],
    os_memory_read: ['Checking your preferences', 'Checked your preferences'], os_memory_write: ['Saving your preferences', 'Saved your preferences'],
    update_focus: ['Planning the next step', 'Planned the next step'], update_steps: ['Updating the plan', 'Updated the plan'],
    os_screenshot: ['Looking at your screen', 'Checked your screen'], os_system_info: ['Checking your computer', 'Checked your computer'],
    os_list_apps: ['Checking open apps', 'Checked open apps'], os_list_windows: ['Checking open windows', 'Checked open windows'],
    os_window_manage: ['Arranging your window', 'Arranged your window'],
    os_clipboard_read: ['Reading what you copied', 'Read what you copied'], os_clipboard_write: ['Copying your text', 'Copied your text'],
    os_notify: ['Sending a notification', 'Sent a notification'], os_volume_set: ['Adjusting the volume', 'Adjusted the volume'],
    os_dark_mode: ['Changing the appearance', 'Changed the appearance'],
    os_device_check: ['Checking your computer', 'Checked your computer'], os_media: ['Controlling your music', 'Controlled your music'],
    os_brightness: ['Adjusting the brightness', 'Adjusted the brightness'],
    os_vault_list: ['Checking your Vault', 'Checked your Vault'], os_vault_sign_in: ['Signing in for you', 'Signed in for you'], os_vault_new_login: ['Making a strong password', 'Made a strong password'], os_vault_card: ['Filling in your card', 'Filled in your card'],
    os_browser_active_tab: ['Checking your open page', 'Checked your open page'], os_reveal_file: ['Showing your file', 'Showed your file'],
    os_run_automation_script: ['Working in an app', 'Finished in the app'], os_ui_type: ['Typing your text', 'Typed your text'],
    os_pointer: ['Using your mouse', 'Finished this step'],
    os_ax_find: ['Finding the right button', 'Found the right button'],
    os_ax_action: ['Clicking through the app', 'Finished in the app'],
  };
  if (known[lower]) return known[lower][running ? 0 : 1];
  if (/gmail|email|(?:^|_)mail(?:_|$)/.test(lower)) return phrase('Working on your email', 'Finished the email step');
  if (/gdoc|google_doc/.test(lower)) return phrase('Working on your document', 'Finished the document step');
  if (/gsheet|spreadsheet/.test(lower)) return phrase('Working on your spreadsheet', 'Finished the spreadsheet step');
  if (/gcal|calendar/.test(lower)) return phrase('Checking your calendar', 'Checked your calendar');
  if (/gdrive|(?:^|_)drive(?:_|$)/.test(lower)) return phrase('Checking your files', 'Checked your files');
  return phrase('Working on it', 'Finished this step');
}

/** Hide legacy acknowledgements saved by older releases. */
export function isBareCloudAck(text: string | undefined | null): boolean {
  const clean = String(text || '').trim().replace(/[.!…]+$/, '');
  return /^(Woopie|Doopie|Yayyyyyy|Yippee|Ops|Oopsie|Ready.*|Thinking)$/i.test(clean);
}
