/**
 * Computer use: pointer actions, the take-over switch, and apps the bot never drives.
 *
 * The bot "drives" when it clicks, types or moves windows. Every such action:
 *   1. is refused while the user has taken over (a flag file in the data dir, set by the take-over
 *      key in the app and cleared when the user next sends the bot a message),
 *   2. is refused while a password manager or the keychain is the front app,
 *   3. leaves a "driving" mark the app watches to show the "Nimbus is driving" overlay.
 *
 * The pointer glides to its target instead of jumping, so the user can follow it. Moving the mouse
 * during a glide takes over, the same as the take-over key.
 *
 * Pointer events: macOS posts CoreGraphics events through JXA (no extra install), Windows calls
 * user32 through PowerShell. Coordinates are in screenshot pixels by default and are converted to
 * screen points with the display scale, so the model can click what it saw in os_screenshot.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const TAKEOVER_FILE = 'takeover.json';
export const DRIVING_FILE = 'driving.json';
/** How long after the last control action the bot still counts as driving. */
export const DRIVING_FRESH_MS = 4000;

/** Apps the bot never clicks or types into: password managers and credential stores. */
export const SENSITIVE_APPS = Object.freeze([
  '1password',
  'bitwarden',
  'lastpass',
  'dashlane',
  'keeper',
  'enpass',
  'keepassxc',
  'keepass',
  'nordpass',
  'roboform',
  'proton pass',
  'keychain access',
  'passwords', // macOS 15+ Passwords app
  'credential manager',
  'security agent',
  'securityagent',
]);

/** True when the front app is one the bot must not drive. Matches whole app names, case-insensitive. */
export function isSensitiveApp(appName) {
  const n = String(appName || '').toLowerCase().replace(/\.(app|exe)$/, '').trim();
  if (!n) return false;
  return SENSITIVE_APPS.some((s) => n === s || n.startsWith(`${s} `) || n.endsWith(` ${s}`));
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

/** { active, at } — whether the user has the controls. */
export function readTakeover(dataDir) {
  const v = readJson(path.join(dataDir, TAKEOVER_FILE));
  return { active: Boolean(v?.active), at: v?.at || null };
}

export function setTakeover(dataDir, active, now = Date.now()) {
  writeJson(path.join(dataDir, TAKEOVER_FILE), { active: Boolean(active), at: new Date(now).toISOString() });
}

/** Records that the bot just drove the computer (the app shows the overlay while this is fresh). */
export function markDriving(dataDir, { action, app = '' } = {}, now = Date.now()) {
  writeJson(path.join(dataDir, DRIVING_FILE), { at: now, action: String(action || ''), app: String(app || '') });
}

/** Forgets the driving mark, so the overlay goes away at once (used on take-over). */
export function clearDriving(dataDir) {
  try {
    fs.rmSync(path.join(dataDir, DRIVING_FILE), { force: true });
  } catch {
    /* nothing to clear */
  }
}

/** The last driving mark when it is still fresh, else null. */
export function readDriving(dataDir, now = Date.now()) {
  const v = readJson(path.join(dataDir, DRIVING_FILE));
  if (!v || typeof v.at !== 'number' || now - v.at > DRIVING_FRESH_MS || now < v.at - 1000) return null;
  return v;
}

/**
 * Whether a control action may run. Returns a refusal reason for the model, or null.
 * `frontApp` is the app that would receive the input.
 */
export function controlRefusal(dataDir, frontApp) {
  const t = readTakeover(dataDir);
  if (t.active) {
    return 'The user took over the computer, so Nimbus stopped driving. Do not click, type or move windows. Tell the user where you stopped and wait until they send you a message.';
  }
  if (isSensitiveApp(frontApp)) {
    return `${frontApp} holds passwords, so Nimbus never clicks or types in it. Ask the user to do this part themselves.`;
  }
  return null;
}

/** The app that would receive clicks and keys right now ('' when it cannot be told). Synchronous, for the approval hook. */
export function frontAppNameSync(platform = process.platform, run = execFileSync) {
  try {
    if (platform === 'darwin') {
      return String(run('osascript', ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'], { timeout: 3000, encoding: 'utf8' })).trim();
    }
    if (platform === 'win32') {
      const ps = `Add-Type -Namespace Nimbus -Name Fg -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr h, out int p);'; $p = 0; [Nimbus.Fg]::GetWindowThreadProcessId([Nimbus.Fg]::GetForegroundWindow(), [ref]$p) | Out-Null; (Get-Process -Id $p).ProcessName`;
      return String(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 6000, encoding: 'utf8', windowsHide: true })).trim();
    }
  } catch {
    /* unknown front app: the take-over check still applies */
  }
  return '';
}

const num = (v, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > 100000) throw new Error(`${name} must be a number on the screen.`);
  return Math.round(n * 100) / 100;
};

