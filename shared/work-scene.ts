/**
 * What the little mascot acts out while its bot works: writing a letter, reading, searching...
 * Chosen from the steps that really run (the request itself only before the first one), so the paper
 * plane flies when an email has truly gone out, and never because the bot says so. Pure.
 */
export type WorkScene =
  | 'think' | 'mail' | 'sent' | 'chat' | 'write' | 'read' | 'search' | 'web' | 'calendar' | 'remind' | 'draw'
  | 'code' | 'test' | 'bug' | 'build' | 'install' | 'commit' | 'diff' | 'push' | 'shipped'
  | 'chart' | 'slides' | 'files' | 'click' | 'music' | 'remember' | 'team' | 'key';

export interface SceneStep {
  status: string;
  toolName?: string;
  args?: Record<string, unknown>;
  label?: string;
  outputPreview?: string;
}

const SEND = /\bmutate[\\"',\s]+(?:send(?:-with-attachment|-draft)?|reply|forward)\b/;
const SEND_TOOL = /(?:^|_)(?:send|reply|forward)_?(?:to_)?(?:an?_)?(?:g?mail|email|message|draft)|(?:g?mail|email)_(?:send|reply|forward)/;
/** A send that came back refused, held or failed did not go out. */
const NOT_SENT = /\b(?:not sent|denied|refused|error|failed|failure|invalid|unauthori[sz]ed|not allowed|waiting for)\b/i;

/**
 * How a step really went. Engines report a command that failed, or that moved to the background, as a
 * finished step: only the text says so.
 */
function outcome(step: SceneStep): 'running' | 'done' | 'failed' {
  if (step.status === 'running') return 'running';
  if (step.status !== 'done') return 'failed';
  const said = (step.outputPreview ?? '').slice(0, 600);
  if (/\brunning (?:as a|in the) background\b|\bbackground task with task id\b/i.test(said)) return 'running';
  return /\b(?:failed|exited) with (?:exit )?code:? *-?[1-9]|\bexit code:? *-?[1-9]/i.test(said) ? 'failed' : 'done';
}

function textOf(step: SceneStep): { tool: string; all: string } {
  const a = step.args ?? {};
  const inner = String(a.ToolName ?? a.toolName ?? '');
  const tool = `${step.toolName ?? ''} ${inner}`.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase().trim();
  let args = '';
  try {
    args = JSON.stringify(a).slice(0, 4000);
  } catch {
    /* nothing to read */
  }
  return { tool, all: `${tool} ${args}`.toLowerCase() };
}

export function isEmailSend(step: SceneStep): boolean {
  const { tool, all } = textOf(step);
  if (/--help\b|--dry-run\b/.test(all) || /slack|telegram|whatsapp|imessage|discord/.test(tool)) return false;
  return SEND_TOOL.test(tool) || (/\bgmail\b/.test(all) && SEND.test(all));
}

/** The command a shell step runs, without quoted text: a commit message is not a command. */
function shellOf(step: SceneStep, tool: string): string {
  if (!/run_command|shell|run_checks|\bbash\b|\bexec\b/.test(tool)) return '';
  const a = step.args ?? {};
  const inner = (a.Arguments ?? a.arguments ?? {}) as Record<string, unknown>;
  const checks = Array.isArray(a.commands) ? a.commands.map((c) => (typeof c === 'string' ? c : String((c as { command?: unknown })?.command ?? ''))).join(' ; ') : '';
  const line = [a.CommandLine, a.commandLine, a.command, a.cmd, inner.command, checks].find((v) => typeof v === 'string' && v) as string | undefined;
  return (line ?? '').replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, ' ').toLowerCase().slice(0, 2000) || ' ';
}

const TESTS = /\b(?:pytest|vitest|jest|mocha|rspec|playwright|tsc|typecheck|lint|eslint|ruff|clippy)\b|\b(?:npm|pnpm|yarn|bun|cargo|go|swift|make|deno|node)\s+(?:run\s+|--)?test\b/;

