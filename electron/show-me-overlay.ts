/**
 * "Show me" on screen (rules in shared/show-me.ts): a click-through guide over the main display where
 * the bot's cloud glides to each spot with a caption, plus a step card (Back / Next / Do it for me /
 * Stop) in a screen corner. It never clicks or types: you do, and the guide follows the pointer to
 * the next step. Both windows show over full-screen apps and are kept out of screenshots, so the bot
 * never sees its own pointer.
 *
 * On macOS the windows live in a small Dock-less helper process (show-me-helper.ts): clicking a
 * window of the main app would make macOS switch to the Space of Nimbus's other windows, out of the
 * full-screen app. Elsewhere, or if the helper can't start, they live in this process.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { app, screen } from 'electron';
import { GuideProgress, doItPrompt, parseShowMe, toPoints, ShowMeError, type CardAction, type ShowMeRequest, type ShowMeState } from '../shared/show-me.ts';
import { createGuideWindows, type GuideWindows, type GuideWindowsOptions } from './show-me-windows.ts';

const POLL_MS = 60;
const MAX_SESSION_MS = 10 * 60_000;
/** The helper stays warm this long after a guide ends, so the next one starts at once. */
const HELPER_IDLE_MS = 5 * 60_000;
const HELPER_START_MS = 6000;

export interface ShowMeOptions {
  /** The bot's own cloud as a static, checked-safe SVG (or a plain one). */
  faceFor: (projectId?: string) => string;
  /** "Do it for me": a normal turn in the chat the guide came from. */
  doIt: (prompt: string, projectId?: string, threadId?: string) => void;
}

export interface ShowMeController {
  start(raw: unknown, ctx: { projectId?: string; threadId?: string }): { ok: boolean; text: string };
  control(action: unknown): boolean;
  stop(): void;
}

type OpenWindows = (opts: GuideWindowsOptions) => GuideWindows;

/** The macOS helper process, started on the first guide; falls back to in-process windows. */
function createHelperHost(): { open: OpenWindows; stop: () => void } {
  let child: ChildProcess | null = null;
  let alive = false;
  let failed = false;
  let idle: NodeJS.Timeout | null = null;
  const handlers = new Map<string, Pick<GuideWindowsOptions, 'onAction' | 'onReady'>>();

  const kill = () => {
    if (idle) clearTimeout(idle);
    idle = null;
    child?.stdin?.end();
    child?.kill();
    child = null;
    alive = false;
  };

  const ensure = (): ChildProcess | null => {
    if (failed) return null;
    if (child) return child; // running, or still starting: lines queue in the pipe
    const args = app.isPackaged ? ['--nimbus-showme-helper'] : [app.getAppPath(), '--nimbus-showme-helper'];
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    try {
      child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'ignore'], env });
    } catch {
      failed = true;
      return null;
    }
    const c = child;
    const startTimer = setTimeout(() => {
      if (!alive) {
        failed = true; // never said hello: use in-process windows from now on
        kill();
      }
    }, HELPER_START_MS);
    readline.createInterface({ input: c.stdout! }).on('line', (line) => {
      let m: Record<string, any>;
      try {
        m = JSON.parse(line);
      } catch {
        return; // Electron's own log lines
      }
      if (m.t === 'hello') {
        alive = true;
        clearTimeout(startTimer);
      } else if (m.t === 'ready') handlers.get(m.id)?.onReady();
      else if (m.t === 'action') handlers.get(m.id)?.onAction(m.action);
    });
    c.on('error', () => {
      failed = true;
    });
    c.on('exit', () => {
      if (child === c) {
        child = null;
        alive = false;
      }
    });
    return c;
  };

  const send = (c: ChildProcess, m: Record<string, unknown>) => {
    try {
      c.stdin?.write(`${JSON.stringify(m)}\n`);
    } catch {
      /* it exited; the next guide starts a new one */
    }
  };

  return {
    open(opts) {
      const c = ensure();
      if (!c) return createGuideWindows(opts);
      if (idle) clearTimeout(idle);
      idle = null;
      const id = crypto.randomUUID();
      handlers.set(id, { onAction: opts.onAction, onReady: opts.onReady });
      send(c, { t: 'open', id, face: opts.face, bounds: opts.bounds, area: opts.area });
      return {
        guide: (step) => send(c, { t: 'guide', step }),
        hideGuide: () => send(c, { t: 'hideGuide' }),
        card: (state, target) => send(c, { t: 'card', state, target }),
        close: () => {
          handlers.delete(id);
          send(c, { t: 'close' });
          if (idle) clearTimeout(idle);
          idle = setTimeout(kill, HELPER_IDLE_MS);
          idle.unref?.();
        },
      };
    },
    stop: kill,
  };
}

export function createShowMe(opts: ShowMeOptions): ShowMeController {
  const helper = process.platform === 'darwin' ? createHelperHost() : null;
  const open: OpenWindows = helper ? helper.open : createGuideWindows;
  let windows: GuideWindows | null = null;
  let session: {
    id: string;
    req: ShowMeRequest;
    targets: { x: number; y: number }[];
    progress: GuideProgress;
    projectId?: string;
    threadId?: string;
    timer: NodeJS.Timeout;
    doneTimer?: NodeJS.Timeout;
  } | null = null;

  const state = (): ShowMeState | null => {
    if (!session) return null;
    const { req, progress } = session;
    const step = req.steps[Math.min(progress.index, req.steps.length - 1)];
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
    if (!session || !windows) return;
    const s = state()!;
    if (s.done) {
      windows.hideGuide();
      windows.card(s, null);
      clearTimeout(session.doneTimer);
      session.doneTimer = setTimeout(() => stop(), 2500);
      return;
    }
    const t = session.targets[session.progress.index];
    windows.guide({ x: t.x, y: t.y, index: s.index, count: s.count, label: s.label, hint: s.hint || '' });
    windows.card(s, t);
  };

  const stop = () => {
    if (!session) return;
    clearInterval(session.timer);
    clearTimeout(session.doneTimer);
    session = null;
    // Close this guide's own windows: a new guide may already have made the next ones
    const w = windows;
    windows = null;
    w?.close();
  };

  const controller: ShowMeController = {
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
      session = { id, req, targets, progress, projectId: ctx.projectId, threadId: ctx.threadId, timer };
      windows = open({
        face: opts.faceFor(ctx.projectId),
        bounds: b,
        area: display.workArea,
        onAction: (action: CardAction) => {
          if (session?.id === id) controller.control(action);
        },
        onReady: () => {
          if (session?.id === id) show();
        },
      });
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

    stop() {
      stop();
      helper?.stop();
    },
  };
  return controller;
}
