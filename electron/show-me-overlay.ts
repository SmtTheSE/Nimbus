/**
 * "Show me" on screen (rules in shared/show-me.ts): a click-through window over the main display
 * where the bot's cloud glides to each spot with a caption. It never clicks or types: you do, and
 * the guide follows the pointer to the next step. The floating mascot shows the step card with
 * Back / Next / Do it for me / Stop. Kept out of screenshots, so the bot never sees its own pointer.
 */
import crypto from 'node:crypto';
import { BrowserWindow, screen } from 'electron';
import { GuideProgress, doItPrompt, overlayPage, parseShowMe, toPoints, ShowMeError, type ShowMeRequest, type ShowMeState } from '../shared/show-me.ts';

const POLL_MS = 60;
const MAX_SESSION_MS = 10 * 60_000;

export interface ShowMeOptions {
  /** The bot's own cloud as a static, checked-safe SVG (or a plain one). */
  faceFor: (projectId?: string) => string;
  /** Sends the step card to the floating mascot (null: no guide). */
  onState: (state: ShowMeState | null) => void;
  /** "Do it for me": a normal turn in the chat the guide came from. */
  doIt: (prompt: string, projectId?: string, threadId?: string) => void;
}

export interface ShowMeController {
  start(raw: unknown, ctx: { projectId?: string; threadId?: string }): { ok: boolean; text: string };
  control(action: unknown): boolean;
  stop(): void;
}

export function createShowMe(opts: ShowMeOptions): ShowMeController {
  let win: BrowserWindow | null = null;
  let session: {
    id: string;
    req: ShowMeRequest;
    targets: { x: number; y: number }[];
    progress: GuideProgress;
    projectId?: string;
    threadId?: string;
    started: number;
    timer: NodeJS.Timeout;
    doneTimer?: NodeJS.Timeout;
  } | null = null;

  const closeWindow = () => {
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  };

  const run = (js: string) => {
    if (win && !win.isDestroyed()) void win.webContents.executeJavaScript(js, true).catch(() => {});
  };

  const state = (): ShowMeState | null => {
    if (!session) return null;
    const { req, progress } = session;
    const i = Math.min(progress.index, req.steps.length - 1);
    const step = req.steps[i];
    return {
      id: session.id,
      title: req.title,
      index: progress.index,
      count: req.steps.length,
      label: step.label,
      ...(step.hint ? { hint: step.hint } : {}),
      done: progress.finished,
      ...(session.projectId ? { projectId: session.projectId } : {}),
    };
  };

  const show = () => {
    if (!session) return;
    const s = state()!;
    if (s.done) {
      run('window.guideHide()');
      opts.onState(s);
      clearTimeout(session.doneTimer);
      session.doneTimer = setTimeout(() => stop(), 2500);
      return;
    }
    const t = session.targets[session.progress.index];
    run(`window.guide(${JSON.stringify({ x: t.x, y: t.y, index: s.index, count: s.count, label: s.label, hint: s.hint || '' })})`);
    opts.onState(s);
  };

  const stop = () => {
    if (!session) return;
    clearInterval(session.timer);
    clearTimeout(session.doneTimer);
    session = null;
    // Close this guide's own window: a new guide may already have made the next one
    const w = win;
    win = null;
    if (w && !w.isDestroyed()) {
      void w.webContents.executeJavaScript('window.guideHide()', true).catch(() => {});
      setTimeout(() => {
        if (!w.isDestroyed()) w.destroy();
      }, 200);
    }
    opts.onState(null);
  };

  return {
    start(raw, ctx) {
      let req: ShowMeRequest;
      try {
        req = parseShowMe(raw);
      } catch (err) {
        return { ok: false, text: err instanceof ShowMeError ? err.message : 'That guide could not be shown.' };
      }
      stop();
      const display = screen.getPrimaryDisplay();
      const b = display.bounds;
      const targets = req.steps.map((s) => {
        const p = toPoints(s, req.space, display.scaleFactor);
        return { x: Math.min(Math.max(p.x, 0), b.width), y: Math.min(Math.max(p.y, 0), b.height) };
      });
      closeWindow();
      win = new BrowserWindow({
        ...b,
        // A macOS panel floats over full-screen apps too; a normal window stays on the desktop Space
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
      win.setIgnoreMouseEvents(true);
      // NIMBUS_CAPTURE_OVERLAYS=1 lets screenshots see it (testing and demo recordings); the bot never should
      if (process.env.NIMBUS_CAPTURE_OVERLAYS !== '1') win.setContentProtection(true);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      const id = crypto.randomUUID();
      const progress = new GuideProgress(req.steps.length);
      const started = Date.now();
      const timer = setInterval(() => {
        if (!session || session.id !== id) return;
        if (Date.now() - started > MAX_SESSION_MS) return stop();
        if (progress.finished) return;
        const c = screen.getCursorScreenPoint();
        if (progress.pointer({ x: c.x - b.x, y: c.y - b.y }, targets[progress.index], Date.now())) show();
      }, POLL_MS);
      timer.unref?.();
      session = { id, req, targets, progress, projectId: ctx.projectId, threadId: ctx.threadId, started, timer };
      const w = win;
      w.webContents.once('did-finish-load', () => {
        if (!session || session.id !== id || w.isDestroyed()) return;
        w.showInactive();
        show();
      });
      void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(overlayPage(opts.faceFor(ctx.projectId)))}`);
      const n = req.steps.length;
      return {
        ok: true,
        text: `Showing it on screen now: ${n === 1 ? 'one spot' : `${n} steps`}. The user does the clicking; the guide follows them. Reply in one short line (no step list), e.g. "Follow the cloud." Do not click for them unless they press "Do it for me".`,
      };
    },

    control(action) {
      if (!session) return false;
      if (action === 'next') session.progress.next();
      else if (action === 'back') session.progress.back();
      else if (action === 'stop') {
        stop();
        return true;
      } else if (action === 'do') {
        const { req, progress, projectId, threadId } = session;
        const prompt = doItPrompt(req, Math.min(progress.index, req.steps.length - 1));
        stop();
        opts.doIt(prompt, projectId, threadId);
        return true;
      } else return false;
      show();
      return true;
    },

    stop,
  };
}