/** Coding work, by the command. A line that does several things is known by the one that matters most. */
function codeScene(cmd: string, step: SceneStep): WorkScene {
  const fine = outcome(step) === 'done' && !/\b(?:error|rejected|failed|fatal|denied)\b/i.test((step.outputPreview ?? '').slice(0, 1500));
  if (/\bgit\s+(?:-\S+\s+)*push\b|\bgh\s+(?:pr\s+(?:create|merge)|release\s+create)\b|\b(?:npm|cargo)\s+publish\b|\bvercel\b|\b(?:run\s+)?deploy\b/.test(cmd) && !/--dry-run/.test(cmd)) return fine ? 'shipped' : 'push';
  if (TESTS.test(cmd)) return outcome(step) === 'failed' ? 'bug' : 'test';
  if (/\b(?:npm|pnpm|yarn|bun)\s+(?:i|ci|install|add)\b|\b(?:pip3?|brew|cargo|gem|apt(?:-get)?|winget)\s+(?:install|add)\b/.test(cmd)) return 'install';
  if (/\b(?:build|webpack|electron-builder|xcodebuild|gradle|make|compile|docker)\b/.test(cmd)) return 'build';
  if (/\bgit\s+(?:-\S+\s+)*(?:diff|status|log|show|blame)\b|\bgh\s+pr\s+(?:view|diff|checks|review)\b/.test(cmd)) return 'diff';
  if (/\bgit\b/.test(cmd)) return 'commit';
  if (/\bcurl\b|\bwget\b/.test(cmd)) return 'web';
  if (/^\s*(?:cd\s+\S+\s*&&\s*)?(?:mv|cp|mkdir|unzip|zip|tar|trash|rm|rsync)\b/.test(cmd)) return 'files';
  if (/\b(?:rg|grep|find|fd|ls|tree)\b/.test(cmd)) return 'search';
  if (/\b(?:cat|head|tail|less|sed\s+-n)\b/.test(cmd)) return 'read';
  return 'code';
}

