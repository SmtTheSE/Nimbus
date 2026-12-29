import os from 'node:os';
import { looksLikeAppName } from '../shared/app-name.ts';
import path from 'node:path';
import { plainFailureMessage } from '../shared/voice.ts';
import { isReplyRewritePrompt } from '../shared/reply-rewrite.ts';

/** Keep quick replies consistent with the model-backed route, without an opening catchphrase. */
function cloud(kind: 'agree' | 'oops', text: string): string {
  return kind === 'oops' ? plainFailureMessage(text) : text.trim();
}

/**
 * Result of a traced MCP tool call (see NimbusOrchestrator._executeTracedTool).
 * `parsed` is the tool's JSON payload: shapes differ per OS-control tool, so it stays `any`.
 */
export interface FastToolResult {
  text: string;
  parsed?: any;
  isError?: boolean;
  denied?: boolean;
  durationMs?: number;
}

export type FastExecTool = (serverId: string, toolName: string, args: Record<string, unknown>) => Promise<FastToolResult>;

/** Minimal MCP Hub surface used by the fast router. */
export interface FastRouterMcpHub {
  callTool(serverId: string, toolName: string, args: Record<string, unknown>, opts?: { skipApproval?: boolean }): Promise<unknown>;
  getSnapshot(): { totalTools: number; servers: Array<{ name: string; status: string; toolCount: number }> };
}

/** Minimal store surface used by the fast router. */
export interface FastRouterStore {
  updateSettings(patch: { safetyMode: 'auto' | 'smart' | 'strict' }): unknown;
  getState(): { settings: { safetyMode?: string } };
}

export interface FastLocalCommandOptions {
  prompt: string;
  store: FastRouterStore;
  mcpHub: FastRouterMcpHub;
  execTool: FastExecTool;
}

const QUICK_SITES: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  yt: 'https://www.youtube.com',
  github: 'https://github.com',
  gh: 'https://github.com',
  gmail: 'https://mail.google.com',
  mail: 'https://mail.google.com',
  calendar: 'https://calendar.google.com',
  gcal: 'https://calendar.google.com',
  drive: 'https://drive.google.com',
  google: 'https://www.google.com',
  grok: 'https://grok.com',
  x: 'https://x.com',
  twitter: 'https://x.com',
  chatgpt: 'https://chatgpt.com',
  claude: 'https://claude.ai',
  reddit: 'https://www.reddit.com',
  hn: 'https://news.ycombinator.com',
  localhost: 'http://localhost:3000',
};

/**
 * Sub-100ms Natural-Language Daily & Coding Router.
 * Executes everyday OS, browser, window, timer, clipboard, file, git, and MCP commands
 * directly via live MCP tools without slow cloud round-trips.
 * Returns string reply if handled locally, or `null` to delegate to AI reasoning.
 */
export async function tryFastLocalCommand({ prompt, store, mcpHub, execTool }: FastLocalCommandOptions): Promise<string | null> {
  if (isReplyRewritePrompt(prompt)) return null;
  let failed: FastToolResult | undefined;
  try {
    return await runFastLocalCommand({ prompt, store, mcpHub, execTool: async (serverId, toolName, args) => {
      const result = await execTool(serverId, toolName, args);
      if (result.denied || result.isError) {
        failed = result;
        throw new Error('Quick action did not complete');
      }
      // Raw tool output remains in the execution trace, not in the everyday reply.
      return { ...result, text: 'Done.' };
    } });
  } catch (error) {
    if (!failed) throw error;
    return plainFailureMessage(failed.text, failed.denied);
  }
}

