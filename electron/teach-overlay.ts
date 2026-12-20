/**
 * Floating "Nimbus is watching" HUD for Teach a Task:
 *   - Non-focus-stealing, content-protected (excluded from screenshots & keyframes)
 *   - Shows elapsed recording time, captured action count, Pause/Resume & Stop & review buttons
 *   - Registers global Pause and Stop hotkeys ONLY while recording/paused
 */
import { BrowserWindow, globalShortcut, screen } from 'electron';
import type { TeachSessionStatus } from '../shared/teach-types.ts';

const STOP_HOTKEYS = ['CommandOrControl+Alt+S', 'Control+Shift+F9'];
const PAUSE_HOTKEYS = ['CommandOrControl+Alt+P', 'Control+Shift+F8'];
export const TEACH_HUD_TITLE = 'Nimbus Teach HUD';

export interface TeachOverlayOptions {
  preloadPath: string;
  onPauseToggle: () => void;
  onStop: () => void;
  onCancel: () => void;
  formatAccel: (accel: string) => string;
}

const HUD_PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-user-select:none;user-select:none}
body{display:flex;align-items:center;justify-content:center}
.pill{display:inline-flex;align-items:center;gap:8px;padding:7px 10px 7px 12px;border-radius:999px;
background:rgba(24,24,27,.94);color:#fafafa;font-size:12.5px;line-height:18px;white-space:nowrap;
box-shadow:0 10px 30px rgba(0,0,0,.32),0 0 0 1px rgba(255,255,255,.12)}
.dot{width:8px;height:8px;border-radius:50%;background:#ef4444;box-shadow:0 0 0 3px rgba(239,68,68,.28);animation:p 1.2s ease-in-out infinite}
.dot.paused{background:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.25);animation:none}
.title{font-weight:600;max-width:130px;overflow:hidden;text-overflow:ellipsis}
.meta{color:rgba(250,250,250,.72);font-variant-numeric:tabular-nums}
.sep{width:1px;height:14px;background:rgba(255,255,255,.16)}
button{appearance:none;border:0;border-radius:999px;padding:4px 10px;font:600 11.5px/16px inherit;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:opacity .12s,background .12s}
.btn-muted{background:rgba(255,255,255,.12);color:#fafafa}
.btn-muted:hover{background:rgba(255,255,255,.2)}
.btn-stop{background:#ef4444;color:#fff}
.btn-stop:hover{opacity:.92}
.btn-x{padding:4px 7px;background:transparent;color:rgba(250,250,250,.65)}
.btn-x:hover{background:rgba(255,255,255,.12);color:#fff}
kbd{font:600 10px/1 inherit;padding:1px 4px;border-radius:4px;background:rgba(0,0,0,.28);color:rgba(255,255,255,.85)}
@keyframes p{50%{opacity:.35}}
</style></head><body>
<div class="pill">
  <span class="dot" id="dot"></span>
  <span class="title" id="label">Teaching</span>
  <span class="meta" id="meta">0:00 · 0 actions</span>
  <span class="sep"></span>
  <button type="button" class="btn-muted" id="pauseBtn"><span id="pauseTxt">Pause</span><kbd id="pauseKey"></kbd></button>
  <button type="button" class="btn-stop" id="stopBtn"><span>Stop</span><kbd id="stopKey"></kbd></button>
  <button type="button" class="btn-x" id="cancelBtn" title="Cancel recording">✕</button>
</div>
<script>
const fmt = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
document.getElementById('pauseBtn').addEventListener('click', () => window.nimbusBridge?.teachPauseToggle?.());
document.getElementById('stopBtn').addEventListener('click', () => window.nimbusBridge?.teachStop?.({ fromHud: true }));
document.getElementById('cancelBtn').addEventListener('click', () => window.nimbusBridge?.teachCancel?.());
window.setTeachHud = (st) => {
  const paused = st.state === 'paused';
  const dot = document.getElementById('dot');
  dot.className = paused ? 'dot paused' : 'dot';
  document.getElementById('label').textContent = paused ? 'Paused' : (st.title || 'Teaching');
  document.getElementById('meta').textContent = fmt(st.elapsedMs) + ' · ' + (st.eventCount || 0) + ' step' + ((st.eventCount || 0) === 1 ? '' : 's');
  document.getElementById('pauseTxt').textContent = paused ? 'Resume' : 'Pause';
  document.getElementById('pauseKey').textContent = st.pauseHotkey || '';
  document.getElementById('stopKey').textContent = st.stopHotkey || '';
};
</script>
</body></html>`;

export interface TeachOverlayController {
  update: (status: TeachSessionStatus) => void;
  reregisterHotkeys: () => void;
  destroy: () => void;
  getHotkeys: () => { stopHotkey: string; pauseHotkey: string };
}

export function createTeachOverlay(opts: TeachOverlayOptions): TeachOverlayController {
  let win: BrowserWindow | null = null;
  let shown = false;
  let stopKey: string | null = null;
  let pauseKey: string | null = null;
  let lastStatus: TeachSessionStatus | null = null;
  let tickTimer: NodeJS.Timeout | null = null;
  let activeStartedMs = 0;

  const targetBounds = () => {
    const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = 500;
    const height = 58;
    const x = Math.round(disp.workArea.x + (disp.workArea.width - width) / 2);
    const y = Math.round(disp.workArea.y + 12);
    return { x, y, width, height };
  };

  const ensureWindow = (): BrowserWindow => {
    const b = targetBounds();
    if (win && !win.isDestroyed()) {
      win.setBounds(b);
      return win;
    }
    win = new BrowserWindow({
      ...b,
      title: TEACH_HUD_TITLE,
      transparent: true,
      frame: false,
      focusable: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: opts.preloadPath,
        sandbox: true,
        contextIsolation: true,
      },
    });
    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'floating', 2);
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HUD_PAGE)}`);
    return win;
  };

  const registerHotkeys = (): void => {
    if (!stopKey) {
      for (const k of STOP_HOTKEYS) {
        try {
          if (globalShortcut.register(k, opts.onStop)) {
            stopKey = k;
            break;
          }
        } catch {
          /* try next candidate */
        }
      }
    }
    if (!pauseKey) {
      for (const k of PAUSE_HOTKEYS) {
        try {
          if (globalShortcut.register(k, opts.onPauseToggle)) {
            pauseKey = k;
            break;
          }
        } catch {
          /* try next candidate */
        }
      }
    }
  };

  const unregisterHotkeys = (): void => {
    if (stopKey && globalShortcut.isRegistered(stopKey)) globalShortcut.unregister(stopKey);
    if (pauseKey && globalShortcut.isRegistered(pauseKey)) globalShortcut.unregister(pauseKey);
    stopKey = null;
    pauseKey = null;
  };

  const pushToWindow = (st: TeachSessionStatus): void => {
    if (!win || win.isDestroyed()) return;
    const payload = {
      ...st,
      stopHotkey: stopKey ? opts.formatAccel(stopKey) : st.stopHotkey,
      pauseHotkey: pauseKey ? opts.formatAccel(pauseKey) : st.pauseHotkey,
    };
    const js = `window.setTeachHud && window.setTeachHud(${JSON.stringify(payload)})`;
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => { void win?.webContents.executeJavaScript(js).catch(() => {}); });
    else void win.webContents.executeJavaScript(js).catch(() => {});
  };

  const hide = (): void => {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    unregisterHotkeys();
    if (win && !win.isDestroyed() && shown) win.hide();
    shown = false;
  };

  const update = (status: TeachSessionStatus): void => {
    lastStatus = status;
    const active = status.state === 'recording' || status.state === 'paused';
    if (!active) {
      hide();
      return;
    }
    registerHotkeys();
    const w = ensureWindow();
    activeStartedMs = Date.now() - (status.elapsedMs || 0);
    pushToWindow(status);
    if (!shown) {
      w.showInactive();
      shown = true;
    }
    if (!tickTimer) {
      tickTimer = setInterval(() => {
        if (!lastStatus || lastStatus.state !== 'recording') return;
        pushToWindow({ ...lastStatus, elapsedMs: Math.max(0, Date.now() - activeStartedMs) });
      }, 1000);
    }
  };

  const reregisterHotkeys = (): void => {
    if (lastStatus && (lastStatus.state === 'recording' || lastStatus.state === 'paused')) {
      stopKey = null;
      pauseKey = null;
      registerHotkeys();
      pushToWindow(lastStatus);
    }
  };

  const destroy = (): void => {
    hide();
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  };

  const getHotkeys = () => ({
    stopHotkey: opts.formatAccel(stopKey || STOP_HOTKEYS[0]),
    pauseHotkey: opts.formatAccel(pauseKey || PAUSE_HOTKEYS[0]),
  });

  return { update, reregisterHotkeys, destroy, getHotkeys };
}