/** Marks the error a pointer script throws when the window under the pointer belongs to a password app. */
export const SENSITIVE_WINDOW = 'NIMBUS_SENSITIVE_WINDOW:';

/** Marks the error a pointer script throws when the user moved the mouse while it was gliding. */
export const USER_MOVED = 'NIMBUS_USER_MOVED';

/** How far (in points) the user has to pull the pointer off its path to take over: more than a bump of the desk. */
export const GRAB_DISTANCE = 24;

/**
 * The points a glide passes through, ending exactly on the target: slow at both ends, quick in the
 * middle, and longer for a longer way (120 to 450 ms at `stepMs` a step).
 * Its source is also run inside the macOS script, so it must not use anything outside itself.
 */
export function glidePath(from, to, stepMs) {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if (dist < 1) return [{ x: to.x, y: to.y }];
  const steps = Math.round(Math.min(450, 120 + dist * 0.3) / stepMs);
  const path = [];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const k = t * t * t * (10 + t * (6 * t - 15));
    path.push({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
  }
  path.push({ x: to.x, y: to.y });
  return path;
}

/**
 * How far `p` is from the line between two steps of a glide. A pointer still catching up is on that
 * line, so only the user's own hand counts. Also run inside the macOS script.
 */
export function strayDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * JXA source for one pointer action on macOS (run with `osascript -l JavaScript`).
 * action: move | click | double_click | right_click | drag | scroll
 * space: 'screenshot' (pixels, divided by the primary display's scale, since os_screenshot captures
 * the primary display) or 'points'.
 * Before any event is posted, the script looks up the app that owns the window under each point
 * it will touch and throws SENSITIVE_WINDOW + the app name if it is a password app: the click lands
 * on whatever window is there, which need not be the front app.
 */
export function macPointerScript({ action, x, y, toX, toY, dx = 0, dy = 0, space = 'screenshot' }) {
  const a = String(action);
  if (!['move', 'click', 'double_click', 'right_click', 'drag', 'scroll'].includes(a)) throw new Error(`Unknown pointer action ${a}`);
  const X = num(x, 'x');
  const Y = num(y, 'y');
  const TX = a === 'drag' ? num(toX, 'toX') : 0;
  const TY = a === 'drag' ? num(toY, 'toY') : 0;
  const DX = a === 'scroll' ? Math.trunc(num(dx, 'dx')) : 0;
  const DY = a === 'scroll' ? Math.trunc(num(dy, 'dy')) : 0;
  return `ObjC.import('CoreGraphics'); ObjC.import('AppKit');
const scale = ${space === 'points' ? '1' : '$.NSScreen.screens.objectAtIndex(0).backingScaleFactor || 1'};
const pt = (x, y) => $.CGPointMake(x / scale, y / scale);
const SENSITIVE = ${JSON.stringify(SENSITIVE_APPS)};
const isSensitive = (name) => {
  const n = String(name || '').toLowerCase().replace(/\\.(app|exe)$/, '').trim();
  return !!n && SENSITIVE.some((s) => n === s || n.startsWith(s + ' ') || n.endsWith(' ' + s));
};
const ownerAt = (p) => {
  const info = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0)); // on screen, no desktop
  for (let i = 0; i < info.count; i++) {
    const w = info.objectAtIndex(i);
    if (Number(ObjC.unwrap(w.objectForKey('kCGWindowLayer'))) !== 0) continue;
    const b = ObjC.deepUnwrap(w.objectForKey('kCGWindowBounds'));
    if (p.x >= b.X && p.x < b.X + b.Width && p.y >= b.Y && p.y < b.Y + b.Height) return String(ObjC.unwrap(w.objectForKey('kCGWindowOwnerName')) || '');
  }
  return '';
};
const guard = (p) => { const o = ownerAt(p); if (isSensitive(o)) throw new Error(${JSON.stringify(SENSITIVE_WINDOW)} + o); };
const post = (type, p, button, clicks) => {
  const e = $.CGEventCreateMouseEvent(null, type, p, button);
  if (clicks) $.CGEventSetIntegerValueField(e, 1, clicks);
  $.CGEventPost(0, e);
  delay(0.02);
};
const at = pt(${X}, ${Y});
const action = ${JSON.stringify(a)};
guard(at);
if (action === 'drag') guard(pt(${TX}, ${TY}));
const glidePath = ${glidePath};
const strayDistance = ${strayDistance};
const where = () => { const p = $.CGEventGetLocation($.CGEventCreate(null)); return { x: p.x, y: p.y }; };
// Cocoa frames count up from the bottom of the primary display, pointer positions down from its top
const screens = ObjC.unwrap($.NSScreen.screens).map((s) => s.frame);
const onScreen = (p) => screens.some((f) => {
  const top = screens[0].size.height - f.origin.y - f.size.height;
  return p.x >= f.origin.x && p.x < f.origin.x + f.size.width && p.y >= top && p.y < top + f.size.height;
});
const glide = (type, to) => {
  const start = where();
  let prev = start;
  let last = start;
  let stray = 0;
  let moved = false;
  for (const p of glidePath(prev, to, 10)) {
    const e = $.CGEventCreateMouseEvent(null, type, $.CGPointMake(p.x, p.y), 0);
    $.CGEventPost(0, e);
    delay(0.01);
    const now = where();
    const still = now.x === last.x && now.y === last.y;
    if (!still) moved = true;
    // a pointer that stands still is not being pulled, and between displays the system holds it at an edge
    if (!still && onScreen(prev) && onScreen(p)) {
      const off = strayDistance(now, prev, p);
      if (off > 2) stray += off;
    }
    last = now;
    if (stray > ${GRAB_DISTANCE}) {
      if (type === 6) post(2, $.CGPointMake(where().x, where().y), 0, 1); // never leave the button held down
      throw new Error(${JSON.stringify(USER_MOVED)});
    }
    prev = p;
  }
  // without Accessibility access macOS drops the events and says nothing
  if (!moved && onScreen(to) && Math.hypot(to.x - start.x, to.y - start.y) > 2) throw new Error('Accessibility access is off: the pointer did not move');
};
glide(5, at);
if (action === 'click') { post(1, at, 0, 1); post(2, at, 0, 1); }
if (action === 'double_click') { post(1, at, 0, 1); post(2, at, 0, 1); post(1, at, 0, 2); post(2, at, 0, 2); }
if (action === 'right_click') { post(3, at, 1, 1); post(4, at, 1, 1); }
if (action === 'drag') {
  const to = pt(${TX}, ${TY});
  post(1, at, 0, 1);
  glide(6, to);
  post(2, to, 0, 1);
}
if (action === 'scroll') { const e = $.CGEventCreateScrollWheelEvent2(null, 1, 2, ${-DY}, ${-DX}, 0); $.CGEventPost(0, e); }
JSON.stringify({ x: at.x, y: at.y, scale });`;
}

/** PowerShell source for one pointer action on Windows (coordinates are screen pixels). */
export function winPointerScript({ action, x, y, toX, toY, dx = 0, dy = 0 }) {
  const a = String(action);
  if (!['move', 'click', 'double_click', 'right_click', 'drag', 'scroll'].includes(a)) throw new Error(`Unknown pointer action ${a}`);
  const X = Math.round(num(x, 'x'));
  const Y = Math.round(num(y, 'y'));
  const sensitive = SENSITIVE_APPS.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
  // POINT is passed by value as one 64-bit value (y in the high half), as WindowFromPoint expects on x64
  const guard = (gx, gy) =>
    `$h = [Nimbus.Mouse]::GetAncestor([Nimbus.Mouse]::WindowFromPoint([long](${gy}) * 4294967296 + ${gx}), 2); $p = 0; [Nimbus.Mouse]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null; ` +
    `$n = (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName; if ($n) { $l = $n.ToLower(); foreach ($s in @(${sensitive})) { if ($l -eq $s -or $l.StartsWith("$s ") -or $l.EndsWith(" $s")) { throw "${SENSITIVE_WINDOW}$n" } } }`;
  const lines = [
    `Add-Type -Namespace Nimbus -Name Mouse -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); public struct POINT { public int X; public int Y; } [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p); [DllImport("user32.dll")] public static extern System.IntPtr MonitorFromPoint(long p, uint f); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int data, System.UIntPtr extra); [DllImport("user32.dll")] public static extern System.IntPtr WindowFromPoint(long p); [DllImport("user32.dll")] public static extern System.IntPtr GetAncestor(System.IntPtr h, uint f); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr h, out int p);'`,
    guard(X, Y),
  ];
  if (a === 'drag') lines.push(guard(Math.round(num(toX, 'toX')), Math.round(num(toY, 'toY'))));
  // The same glide as on macOS (glidePath, strayDistance), written out because the start is only known here
  lines.push(`function Glide([int]$tx, [int]$ty, [bool]$held) {
  $c = New-Object Nimbus.Mouse+POINT
  [Nimbus.Mouse]::GetCursorPos([ref]$c) | Out-Null
  $fx = $c.X; $fy = $c.Y; $stray = 0.0
  $dist = [Math]::Sqrt([Math]::Pow($tx - $fx, 2) + [Math]::Pow($ty - $fy, 2))
  if ($dist -lt 1) { return }
  $steps = [int][Math]::Round([Math]::Min(450, 120 + $dist * 0.3) / 15)
  for ($i = 1; $i -le $steps; $i++) {
    $t = $i / $steps
    $k = $t * $t * $t * (10 + $t * (6 * $t - 15))
    $nx = [int][Math]::Round($fx + ($tx - $fx) * $k); $ny = [int][Math]::Round($fy + ($ty - $fy) * $k)
    [Nimbus.Mouse]::SetCursorPos($nx, $ny) | Out-Null
    Start-Sleep -Milliseconds 15
    [Nimbus.Mouse]::GetCursorPos([ref]$c) | Out-Null
    $seen = [Nimbus.Mouse]::MonitorFromPoint([long]$ny * 4294967296 + $nx, 0) -ne [System.IntPtr]::Zero
    if ($seen) {
      $off = [Math]::Sqrt([Math]::Pow($c.X - $nx, 2) + [Math]::Pow($c.Y - $ny, 2))
      if ($off -gt 2) { $stray += $off }
    }
    if ($stray -gt ${GRAB_DISTANCE}) {
      if ($held) { [Nimbus.Mouse]::mouse_event(0x4, 0, 0, 0, [System.UIntPtr]::Zero) }
      throw "${USER_MOVED}"
    }
  }
}`);
  lines.push(`Glide ${X} ${Y} $false`, `[Nimbus.Mouse]::SetCursorPos(${X}, ${Y}) | Out-Null`);
  const ev = (flag, data = 0) => `[Nimbus.Mouse]::mouse_event(${flag}, 0, 0, ${data}, [System.UIntPtr]::Zero)`;
  if (a === 'click') lines.push(ev('0x2'), ev('0x4'));
  if (a === 'double_click') lines.push(ev('0x2'), ev('0x4'), ev('0x2'), ev('0x4'));
  if (a === 'right_click') lines.push(ev('0x8'), ev('0x10'));
  if (a === 'drag') {
    const TX = Math.round(num(toX, 'toX'));
    const TY = Math.round(num(toY, 'toY'));
    lines.push(ev('0x2'));
    lines.push(`Glide ${TX} ${TY} $true`);
    lines.push(ev('0x4'));
  }
  if (a === 'scroll') {
    const DY = Math.trunc(num(dy, 'dy'));
    const DX = Math.trunc(num(dx, 'dx'));
    if (DY) lines.push(ev('0x800', -DY * 120));
    if (DX) lines.push(ev('0x1000', DX * 120));
  }
  return lines.join('\n');
}

/** The longest side of a screenshot the bot reads: a full Retina or 4K capture is slow for a model to look at. */
export const SHOT_MAX = 1568;

/** How many full-resolution pixels one pixel of a capture `width` x `height` stands for once it fits SHOT_MAX. */
export function shotRatio(width, height) {
  const long = Math.max(Number(width) || 0, Number(height) || 0);
  return long > SHOT_MAX ? long / SHOT_MAX : 1;
}

/**
 * JXA run after an action, in the same call: the app in front and its window's title, so the bot
 * can tell the step worked without taking another screenshot.
 */
export const MAC_AFTER_STATE = `ObjC.import('AppKit'); ObjC.import('CoreGraphics');
delay(0.15);
const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
const app = front ? String(ObjC.unwrap(front.localizedName) || '') : '';
const pid = front ? Number(front.processIdentifier) : -1;
let title = '';
const wins = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0));
for (let i = 0; i < wins.count; i++) {
  const w = wins.objectAtIndex(i);
  if (Number(ObjC.unwrap(w.objectForKey('kCGWindowLayer'))) !== 0) continue;
  if (Number(ObjC.unwrap(w.objectForKey('kCGWindowOwnerPID'))) !== pid) continue;
  title = String(ObjC.unwrap(w.objectForKey('kCGWindowName')) || '');
  break;
}
JSON.stringify({ app, window: title });`;

/** PowerShell for the same on Windows: the foreground window's app and title, as one line of JSON. */
export const WIN_AFTER_STATE = [
  `Add-Type -Namespace Nimbus -Name Front -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr h, out int p);'`,
  'Start-Sleep -Milliseconds 150',
  '$fh = [Nimbus.Front]::GetForegroundWindow(); $sb = New-Object System.Text.StringBuilder 512; [Nimbus.Front]::GetWindowText($fh, $sb, 512) | Out-Null; $fp = 0; [Nimbus.Front]::GetWindowThreadProcessId($fh, [ref]$fp) | Out-Null',
  '$fn = (Get-Process -Id $fp -ErrorAction SilentlyContinue).ProcessName',
  '@{ app = "$fn"; window = $sb.ToString() } | ConvertTo-Json -Compress',
].join('\n');

/** The after-state line a tool printed last, or null when there is none. */
export function parseAfterState(stdout) {
  const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).at(-1) || '';
  try {
    const v = JSON.parse(line);
    return v && typeof v === 'object' && typeof v.app === 'string' ? { app: v.app, window: String(v.window ?? '') } : null;
  } catch {
    return null;
  }
}
