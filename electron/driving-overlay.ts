/**
 * "Nimbus is driving": while the bot clicks, types or moves windows, a click-through frame around
 * the screen says so, and a take-over key stops it. The OS tool server leaves a driving mark on
 * every control action (mcp-server/computer-use.mjs); this watches that mark.
 *
 * The take-over key is registered only while the bot is driving, so it never steals a shortcut
 * from other apps the rest of the time. Moving the mouse while the pointer glides does the same (the
 * tool server sets the flag, this notices). Pressing the key sets the take-over flag (every later control
 * action is refused) and cancels the running turn. The flag clears when the user next messages
 * the bot.
 */
import { BrowserWindow, globalShortcut, screen } from 'electron';
import { clearDriving, readDriving, readTakeover, setTakeover } from '../mcp-server/computer-use.mjs';

/** Tried in order; the first one the OS lets us register is shown in the overlay. */
const TAKEOVER_KEYS = ['CommandOrControl+Shift+.', 'Control+Alt+Space'];
const POLL_MS = 400;

export interface DrivingOverlayOptions {
  dataDir: string;
  /** Stop the running turn. */
  cancelRun: () => void;
  /** Tell the user they have the controls. */
  notify: (title: string, body: string) => void;
  formatAccel: (accel: string) => string;
  /** Keep the overlay out of screenshots, so the bot never sees its own frame (default true). */
  hideFromCapture?: boolean;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-user-select:none;user-select:none}
.frame{position:fixed;inset:0;border:3px solid rgba(66,133,244,.9);border-radius:12px;box-shadow:inset 0 0 32px rgba(66,133,244,.32)}
.pill{position:fixed;left:50%;bottom:var(--bottom,28px);transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:8px 10px 8px 14px;
border-radius:999px;background:rgba(24,24,27,.92);color:#fafafa;font-size:13px;line-height:20px;letter-spacing:.01em;white-space:nowrap;
box-shadow:0 8px 28px rgba(0,0,0,.28),0 0 0 1px rgba(255,255,255,.08)}
.dot{flex:none;width:8px;height:8px;border-radius:50%;background:#4285f4;box-shadow:0 0 0 3px rgba(66,133,244,.25);animation:p 1.2s ease-in-out infinite}
.what{font-weight:500}
.take{display:flex;align-items:center;gap:6px;padding-left:10px;border-left:1px solid rgba(255,255,255,.16);color:rgba(250,250,250,.72)}
.take[hidden]{display:none}
.keys{display:flex;gap:3px}
kbd{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:5px;
font:600 12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#fff;background:rgba(255,255,255,.14);box-shadow:inset 0 -1px 0 rgba(255,255,255,.12)}
@keyframes p{50%{opacity:.35}}
</style></head><body><div class="frame"></div>
<div class="pill"><span class="dot"></span><span class="what" id="what">Nimbus is driving</span>
<span class="take" id="take" hidden><span id="press">Move the mouse or press</span><span class="keys" id="keys"></span><span id="after">to take over</span></span></div>
<script>
window.setInfo = (what, key, bottom) => {
  document.body.style.setProperty('--bottom', (bottom || 28) + 'px');
  document.getElementById('what').textContent = what;
  const take = document.getElementById('take');
  const keys = document.getElementById('keys');
  keys.replaceChildren();
  if (!key) { take.hidden = true; return; }
  const m = key.includes('+') ? null : /^([\u2318\u21e7\u2325\u2303]*)(.*)$/.exec(key);
  const parts = m ? [...Array.from(m[1]), ...(m[2] ? [m[2]] : [])] : key.split('+');
  for (const k of parts) { const el = document.createElement('kbd'); el.textContent = k; keys.appendChild(el); }
  take.hidden = false;
};
</script>
</body></html>`;

const ACTION_WORDS: Record<string, string> = {
  click: 'clicking',
  double_click: 'clicking',
  right_click: 'clicking',
  drag: 'dragging',
  scroll: 'scrolling',
  move: 'moving the pointer',
  ui_type: 'typing',
  ax_action: 'clicking',
  window_manage: 'arranging windows',
};

export function startDrivingOverlay(opts: DrivingOverlayOptions): () => void {
  let win: BrowserWindow | null = null;
  let key: string | null = null;
  let shown = false;
  let userHasControls = readTakeover(opts.dataDir).active;

  /** The display the pointer is on: the bot's clicks move the pointer, so that is where it is working. */
  const activeDisplay = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const activeBounds = () => activeDisplay().bounds;

  const ensureWindow = (): BrowserWindow => {
    if (win && !win.isDestroyed()) {
      const b = activeBounds();
      const c = win.getBounds();
      if (b.x !== c.x || b.y !== c.y || b.width !== c.width || b.height !== c.height) win.setBounds(b);
      return win;
    }
    win = new BrowserWindow({
      ...activeBounds(),
      transparent: true,
      frame: false,
      focusable: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      enableLargerThanScreen: true,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    win.setIgnoreMouseEvents(true);
    if (opts.hideFromCapture !== false) win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`);
    return win;
  };

  const takeOver = (): void => {
    userHasControls = true;
    setTakeover(opts.dataDir, true);
    clearDriving(opts.dataDir); // the last mark is up to 4 s fresh: drop it so the overlay does not come back
    opts.cancelRun();
    hide();
    opts.notify('You have the controls', 'Nimbus stopped driving. Send it a message when you want it to carry on.');
  };

  const registerKey = (): void => {
    if (key && globalShortcut.isRegistered(key)) return;
    key = null;
    for (const k of TAKEOVER_KEYS) {
      try {
        if (globalShortcut.register(k, takeOver)) {
          key = k;
          return;
        }
      } catch {
        /* not a valid accelerator on this OS: try the next */
      }
    }
  };

  const unregisterKey = (): void => {
    if (key && globalShortcut.isRegistered(key)) globalShortcut.unregister(key);
    key = null;
  };

  const hide = (): void => {
    unregisterKey();
    if (win && !win.isDestroyed() && shown) win.hide();
    shown = false;
  };

  const tick = (): void => {
    // While the user has the controls, nothing the bot does can show the overlay or re-arm the key
    const active = readTakeover(opts.dataDir).active;
    if (active && !userHasControls) {
      takeOver(); // they moved the mouse during a glide
      return;
    }
    userHasControls = active;
    const d = active ? null : readDriving(opts.dataDir);
    if (!d) {
      if (shown) hide();
      return;
    }
    registerKey(); // other shortcut changes unregister everything: re-register while driving
    const w = ensureWindow();
    const doing = ACTION_WORDS[d.action] || 'driving';
    const what = `Nimbus is ${doing}${d.app ? ` in ${d.app}` : ''}`;
    const label = key ? opts.formatAccel(key) : '';
    // Sit above the Dock / taskbar: the window covers the whole display, the pill stays inside the work area.
    const disp = activeDisplay();
    const bottom = disp.bounds.y + disp.bounds.height - (disp.workArea.y + disp.workArea.height) + 24;
    const update = () =>
      w.webContents.executeJavaScript(`setInfo(${JSON.stringify(what)}, ${JSON.stringify(label)}, ${bottom})`).catch(() => {});
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', update);
    else update();
    if (!shown) {
      w.showInactive(); // never take focus: the bot's clicks and keys must land in the app underneath
      shown = true;
    }
  };

  const timer = setInterval(tick, POLL_MS);
  return () => {
    clearInterval(timer);
    hide();
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  };
}
