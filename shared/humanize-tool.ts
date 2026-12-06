/** Plain progress text; raw tool names and arguments remain in the execution trace. */
export function unwrapToolCall(toolName: string, args?: Record<string, unknown>): { effectiveTool: string; effectiveArgs: Record<string, unknown> } {
  const raw = (toolName || '').trim();
  const a = args && typeof args === 'object' ? args : {};
  if (raw === 'call_mcp_tool' && typeof a.ToolName === 'string' && a.ToolName.trim()) {
    const inner = a.Arguments && typeof a.Arguments === 'object' ? a.Arguments as Record<string, unknown> : {};
    return { effectiveTool: a.ToolName.trim(), effectiveArgs: inner };
  }
  return { effectiveTool: raw, effectiveArgs: a };
}

/** Model-written milestones must not expose internal identifiers or paths. */
export function plainProgressLabel(value: string, running = true): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 70 || /[`{}<>\\/]|\b\w+_\w+\b|\b(?:API|MCP|tokens?|repo|endpoint|LLM|git|npm|pnpm|tsc|typecheck|subagent|orchestrat\w*|synthesiz\w*|gemini|gpt|claude|flash|model)\b|\b\w+\.(?:tsx?|jsx?|py|json|md|exe)\b/i.test(text)) {
    return running ? 'Working on it' : 'Finished this step';
  }
  return text;
}

/** Unknown tools get a safe phrase, never a prettified identifier or argument. */
export function describeToolStep(toolName: string, args?: Record<string, unknown>, running = false): string {
  const { effectiveTool, effectiveArgs } = unwrapToolCall(toolName, args);
  const lower = effectiveTool.toLowerCase();
  const phrase = (doing: string, done: string) => running ? doing : done;
  if (lower === 'run_command' || lower === 'os_shell_exec') {
    const command = String(effectiveArgs.CommandLine || effectiveArgs.command || effectiveArgs.cmd || '').toLowerCase();
    if (/\bgmail\b/.test(command)) {
      if (/\bsend\b/.test(command)) return phrase('Sending your email', 'Sent your email');
      if (/\bdraft\b/.test(command)) return phrase('Drafting your email', 'Drafted your email');
      return phrase('Checking your email', 'Checked your email');
    }
    if (/\bgcal(?:endar)?\b/.test(command)) return phrase('Checking your calendar', 'Checked your calendar');
    if (/\bgdrive\b/.test(command)) return phrase('Checking your files', 'Checked your files');
    if (/\bgdocs\b/.test(command)) return phrase('Working on your document', 'Finished the document step');
    if (/\bgsheets\b/.test(command)) return phrase('Working on your spreadsheet', 'Finished the spreadsheet step');
    if (/\b(?:test|build|tsc|pytest|vitest|jest)\b/.test(command)) return phrase('Checking the work', 'Finished checking');
    return phrase('Working on your computer', 'Finished this step');
  }
  const known: Record<string, [string, string]> = {
    read_file: ['Reading your file', 'Read your file'], os_fs_read: ['Reading your file', 'Read your file'],
    write_file: ['Saving your file', 'Saved your file'], os_fs_write: ['Saving your file', 'Saved your file'],
    edit_file: ['Updating your file', 'Updated your file'],
    os_fs_list: ['Checking your folder', 'Checked your folder'],
    os_fs_search: ['Looking for your files', 'Finished looking for files'], os_search_files: ['Looking for your files', 'Finished looking for files'],
    search_web: ['Searching the web', 'Finished searching the web'],
    os_open_app: ['Opening the app', 'Opened the app'], os_quit_app: ['Closing the app', 'Closed the app'],
    invoke_subagent: ['Working on another part', 'Finished another part'],
    os_memory_read: ['Checking your preferences', 'Checked your preferences'], os_memory_write: ['Saving your preferences', 'Saved your preferences'],
    update_focus: ['Planning the next step', 'Planned the next step'], update_steps: ['Updating the plan', 'Updated the plan'],
    os_screenshot: ['Looking at your screen', 'Checked your screen'], os_system_info: ['Checking your computer', 'Checked your computer'],
    os_list_apps: ['Checking open apps', 'Checked open apps'], os_list_windows: ['Checking open windows', 'Checked open windows'],
    os_window_manage: ['Arranging your window', 'Arranged your window'],
    os_clipboard_read: ['Reading what you copied', 'Read what you copied'], os_clipboard_write: ['Copying your text', 'Copied your text'],
    os_notify: ['Sending a notification', 'Sent a notification'], os_volume_set: ['Adjusting the volume', 'Adjusted the volume'],
    os_dark_mode: ['Changing the appearance', 'Changed the appearance'], os_open_url: ['Opening the page', 'Opened the page'],
    os_browser_active_tab: ['Checking your open page', 'Checked your open page'], os_reveal_file: ['Showing your file', 'Showed your file'],
    os_run_automation_script: ['Working on your computer', 'Finished this step'], os_ui_type: ['Entering your text', 'Entered your text'],
    os_pointer: ['Using your mouse', 'Finished this step'],
    os_ax_find: ['Checking the screen elements', 'Checked the screen elements'],
    os_ax_action: ['Interacting with the app', 'Finished this step'],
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