/** The scene for one step, or null when nothing about it can be drawn. */
export function sceneOf(step: SceneStep): WorkScene | null {
  const { tool, all } = textOf(step);
  if (isEmailSend(step)) return outcome(step) === 'done' && !NOT_SENT.test((step.outputPreview ?? '').slice(0, 400)) ? 'sent' : 'mail';
  const cmd = shellOf(step, tool);
  // What it works with: the tool's name, or the command. Never what a file or a search is about
  const by = cmd || tool + (/os_google/.test(tool) ? all : '');
  if (/\bgmail\b|(?:^|_)(?:e?mail|inbox)(?:_|\b)/.test(by)) return /draft|\bmutate\b|compose/.test(all) ? 'mail' : 'read';
  if (/remind|alarm/.test(by)) return 'remind';
  if (/calendar|\bgcal|_event\b/.test(by)) return 'calendar';
  if (/gsheets|spreadsheet|write_csv|excel/.test(by)) return 'chart';
  if (/gslides|slides|pptx|keynote/.test(by)) return 'slides';
  if (/gdocs/.test(by)) return /\bmutate\b|write|create|update|insert/.test(all) ? 'write' : 'read';
  if (/gdrive/.test(by)) return /\bmutate\b/.test(all) ? 'files' : 'read';
  if (/slack|telegram|whatsapp|imessage|discord|send_message|\bimsg\b/.test(by) || (/osascript/.test(by) && /application \W*"?messages/.test(all))) return 'chat';
  if (cmd) return /\b(?:magick|convert|ffmpeg|sips)\b/.test(cmd) ? 'draw' : codeScene(cmd, step);
  if (/generate_image|image_gen|figma|canva/.test(tool)) return 'draw';
  if (/memory_(?:write|read)|save_memory/.test(tool)) return 'remember';
  if (/invoke_subagent|handoff|delegate|spawn_agent/.test(tool)) return 'team';
  if (/vault|sign_in/.test(tool)) return 'key';
  if (/os_media|music|spotify/.test(tool)) return 'music';
  if (/browser|read_url|open_url|web_fetch/.test(tool)) return 'web';
  if (/search|grep|find_by_name|codebase|os_ax_find/.test(tool)) return 'search';
  if (/os_ax_action|os_pointer|os_ui_type|os_open_app|os_quit_app|window_manage|automation_script|os_screenshot/.test(tool)) return 'click';
  const file = String(step.args?.TargetFile ?? step.args?.AbsolutePath ?? step.args?.filePath ?? step.args?.path ?? step.args?.file_path ?? '').toLowerCase();
  if (/move|rename|copy_file|delete|trash|create_dir|mkdir|reveal_file/.test(tool)) return 'files';
  if (/write|edit|replace|apply_edits|create_file/.test(tool)) {
    if (/\.(?:csv|xlsx?|numbers)$/.test(file)) return 'chart';
    if (/\.(?:pptx?|key)$/.test(file)) return 'slides';
    return /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|cc?|cpp|h|cs|php|sh|css|html|json|ya?ml|toml|sql|vue|svelte)$/.test(file) || /apply_edits/.test(tool) ? 'code' : 'write';
  }
  if (/read|view|outline|list_dir|fs_list|pdf|slices/.test(tool)) return 'read';
  return null;
}

/** Before the first step there is only the request to go on. First match wins. */
const ASKED: [WorkScene, RegExp][] = [
  ['mail', /\b(?:write|send|draft|compose|reply to|answer|forward|shoot)\b[^.?!]{0,60}\be?-?mails?\b|^(?:please |can you |could you )?e-?mail (?!s\b)\w+|\breply to\b/],
  ['chat', /\b(?:text|message|imessage|slack|whatsapp|telegram)\s+\w+|\bsend\b[^.?!]{0,40}\b(?:text|message)\b/],
  ['remind', /\bremind(?:er)?\b|\balarm\b|\btimer\b/],
  ['calendar', /\b(?:schedule|calendar|meeting|appointment|plan my (?:day|week))\b/],
  ['bug', /\b(?:bugs?|crash(?:es|ing)?|debug|broken|failing)\b/],
  ['test', /\b(?:run|write|add|fix)\b[^.?!]{0,30}\btests?\b/],
  ['push', /\b(?:push|deploy|release|ship)\b/],
  ['commit', /\bcommit\b|\bmerge\b|\brebase\b/],
  ['diff', /\breview\b[^.?!]{0,30}\b(?:code|pr|pull request|changes|diff)\b|\bpull request\b/],
  ['install', /\binstall\b|\bdownload\b/],
  ['build', /\bbuild\b/],
  ['code', /\b(?:code|repo|refactor|function|script|website|web ?page)\b/],
  ['slides', /\b(?:slides?|deck|presentation|keynote)\b/],
  ['chart', /\b(?:spreadsheet|sheet|excel|chart|budget|expenses|csv)\b/],
  ['draw', /\b(?:draw|image|picture|logo|poster|illustration|design)\b/],
  ['music', /\b(?:music|song|playlist|play some|spotify)\b/],
  ['files', /\b(?:tidy|organi[sz]e|clean up|sort|rename|move)\b[^.?!]{0,40}\b(?:files?|folders?|downloads?|desktop|photos|screenshots)\b/],
  ['remember', /^(?:please )?remember\b/],
  ['key', /\b(?:sign|log) ?in\b/],
  ['web', /https?:\/\/|\b(?:web ?site|browse|open)\b[^.?!]{0,30}\b(?:site|page|\.com)\b/],
  ['search', /\b(?:search|find|look up|research|compare|latest|news)\b/],
  ['read', /\b(?:read|summari[sz]e|check|review|go through)\b/],
  ['write', /\b(?:write|draft|report|document|essay|brief)\b/],
];

function sceneOfPrompt(prompt: string): WorkScene {
  const t = prompt.replace(/\[Attached files:[^\]]*\]/gi, '').trim().toLowerCase().slice(0, 400);
  return ASKED.find(([, words]) => words.test(t))?.[0] ?? 'think';
}

export function workScene(input: { steps?: readonly SceneStep[]; prompt?: string; talking?: boolean }): WorkScene {
  const steps = input.steps ?? [];
  const running = steps.findLast((s) => s.status === 'running');
  if (running) return sceneOf(running) ?? 'think';
  const last = steps.findLast((s) => s.status === 'done' || s.status === 'error');
  const seen = last ? sceneOf(last) : null;
  // Of what went wrong only failing tests are worth a scene: there is a bug to catch
  const scene = last && outcome(last) === 'failed' && seen !== 'bug' ? null : seen;
  if (scene === 'sent' || scene === 'shipped') return scene;
  // Writing its answer: hands off the props
  if (input.talking) return 'think';
  return scene ?? (steps.length ? 'think' : sceneOfPrompt(input.prompt ?? ''));
}
