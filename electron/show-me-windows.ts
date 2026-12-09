/**
 * The two Show me windows: the click-through guide over the whole display and the step card in a
 * corner. Used in the main process (Windows, Linux, and as a fallback) and in the macOS helper process
 * (electron/show-me-helper.ts), where clicking the card can't pull you out of a full-screen app.
 */
import { BrowserWindow } from 'electron';
import { CARD_WIDTH, cardAction, cardPage, cardPosition, overlayPage, type CardAction, type ShowMeState } from '../shared/show-me.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GuideStep {
  x: number;
  y: number;
  index: number;
  count: number;
  label: string;
  hint: string;
}

export interface GuideWindowsOptions {
  face: string;
  /** The display the guide covers, and its work area (for the card), in screen points. */
  bounds: Rect;
  area: Rect;
  onAction: (action: CardAction) => void;
  /** Both windows have loaded. */
  onReady: () => void;
}

export interface GuideWindows {
  guide(step: GuideStep): void;
  hideGuide(): void;
  /** Fills the card; `target` is the spot (relative to the display) it should not cover. */
  card(state: ShowMeState, target: { x: number; y: number } | null): void;
  close(): void;
}

/** A frameless, never-focused floating window; a macOS panel also shows over full-screen apps. */
function floating(bounds: Rect): BrowserWindow {
  const w = new BrowserWindow({
    ...bounds,
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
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
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true },
  });
  // NIMBUS_CAPTURE_OVERLAYS=1 lets screenshots see it (testing and demo recordings); the bot never should
  if (process.env.NIMBUS_CAPTURE_OVERLAYS !== '1') w.setContentProtection(true);
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  return w;
}

const dataUrl = (html: string) => `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;

export function createGuideWindows(opts: GuideWindowsOptions): GuideWindows {
  const overlay = floating(opts.bounds);
  overlay.setIgnoreMouseEvents(true);
  const card = floating({ ...opts.area, width: CARD_WIDTH, height: 120 });
  // The card's buttons are links, caught here and never loaded
  card.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    const action = cardAction(url);
    if (action) opts.onAction(action);
  });
  card.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  let closed = false;
  let loaded = 0;
  const ready = () => {
    if (++loaded < 2 || closed) return;
    overlay.showInactive();
    opts.onReady();
  };
  overlay.webContents.once('did-finish-load', ready);
  card.webContents.once('did-finish-load', ready);
  void overlay.loadURL(dataUrl(overlayPage(opts.face)));
  void card.loadURL(dataUrl(cardPage()));

  const run = (w: BrowserWindow, js: string) => (w.isDestroyed() ? Promise.resolve(undefined) : w.webContents.executeJavaScript(js, true).catch(() => undefined));

  return {
    guide(step) {
      void run(overlay, `window.guide(${JSON.stringify(step)})`);
    },
    hideGuide() {
      void run(overlay, 'window.guideHide()');
    },
    card(state, target) {
      void run(card, `window.setCard(${JSON.stringify(state)})`).then((h) => {
        if (closed || card.isDestroyed()) return;
        const height = Math.max(60, Math.min(260, Number(h) || 120));
        const p = cardPosition(opts.area, height, target ? { x: target.x + opts.bounds.x, y: target.y + opts.bounds.y } : null);
        card.setBounds({ x: p.x, y: p.y, width: CARD_WIDTH, height });
        if (!card.isVisible()) card.showInactive();
      });
    },
    close() {
      if (closed) return;
      closed = true;
      if (!card.isDestroyed()) card.destroy();
      void run(overlay, 'window.guideHide()');
      setTimeout(() => {
        if (!overlay.isDestroyed()) overlay.destroy();
      }, 200);
    },
  };
}