async function runFastLocalCommand({ prompt, store, mcpHub, execTool }: FastLocalCommandOptions): Promise<string | null> {
  const raw = prompt.trim();
  const lower = raw.toLowerCase();

  // 1. Instant conversational greetings & help (<5ms)
  if (/^(hi|hey|hy|hello|yo|sup|nimbus|ping|test)[!?. ]*$/i.test(raw)) {
    return cloud('agree', 'What do you want handled?');
  }

  if (/^(help|commands|\/help|what can you do\??)$/i.test(raw)) {
    return 'I can tidy a folder, open an app, take a screenshot, or set a timer.';
  }

  // 2. Instant Time / Date / Network / Uptime
  if (/^(what('?s| is) the )?(time|date|day)(\s+now)?\??$/i.test(raw)) {
    const now = new Date();
    return cloud('agree', `**${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}** — ${now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`);
  }

  // 3. Instant Desktop Timer -> fires real native OS notification!
  const timerMatch = raw.match(/^(?:set\s+)?(?:a\s+)?timer\s+(?:for\s+)?(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)(?:\s+(?:for\s+)?(.+))?$/i);
  if (timerMatch) {
    const amount = Number(timerMatch[1]);
    const unit = timerMatch[2].toLowerCase().startsWith('s') ? 'sec' : 'min';
    const label = (timerMatch[3] || 'Timer finished').trim();
    const ms = Math.min(amount * (unit === 'sec' ? 1000 : 60000), 6 * 60 * 60 * 1000);
    setTimeout(() => {
      mcpHub
        .callTool('nimbus-os-control', 'os_notify', { title: 'Nimbus Timer', message: label }, { skipApproval: true })
        .catch(() => {});
    }, ms);
    return cloud('agree', `Timer set for **${amount} ${unit}** — I'll notify you: *"${label}"*.`);
  }

  // 4. Safety mode quick toggles
  // The whole message must ask for it: "don't use full auto" or a pasted page must not turn approvals off
  if (/^(?:\/auto|auto mode|(?:(?:please )?(?:turn on|switch to|enable|use|go) )?(?:full auto|god mode)(?: mode)?(?: on)?)[.!]*$/.test(lower)) {
    store.updateSettings({ safetyMode: 'auto' });
    return 'Full Auto is on. Actions will run without asking you first.';
  }
  if (lower === '/smart' || lower === 'smart guard') {
    store.updateSettings({ safetyMode: 'smart' });
    return 'Smart Guard is on. I will ask before making changes or running commands.';
  }
  if (lower === '/strict' || lower === 'strict mode') {
    store.updateSettings({ safetyMode: 'strict' });
    return 'Strict mode is on. I will ask before each action.';
  }

  // 5. MCP Hub status
  if (lower === '/mcp' || /^(list|show)\s+mcp/i.test(raw) || lower === 'mcp status' || lower === 'tools') {
    const snap = mcpHub.getSnapshot();
    const connected = snap.servers.filter((s) => s.status === 'connected').length;
    return `${connected} of ${snap.servers.length} connected apps are ready. You can manage them in Settings.`;
  }

  // 6. Whole-device check-up: disk, battery health, memory, busy apps, restart, internet
  const DEVICE = '(?:mac|macbook|pc|computer|laptop|device)';
  if (
    lower === '/check' ||
    new RegExp(`^(?:please\\s+)?(?:check|scan)\\s+(?:up\\s+)?(?:on\\s+)?(?:everything\\s+on\\s+)?(?:my|this)\\s+${DEVICE}$`, 'i').test(raw.replace(/[?.!]+$/, '')) ||
    /^(?:run\s+a\s+|do\s+a\s+)?(?:device|computer|health)\s*check(?:[-\s]?up)?$/i.test(raw.replace(/[?.!]+$/, '')) ||
    new RegExp(`^(?:how\\s+is\\s+my\\s+${DEVICE}(?:\\s+doing)?|is\\s+(?:anything|something)\\s+wrong\\s+with\\s+my\\s+${DEVICE})$`, 'i').test(raw.replace(/[?.!]+$/, ''))
  ) {
    const res = await execTool('nimbus-os-control', 'os_device_check', {});
    return res.parsed?.summary || cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // 6b. System telemetry
  if (
    lower === '/sys' ||
    /^(system\s*(status|info)|sys\s*info|specs|battery|ram|cpu|memory)\??$/i.test(raw)
  ) {
    const res = await execTool('nimbus-os-control', 'os_system_info', {});
    const d = res.parsed;
    if (d) {
      return `Your battery is ${d.battery}. Dark mode is ${d.darkMode ? 'on' : 'off'}, and ${d.frontmostApp || 'the desktop'} is in front.`;
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // 7. Running apps
  if (
    lower === '/apps' ||
    /^(list|show|what('?s| are)?)\s*(running|open)?\s*apps\??$/i.test(raw) ||
    lower === 'apps'
  ) {
    const res = await execTool('nimbus-os-control', 'os_list_apps', {});
    const d = res.parsed;
    if (d?.apps) {
      const names = d.apps.slice(0, 5).map((a: { name: string }) => a.name).join(', ');
      return `You have ${d.count} apps open${names ? `: ${names}${d.apps.length > 5 ? ', and others' : ''}` : ''}.`;
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // 8. Open windows
  if (/^(list|show)\s*(open\s*)?windows$/i.test(raw) || lower === 'windows') {
    const res = await execTool('nimbus-os-control', 'os_list_windows', {});
    const d = res.parsed;
    if (d?.windows) {
      return `You have ${d.count} windows open: ${d.windows.slice(0, 5).map((w: { app: string }) => w.app).join(', ')}${d.windows.length > 5 ? ', and others' : ''}.`;
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // 9. Screenshot
  if (lower === '/snap' || /^(take\s+a\s+)?(screenshot|capture\s+screen|snap\s+screen|screen\s*shot)$/i.test(raw)) {
    const res = await execTool('nimbus-os-control', 'os_screenshot', {});
    return res.parsed?.filePath ? cloud('agree', "Here's the screenshot.") : cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // 10. Dark / Light mode
  if (lower === '/dark' || /^(toggle\s+)?(dark|light)\s*mode$/i.test(raw) || /^(enable|turn on|switch to)\s+(dark|light)\s*mode$/i.test(raw)) {
    const mode = lower.includes('light') ? 'light' : lower.includes('enable') || lower.includes('turn on') || lower.includes('switch to dark') ? 'dark' : 'toggle';
    const res = await execTool('nimbus-os-control', 'os_dark_mode', { mode });
    return cloud(res.isError ? 'oops' : 'agree', `Switched to **${res.parsed?.darkMode ? 'Dark Mode' : 'Light Mode'}**.`);
  }

  // 11. Clipboard
  if (/^(read\s+)?clipboard$/i.test(raw) || lower === 'what did i copy' || lower === 'paste') {
    const res = await execTool('nimbus-os-control', 'os_clipboard_read', {});
    return res.parsed?.content ? `You copied:\n${res.parsed.content.slice(0, 1200)}` : 'There is no copied text.';
  }
  const copyMatch = raw.match(/^(?:copy|set clipboard(?: to)?)\s+(.+)/i);
  if (copyMatch) {
    await execTool('nimbus-os-control', 'os_clipboard_write', { text: copyMatch[1].trim() });
    return 'Copied your text.';
  }

  // 12. Active browser tab
  if (/^(active\s+tab|browser\s+tab|what\s+tab(\s+am\s+i\s+on)?|current\s+url)\??$/i.test(raw)) {
    const res = await execTool('nimbus-os-control', 'os_browser_active_tab', { browser: 'auto' });
    const d = res.parsed;
    return cloud(res.isError ? 'oops' : 'agree', d?.browser ? `**${d.browser}** — ${d.title}\n${d.url || ''}` : d?.message || res.text);
  }

  // 13. Volume / Mute
  const volMatch = lower.match(/^(?:set\s+)?(?:volume|sound)\s*(?:to|at|=)?\s*(\d{1,3})%?$/);
  if (volMatch || /^(mute|unmute)(\s+audio|\s+sound)?$/i.test(raw)) {
    const args: { volume?: number; muted?: boolean } = volMatch
      ? { volume: Math.min(100, Math.max(0, Number(volMatch[1]))) }
      : { muted: !lower.includes('unmute') };
    const res = await execTool('nimbus-os-control', 'os_volume_set', args);
    return cloud(res.isError ? 'oops' : 'agree', `Audio → ${res.parsed?.muted ? 'Muted' : `${res.parsed?.volume ?? args.volume ?? ''}%`}`);
  }

  // 13b. Music: play, pause, skip
  const bare = lower.replace(/[?.!]+$/, '').trim();
  const media =
    /^(?:play|resume)(?:\s+(?:the\s+)?(?:music|song|track))?$/.test(bare) ? 'play'
    : /^(?:pause|stop)\s+(?:the\s+)?(?:music|song|track)$/.test(bare) ? 'pause'
    : /^(?:next|skip)(?:\s+this)?\s+(?:song|track)$/.test(bare) ? 'next'
    : /^(?:previous|prev|last)\s+(?:song|track)$/.test(bare) ? 'previous'
    : null;
  if (media) {
    const res = await execTool('nimbus-os-control', 'os_media', { action: media });
    const d = res.parsed;
    if (d?.status === 'nothing_playing') return 'Nothing is playing: Spotify and Music are both closed.';
    const done = { play: 'Playing', pause: 'Paused', next: 'Skipped to the next track', previous: 'Went back a track' }[media];
    return d?.track ? `${done}${media === 'pause' ? '' : `: ${d.track}`}.` : `${done}.`;
  }

  // 13c. Lock, screen off, sleep
  const power = new RegExp(`^lock\\s+(?:my\\s+|the\\s+)?(?:screen|${DEVICE})$`).test(bare) ? 'lock'
    : /^turn\s+off\s+(?:my\s+|the\s+)?(?:screen|display)$/.test(bare) ? 'display_off'
    : new RegExp(`^(?:put\\s+(?:my\\s+|the\\s+)?${DEVICE}\\s+to\\s+sleep|sleep\\s+(?:my\\s+|the\\s+)?${DEVICE})$`).test(bare) ? 'sleep'
    : null;
  if (power) {
    await execTool('nimbus-os-control', 'os_power', { action: power });
    return { lock: 'Locked your screen.', display_off: 'Turned the screen off.', sleep: 'Putting the computer to sleep.' }[power];
  }

  // 13d. Brightness
  const brightMatch = bare.match(/^(?:set\s+)?(?:screen\s+)?brightness\s*(?:to|at|=)?\s*(\d{1,3})%?$/);
  const brightStep = /^(?:(?:screen\s+)?brightness\s+up|brighter|brighten(?:\s+the)?\s+screen)$/.test(bare) ? 'up'
    : /^(?:(?:screen\s+)?brightness\s+down|dimmer|dim(?:\s+the)?\s+screen)$/.test(bare) ? 'down'
    : null;
  if (brightMatch || brightStep) {
    const args = brightMatch ? { level: Math.min(100, Number(brightMatch[1])) } : { change: brightStep };
    await execTool('nimbus-os-control', 'os_brightness', args);
    return brightMatch ? `Brightness set to ${args.level}%.` : brightStep === 'up' ? 'Made the screen brighter.' : 'Dimmed the screen.';
  }

  // 14. Speak / Notify
  const sayMatch = raw.match(/^(?:say|speak)\s+(.+)/i);
  if (sayMatch) {
    await execTool('nimbus-os-control', 'os_speak', { text: sayMatch[1].trim() });
    return 'Said it aloud.';
  }
  const notifyMatch = raw.match(/^notify\s+(.+)/i);
  if (notifyMatch) {
    await execTool('nimbus-os-control', 'os_notify', { title: 'Nimbus', message: notifyMatch[1].trim() });
    return 'Sent the notification.';
  }

  // 15. Quick web search (`google ...`, `youtube ...`)
  const googleMatch = raw.match(/^(?:google|web\s+search)\s+(.+)/i);
  if (googleMatch) {
    const url = `https://www.google.com/search?q=${encodeURIComponent(googleMatch[1].trim())}`;
    await execTool('nimbus-os-control', 'os_open_url', { url });
    return cloud('agree', `Searching Google for **${googleMatch[1].trim()}**.`);
  }
  const ytMatch = raw.match(/^(?:youtube|yt)\s+(.+)/i);
  if (ytMatch) {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(ytMatch[1].trim())}`;
    await execTool('nimbus-os-control', 'os_open_url', { url });
    return cloud('agree', `Searching YouTube for **${ytMatch[1].trim()}**.`);
  }

  // 16. Open URL / Quick site / Desktop App
  const urlMatch = raw.match(/(https?:\/\/[^\s]+)/i);
  if (urlMatch && /^(open|go to|visit|browse)\b/i.test(raw)) {
    await execTool('nimbus-os-control', 'os_open_url', { url: urlMatch[1] });
    return cloud('agree', `Opened ${urlMatch[1]}.`);
  }
  const openMatch = raw.match(/^(?:open|launch|focus|switch to)\s+(.+)/i);
  // "open a pull request from my branch" is a job for the bot, not an app to launch
  if (openMatch && (QUICK_SITES[openMatch[1].trim().toLowerCase()] || /^[a-z0-9-]+\.(com|org|io|dev|ai|app|net|co)(\/.*)?$/i.test(openMatch[1].trim()) || looksLikeAppName(openMatch[1]))) {
    const target = openMatch[1].trim();
    const siteKey = target.toLowerCase();
    if (QUICK_SITES[siteKey]) {
      await execTool('nimbus-os-control', 'os_open_url', { url: QUICK_SITES[siteKey] });
      return `Opened ${target}.`;
    }
    if (/^[a-z0-9-]+\.(com|org|io|dev|ai|app|net|co)(\/.*)?$/i.test(target)) {
      const fullUrl = `https://${target}`;
      await execTool('nimbus-os-control', 'os_open_url', { url: fullUrl });
      return cloud('agree', `Opened ${fullUrl}.`);
    }
    const res = await execTool('nimbus-os-control', 'os_open_app', { appName: target });
    return res.isError ? cloud('oops', `Could not open **${target}**: ${res.text}`) : cloud('agree', `Opened **${target}**.`);
  }

  // 17. Quit / Close app
  const quitMatch = raw.match(/^(?:quit|close|kill)\s+(.+)/i);
  if (quitMatch && looksLikeAppName(quitMatch[1])) {
    const appName = quitMatch[1].trim();
    const res = await execTool('nimbus-os-control', 'os_quit_app', { appName });
    if (res.denied) return cloud('oops', res.text);
    return res.isError ? cloud('oops', res.text) : cloud('agree', `Requested quit for **${appName}**.`);
  }

  // 18. Window snapping
  const winMatch = lower.match(/^(?:\/focus|(?:snap|window|arrange|move|tile|resize).*?(maximize|max|left|right|center|top_left|top_right)|maximize|center\s+window)$/);
  if (winMatch) {
    const token = winMatch[1] || (lower.includes('max') ? 'maximize' : 'center');
    const preset = token === 'max' ? 'maximize' : token;
    const res = await execTool('nimbus-os-control', 'os_window_manage', { preset });
    return preset === 'maximize' ? 'Made your window full size.' : `Moved your window ${preset.replace(/_/g, ' ')}.`;
  }

  // 19. Workspace-free Files & Code (`ls`, `read`, `find`, `grep`, `reveal`, `git status`, `run`)
  const lsMatch = raw.match(/^(?:ls|dir|list\s+files)(?:\s+(?:in\s+)?(.+))?$/i);
  if (lsMatch) {
    const dirPath = (lsMatch[1] || '~').trim();
    const res = await execTool('nimbus-os-control', 'os_fs_list', { dirPath });
    const d = res.parsed;
    if (d?.items) {
      const names = d.items.slice(0, 5).map((i: { name: string }) => i.name).join(', ');
      return `${d.count} items${names ? `: ${names}${d.items.length > 5 ? ', and others' : ''}` : ''}.`;
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  const readMatch = raw.match(/^(?:read|cat|view)\s+([^\s]+)$/i);
  if (readMatch) {
    const res = await execTool('nimbus-os-control', 'os_fs_read', { filePath: readMatch[1], startLine: 1, endLine: 120 });
    const d = res.parsed;
    if (d?.content !== undefined) {
      return cloud('agree', `**${d.filePath}** (lines ${d.range[0]}–${d.range[1]} of ${d.totalLines})\n\`\`\`\n${d.content.slice(0, 4000)}\n\`\`\``);
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  const revealMatch = raw.match(/^(?:reveal|show\s+in\s+finder|show\s+in\s+explorer)\s+(.+)/i);
  if (revealMatch) {
    const res = await execTool('nimbus-os-control', 'os_reveal_file', { targetPath: revealMatch[1].trim() });
    return res.isError ? cloud('oops', res.text) : cloud('agree', `Revealed \`${res.parsed?.path || revealMatch[1].trim()}\`.`);
  }

  const grepMatch = raw.match(/^grep\s+([^\s]+)(?:\s+in\s+(.+))?$/i);
  if (grepMatch) {
    const res = await execTool('nimbus-os-control', 'os_fs_search', {
      pattern: grepMatch[1],
      dirPath: (grepMatch[2] || '~').trim(),
      maxResults: 25,
    });
    const d = res.parsed;
    if (d?.matches) {
      return cloud('agree', `**Search "${d.pattern}" in ${d.dirPath} (${d.count})**\n\`\`\`\n${d.matches.join('\n') || '(no matches)'}\n\`\`\``);
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // Only run a local file search when the user explicitly asks for files, or gives a single filename/token
  // (e.g. "find budget" or "find files for invoice"). Natural-language requests like "find 24 hour cafes..."
  // must fall through to the AI model for web/reasoning search.
  const findMatch =
    raw.match(/^(?:find|search)\s+files?\s+(?:for\s+|named\s+)?([^\r\n]+)$/i) ||
    raw.match(/^(?:find|search)\s+([^\s]+)$/i);
  if (findMatch && !/^(?:me|out|all|any|some|a|an|the|it|this|that|what|where|when|why|how)$/i.test(findMatch[1].trim())) {
    const res = await execTool('nimbus-os-control', 'os_search_files', { query: findMatch[1].trim(), limit: 15 });
    const d = res.parsed;
    if (d?.files) {
      const names = d.files.slice(0, 5).map((f: string) => /[\\/]/.test(raw) ? f : path.win32.basename(f)).join(', ');
      return names ? `Found ${d.count} files: ${names}${d.files.length > 5 ? ', and others' : ''}.` : 'No matching files found.';
    }
    return cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  const gitMatch = raw.match(/^git\s+(status|log|branch|diff)(?:\s+(?:in\s+)?(.+))?$/i);
  if (gitMatch) {
    const sub = gitMatch[1].toLowerCase();
    const cwd = (gitMatch[2] || os.homedir()).trim();
    const cmd = sub === 'log' ? 'git log -n 8 --oneline' : `git ${sub}`;
    const res = await execTool('nimbus-os-control', 'os_shell_exec', { command: cmd, cwd });
    if (res.denied) return cloud('oops', res.text);
    const d = res.parsed;
    return d
      ? cloud(res.isError ? 'oops' : 'agree', `**\`${cmd}\`** (\`${d.cwd}\`)\n\`\`\`\n${d.stdout || d.stderr || '(clean)'}\n\`\`\``)
      : cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // Only what is plainly typed as a command: `$ ls`, or run `ls` in backticks. "Run my business week…" is a
  // request in plain words and goes to the bot; it must never reach the shell.
  const runMatch = raw.match(/^\$[ \t]+([^\r\n]+)$/) || raw.match(/^(?:run|exec|shell)\s+`([^`\r\n]+)`$/i);
  if (runMatch) {
    const res = await execTool('nimbus-os-control', 'os_shell_exec', { command: runMatch[1].trim() });
    if (res.denied) return cloud('oops', res.text);
    const d = res.parsed;
    return d
      ? cloud(res.isError ? 'oops' : 'agree', `**Shell**${d.cwd ? ` (\`${d.cwd}\`)` : ''}\n\`\`\`\n${d.stdout || d.stderr || '(no output)'}\n\`\`\``)
      : cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  // 20. Quick QC Health Sweep
  if (lower === '/qc' || lower === 'quality check' || lower === 'qc') {
    const res = await execTool('nimbus-os-control', 'os_device_check', {});
    return res.parsed?.summary || cloud(res.isError ? 'oops' : 'agree', res.text);
  }

  return null;
}
