/**
 * Turns raw Antigravity / MCP tool calls + arguments into crisp, GrokBot-style human progress phrases
 * so the user always knows exactly what Nimbus is doing (never a raw tool name or generic "Yippee").
 */

function basenameOf(p: unknown): string {
  const s = String(p || '').trim();
  if (!s) return '';
  const parts = s.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || s;
}

function shortText(v: unknown, max = 42): string {
  const s = String(v || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function describeCommand(cmd: string, running: boolean): string {
  const c = cmd.trim();
  const lower = c.toLowerCase();
  if (!c) return running ? 'Running command' : 'Ran command';

  if (/\bgmail\b/.test(lower)) {
    if (/\bsend\b/.test(lower)) return running ? 'Sending email via Gmail' : 'Sent email via Gmail';
    if (/\bdraft\b/.test(lower)) return running ? 'Drafting email in Gmail' : 'Drafted email in Gmail';
    if (/\bsearch\b|\blist\b|\bread\b|\bget\b/.test(lower)) return running ? 'Checking Gmail' : 'Checked Gmail';
    return running ? 'Working in Gmail' : 'Updated Gmail';
  }
  if (/\bgcal\b|\bgcalendar\b/.test(lower)) {
    if (/\bcreate\b|\badd\b|\bupdate\b/.test(lower)) return running ? 'Updating Google Calendar' : 'Updated Google Calendar';
    return running ? 'Checking Google Calendar' : 'Checked Google Calendar';
  }
  if (/\bgdrive\b/.test(lower)) return running ? 'Checking Google Drive' : 'Checked Google Drive';
  if (/\bgdocs\b/.test(lower)) return running ? 'Working in Google Docs' : 'Updated Google Docs';
  if (/\bgsheets\b/.test(lower)) return running ? 'Working in Google Sheets' : 'Updated Google Sheets';
  if (/\bgit\s+(status|diff|log)\b/.test(lower)) return running ? 'Checking git history' : 'Checked git history';
  if (/\bgit\s+push\b/.test(lower)) return running ? 'Pushing changes' : 'Pushed changes';
  if (/\bgit\s+commit\b/.test(lower)) return running ? 'Committing changes' : 'Committed changes';
  if (/\b(npm|pnpm|yarn|pytest|vitest|jest|cargo)\s+test\b|node\s+--test\b/.test(lower)) {
    return running ? 'Running tests to verify' : 'Verified tests';
  }
  if (/\b(npm|pnpm|yarn)\s+run\s+build\b|\btsc\b/.test(lower)) {
    return running ? 'Building and checking types' : 'Built and checked types';
  }
  if (/\bcurl\b|\bfetch\b/.test(lower)) return running ? 'Fetching live data' : 'Fetched live data';
  if (/\bopen\s+/.test(lower)) return running ? 'Opening app or link' : 'Opened app or link';
  return running ? 'Running command' : 'Ran command';
}

/** Unwrap Antigravity's `call_mcp_tool` wrapper (`{ ToolName, Arguments }`) so we describe the real action. */
export function unwrapToolCall(
  toolName: string,
  args?: Record<string, unknown>
): { effectiveTool: string; effectiveArgs: Record<string, unknown> } {
  const raw = (toolName || '').trim();
  const a = args && typeof args === 'object' ? args : {};
  if (raw === 'call_mcp_tool' && typeof a.ToolName === 'string' && a.ToolName.trim()) {
    const inner = a.Arguments && typeof a.Arguments === 'object' ? (a.Arguments as Record<string, unknown>) : {};
    return { effectiveTool: a.ToolName.trim(), effectiveArgs: inner };
  }
  return { effectiveTool: raw, effectiveArgs: a };
}

/** Human-readable action phrase for a tool call, enriched with file/app/query/email context when available. */
export function describeToolStep(
  toolName: string,
  args?: Record<string, unknown>,
  running = false
): string {
  const { effectiveTool, effectiveArgs } = unwrapToolCall(toolName, args);
  const lower = effectiveTool.toLowerCase();

  if (lower === 'run_command' || lower === 'os_shell_exec') {
    const cmd = String(effectiveArgs.CommandLine || effectiveArgs.command || effectiveArgs.cmd || '');
    return describeCommand(cmd, running);
  }
  if (lower === 'read_file' || lower === 'os_fs_read') {
    const name = basenameOf(effectiveArgs.Path || effectiveArgs.filePath || effectiveArgs.path);
    return name ? `${running ? 'Reading' : 'Read'} ${name}` : running ? 'Reading file' : 'Read file';
  }
  if (lower === 'write_file' || lower === 'os_fs_write') {
    const name = basenameOf(effectiveArgs.Path || effectiveArgs.filePath || effectiveArgs.path);
    return name ? `${running ? 'Writing' : 'Wrote'} ${name}` : running ? 'Writing file' : 'Wrote file';
  }
  if (lower === 'edit_file') {
    const name = basenameOf(effectiveArgs.Path || effectiveArgs.filePath || effectiveArgs.path);
    return name ? `${running ? 'Updating' : 'Updated'} ${name}` : running ? 'Editing file' : 'Edited file';
  }
  if (lower === 'os_fs_list') {
    const dir = basenameOf(effectiveArgs.dirPath || effectiveArgs.path);
    return dir ? `${running ? 'Browsing' : 'Browsed'} ${dir}` : running ? 'Browsing folder' : 'Browsed folder';
  }
  if (lower === 'os_fs_search' || lower === 'os_search_files') {
    const q = shortText(effectiveArgs.query || effectiveArgs.pattern || effectiveArgs.name, 28);
    return q ? `${running ? 'Searching for' : 'Searched for'} "${q}"` : running ? 'Searching files' : 'Searched files';
  }
  if (lower === 'search_web') {
    const q = shortText(effectiveArgs.query, 34);
    return q ? `${running ? 'Searching web:' : 'Searched web:'} ${q}` : running ? 'Searching the web' : 'Searched the web';
  }
  if (lower === 'os_open_app' || lower === 'os_quit_app') {
    const app = shortText(effectiveArgs.appName || effectiveArgs.name, 24);
    const verb = lower === 'os_open_app' ? (running ? 'Opening' : 'Opened') : running ? 'Closing' : 'Closed';
    return app ? `${verb} ${app}` : `${verb} app`;
  }
  if (lower === 'invoke_subagent') {
    const role = shortText(effectiveArgs.Role || effectiveArgs.TypeName, 30);
    return role ? `${running ? 'Working with' : 'Completed'} ${role}` : running ? 'Working on subtask' : 'Completed subtask';
  }
  if (lower === 'os_memory_read') return running ? 'Checking your preferences' : 'Checked preferences';
  if (lower === 'os_memory_write') return running ? 'Saving to memory' : 'Saved to memory';
  if (lower === 'update_focus' || lower === 'update_steps') {
    const focus = shortText(effectiveArgs.focus, 40);
    if (focus) return focus;
  }

  const known: Record<string, [string, string]> = {
    os_screenshot: ['Taking a look at your screen', 'Checked your screen'],
    os_system_info: ['Checking system status', 'Checked system status'],
    os_list_apps: ['Checking open apps', 'Checked open apps'],
    os_list_windows: ['Checking open windows', 'Checked open windows'],
    os_window_manage: ['Arranging window', 'Arranged window'],
    os_clipboard_read: ['Reading clipboard', 'Read clipboard'],
    os_clipboard_write: ['Updating clipboard', 'Updated clipboard'],
    os_notify: ['Sending notification', 'Sent notification'],
    os_volume_set: ['Adjusting volume', 'Adjusted volume'],
    os_dark_mode: ['Switching appearance', 'Switched appearance'],
    os_open_url: ['Opening link', 'Opened link'],
    os_browser_active_tab: ['Checking active browser tab', 'Checked browser tab'],
    os_reveal_file: ['Revealing in Finder', 'Revealed file'],
    os_run_automation_script: ['Running automation', 'Ran automation'],
    os_ui_type: ['Typing into app', 'Typed into app'],
    os_pointer: ['Controlling pointer', 'Completed click'],
  };

  if (known[lower]) {
    return running ? known[lower][0] : known[lower][1];
  }
  if (lower.includes('gmail') || lower.includes('email') || lower.includes('mail')) {
    return running ? 'Working in Gmail' : 'Updated Gmail';
  }
  if (lower.includes('gdoc') || lower.includes('google_doc')) {
    return running ? 'Working in Google Docs' : 'Updated Google Docs';
  }
  if (lower.includes('gsheet') || lower.includes('spreadsheet')) {
    return running ? 'Working in Google Sheets' : 'Updated Google Sheets';
  }
  if (lower.includes('gcal') || lower.includes('calendar')) {
    return running ? 'Checking Google Calendar' : 'Checked Calendar';
  }
  if (lower.includes('gdrive') || lower.includes('drive')) {
    return running ? 'Checking Google Drive' : 'Checked Google Drive';
  }

  const pretty = effectiveTool.replace(/^os_/, '').replace(/[_-]+/g, ' ').trim();
  if (!pretty) return running ? 'Working on it' : 'Action completed';
  const titled = pretty.charAt(0).toUpperCase() + pretty.slice(1);
  return running ? `${titled}…` : titled;
}

/** True when a statusText string is just a cute mascot exclamation (not a real progress description). */
export function isBareCloudAck(text: string | undefined | null): boolean {
  const clean = String(text || '').trim().replace(/[.!…]+$/, '');
  return /^(Woopie|Doopie|Yayyyyyy|Yippee|Ops|Oopsie|Ready.*|Thinking)$/i.test(clean);
}
