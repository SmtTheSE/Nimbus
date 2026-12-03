/**
 * "Nimbus is driving": while the bot clicks, types or moves windows, a click-through frame around
 * the screen says so, and a take-over key stops it. The OS tool server leaves a driving mark on
 * every control action (mcp-server/computer-use.mjs); this watches that mark.
 *
 * The take-over key is registered only while the bot is driving, so it never steals a shortcut
 * from other apps the rest of the time. Pressing it sets the take-over flag (every later control
 * action is refused) and cancels the running turn. The flag clears when the user next messages
 * the bot.
 */
import { BrowserWindow, globalShortcut, screen } from 'electron';
import { readDriving, setTakeover } from '../mcp-server/computer-use.mjs';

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
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.frame{position:fixed;inset:0;border:3px solid rgba(66,133,244,.85);border-radius:10px;box-shadow:inset 0 0 28px rgba(66,133,244,.35)}
.pill{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:center;padding:7px 14px;border-radius:999px;
background:rgba(20,20,22,.88);color:#fff;font-size:13px;box-shadow:0 6px 24px rgba(0,0,0,.25);white-space:nowrap}
.dot{width:8px;height:8px;border-radius:50%;background:#4285f4;animation:p 1.2s ease-in-out infinite}
kbd{font:inherit;font-weight:600;background:rgba(255,255,255,.16);padding:1px 6px;border-radius:5px}
@keyframes p{50%{opacity:.35}}
</style></head><body><div class="frame"></div><div class="pill"><span class="dot"></span><span id="what">Nimbus is driving</span>
<span>&middot; Press <kbd id="key"></kbd> to take over</span></div>
<script>window.setInfo=(what,key)=>{document.getElementById('what').textContent=what;document.getElementById('key').textContent=key;}</script>
</body></html>`;

const ACTION_WORDS: Record<string, string> = {
  click: 'clicking',
  double_click: 'clicking',
  right_click: 'clicking',
  drag: 'dragging',
  scroll: 'scrolling',
  move: 'moving the pointer',
  ui_type: 'typing',
  window_manage: 'arranging windows',
};

export function startDrivingOverlay(opts: DrivingOverlayOptions): () => void {
  let win: BrowserWindow | null = null;
  let key: string | null = null;
  let shown = false;

  const ensureWindow = (): BrowserWindow => {
    if (win && !win.isDestroyed()) return win;
    const { bounds } = screen.getPrimaryDisplay();
    win = new BrowserWindow({
      ...bounds,
      transparent: true,
      frame: false,
      focusable: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`);
    return win;
  };

  const takeOver = (): void => {
    setTakeover(opts.dataDir, true);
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
    const d = readDriving(opts.dataDir);
    if (!d) {
      if (shown) hide();
      return;
    }
    registerKey(); // other shortcut changes unregister everything: re-register while driving
    const w = ensureWindow();
    const doing = ACTION_WORDS[d.action] || 'driving';
    const what = `Nimbus is ${doing}${d.app ? ` in ${d.app}` : ''}`;
    const label = key ? opts.formatAccel(key) : 'the Nimbus menu';
    const update = () => w.webContents.executeJavaScript(`setInfo(${JSON.stringify(what)}, ${JSON.stringify(label)})`).catch(() => {});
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
