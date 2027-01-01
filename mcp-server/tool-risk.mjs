/**
 * Risk classification for Smart Guard policy across built-in cross-platform OS MCP tools
 * (macOS + Windows) and any external connected MCP servers.
 */
export const SAFE_TOOLS = new Set([
  'os_system_info',
  'os_list_apps',
  'os_list_windows',
  'os_screenshot',
  'os_clipboard_read',
  'os_search_files',
  'os_browser_active_tab',
  'os_ax_find',
  'os_fs_list',
  'os_fs_read',
  'os_pdf_text',
  'os_fs_search',
  'os_reveal_file',
  'os_notify',
  'os_reminder_set',
  'os_follow_up',
  'os_show_me',
  'os_google_read',
  'os_list',
  'os_vault_list',
  'os_vault_sign_in',
  'os_vault_new_login',
  'os_vault_card',
  'os_speak',
  'os_open_app',
  'os_open_url',
  'os_window_manage',
  'os_volume_set',
  'os_dark_mode',
  'os_clipboard_write',
  'os_device_check',
  'os_media',
  'os_brightness',
]);

export const GUARDED_TOOLS = new Set([
  'os_google_act',
  'os_fs_write',
  'os_fs_write_csv',
  'os_quit_app',
  'os_run_automation_script',
  'os_ui_type',
  'os_pointer',
  'os_ax_action',
  'os_shell_exec',
  'os_power',
]);

const DESTRUCTIVE_NAME_HINTS = [
  'delete',
  'remove',
  'destroy',
  'drop',
  'write',
  'edit',
  'exec',
  'shell',
  'run_command',
  'bash',
  'powershell',
  'applescript',
  'automation_script',
  'quit',
  'kill',
  'send',
  'post',
  'publish',
  'deploy',
  'type',
  'click',
  'mutate',
  'create',
  'update',
];

export function classifyToolRisk(toolName, annotations = {}) {
  if (GUARDED_TOOLS.has(toolName)) return 'guarded';
  if (SAFE_TOOLS.has(toolName)) return 'safe';
  if (annotations?.readOnlyHint === true) return 'safe';
  if (annotations?.destructiveHint === true) return 'guarded';
  const lower = String(toolName || '').toLowerCase();
  for (const hint of DESTRUCTIVE_NAME_HINTS) {
    if (lower.includes(hint)) return 'guarded';
  }
  return 'safe';
}

export function requiresApproval(safetyMode, toolName, annotations = {}) {
  if (safetyMode === 'auto') return false;
  if (safetyMode === 'strict') return true;
  return classifyToolRisk(toolName, annotations) === 'guarded';
}
