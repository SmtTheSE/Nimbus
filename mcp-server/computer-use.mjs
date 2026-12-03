/**
 * Computer use: pointer actions, the take-over switch, and apps the bot never drives.
 *
 * The bot "drives" when it clicks, types or moves windows. Every such action:
 *   1. is refused while the user has taken over (a flag file in the data dir, set by the take-over
 *      key in the app and cleared when the user next sends the bot a message),
 *   2. is refused while a password manager or the keychain is the front app,
 *   3. leaves a "driving" mark the app watches to show the "Nimbus is driving" overlay.
 *
 * Pointer events: macOS posts CoreGraphics events through JXA (no extra install), Windows calls
 * user32 through PowerShell. Coordinates are in screenshot pixels by default and are converted to
 * screen points with the display scale, so the model can click what it saw in os_screenshot.
 */
import fs from 'node:fs';
import path from 'node:path';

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

const num = (v, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > 100000) throw new Error(`${name} must be a number on the screen.`);
  return Math.round(n * 100) / 100;
};

/**
 * JXA source for one pointer action on macOS (run with `osascript -l JavaScript`).
 * action: move | click | double_click | right_click | drag | scroll
 * space: 'screenshot' (pixels, divided by the display scale) or 'points'.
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
const scale = ${space === 'points' ? '1' : '$.NSScreen.mainScreen.backingScaleFactor || 1'};
const pt = (x, y) => $.CGPointMake(x / scale, y / scale);
const post = (type, p, button, clicks) => {
  const e = $.CGEventCreateMouseEvent(null, type, p, button);
  if (clicks) $.CGEventSetIntegerValueField(e, 1, clicks);
  $.CGEventPost(0, e);
  delay(0.02);
};
const at = pt(${X}, ${Y});
const action = ${JSON.stringify(a)};
post(5, at, 0, 0);
if (action === 'click') { post(1, at, 0, 1); post(2, at, 0, 1); }
if (action === 'double_click') { post(1, at, 0, 1); post(2, at, 0, 1); post(1, at, 0, 2); post(2, at, 0, 2); }
if (action === 'right_click') { post(3, at, 1, 1); post(4, at, 1, 1); }
if (action === 'drag') {
  const to = pt(${TX}, ${TY});
  post(1, at, 0, 1);
  for (let i = 1; i <= 12; i++) post(6, $.CGPointMake(at.x + (to.x - at.x) * i / 12, at.y + (to.y - at.y) * i / 12), 0, 0);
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
  const lines = [
    `Add-Type -Namespace Nimbus -Name Mouse -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int data, System.UIntPtr extra);'`,
    `[Nimbus.Mouse]::SetCursorPos(${X}, ${Y}) | Out-Null`,
  ];
  const ev = (flag, data = 0) => `[Nimbus.Mouse]::mouse_event(${flag}, 0, 0, ${data}, [System.UIntPtr]::Zero)`;
  if (a === 'click') lines.push(ev('0x2'), ev('0x4'));
  if (a === 'double_click') lines.push(ev('0x2'), ev('0x4'), ev('0x2'), ev('0x4'));
  if (a === 'right_click') lines.push(ev('0x8'), ev('0x10'));
  if (a === 'drag') {
    const TX = Math.round(num(toX, 'toX'));
    const TY = Math.round(num(toY, 'toY'));
    lines.push(ev('0x2'));
    for (let i = 1; i <= 12; i++) lines.push(`[Nimbus.Mouse]::SetCursorPos(${Math.round(X + ((TX - X) * i) / 12)}, ${Math.round(Y + ((TY - Y) * i) / 12)}) | Out-Null; Start-Sleep -Milliseconds 15`);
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
