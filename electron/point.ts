/**
 * Point and ask on screen: one see-through window per display that follows the pointer with a highlight and
 * a label, takes one click or one box, and brings back a picture of it. Rules are in shared/point.ts,
 * reading what is under the pointer in backend/point-probe.ts.
 */
import { app, BrowserWindow, desktopCapturer, globalShortcut, screen, type Display } from 'electron';
import { createPointProbe } from '../backend/point-probe.ts';
import type { DesktopContext } from '../shared/desktop-context.ts';
import { cropFor, isDrag, pointAction, pointContext, pointPage, showsPassword, targetAt, windowAt, type PointTarget, type Rect, type ScreenThing, type ScreenWindow } from '../shared/point.ts';

export type Pointed = { ok: true; png: Buffer; name: string; context: DesktopContext | null; window: ScreenWindow | null } | { ok: false; cancelled?: true; error?: string };

/** Nothing picked for this long: the screen is given back. */
const GIVE_UP_MS = 90_000;
const MAX_SIDE = 2400;
const win = process.platform === 'win32';
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function overlay(d: Display, page: string): BrowserWindow {
  const w = new BrowserWindow({
    ...d.bounds,
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    transparent: true, frame: false, focusable: false, acceptFirstMouse: true, resizable: false, movable: false, skipTaskbar: true,
    hasShadow: false, show: false, alwaysOnTop: true, enableLargerThanScreen: true,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
  return w;
}

let running = false;
export const isPointing = (): boolean => running;

/** Shows the pointer and waits for one pick. `hide` puts Nimbus's own windows out of the way and returns how to bring them back. */
export async function pointAtScreen({ accent, hide }: { accent: string; hide: () => () => void }): Promise<Pointed> {
  if (running) return { ok: false, cancelled: true };
  const probe = createPointProbe();
  if (!probe) return { ok: false, error: 'Pointing works on macOS and Windows.' };
  running = true;
  const back = hide();
  const displays = screen.getAllDisplays();
  const layers = displays.map((d) => ({ d, w: overlay(d, pointPage(accent)) }));
  const icons = new Map<number, string>();
  let windows: ScreenWindow[] = [];
  let timer: NodeJS.Timeout | undefined;
  let escape = false;

  // Windows reports physical pixels; everything here is in screen points
  const points = (r: Rect): Rect => (win ? screen.screenToDipRect(null, { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }) : r);
  const readWindows = async (): Promise<void> => {
    const now = await probe.windows();
    if (now.length) windows = now.map((w) => ({ ...w, rect: points(w.rect) }));
  };
  const look = async (x: number, y: number): Promise<PointTarget | null> => {
    const w = windowAt(windows, x, y, [process.pid]);
    if (!w) return null;
    const p = win ? screen.dipToScreenPoint({ x, y }) : { x, y };
    const things: ScreenThing[] = (await probe.at(w, p.x, p.y)).map((t) => ({ ...t, rect: points(t.rect) }));
    return targetAt(w, things, x, y);
  };
  const iconOf = (pid: number): string => {
    const known = icons.get(pid);
    if (known !== undefined) return known;
    icons.set(pid, '');
    void probe.appPath(pid).then((p) => (p ? app.getFileIcon(p, { size: 'normal' }) : null)).then((i) => { if (i && !i.isEmpty()) icons.set(pid, i.toDataURL()); }).catch(() => {});
    return '';
  };
  const show = (w: BrowserWindow, t: unknown): void => {
    if (!w.isDestroyed()) void w.webContents.executeJavaScript(`window.point&&window.point(${JSON.stringify(t)})`, true).catch(() => {});
  };

  try {
    type Pick = { rect: Rect; window: ScreenWindow | null; text?: string; d: Display };
    const pick = await new Promise<Pick | null>((resolve) => {
      const giveUp = setTimeout(() => resolve(null), GIVE_UP_MS);
      giveUp.unref?.();
      escape = globalShortcut.register('Escape', () => resolve(null));
      for (const { d, w } of layers) {
        w.on('closed', () => resolve(null));
        w.webContents.on('will-navigate', (e, url) => {
          e.preventDefault();
          const a = pointAction(url);
          if (!a) return;
          if (a.kind === 'cancel') return resolve(null);
          if (a.kind === 'box') {
            const rect = { ...a.rect, x: a.rect.x + d.bounds.x, y: a.rect.y + d.bounds.y };
            if (!isDrag(rect) || showsPassword(windows, rect)) return;
            return resolve({ rect, d, window: windowAt(windows, rect.x + rect.width / 2, rect.y + rect.height / 2, [process.pid]) });
          }
          const at = { x: a.x + d.bounds.x, y: a.y + d.bounds.y };
          void readWindows().then(() => look(at.x, at.y)).then((t) => {
            // The bare desktop: the whole display
            if (!t) return showsPassword(windows, d.bounds) ? undefined : resolve({ rect: d.bounds, window: null, d });
            if (!t.blocked && !showsPassword(windows, t.rect)) resolve({ rect: t.rect, window: t.window, text: t.text, d });
          });
        });
        const ready = (): void => { if (!w.isDestroyed()) w.showInactive(); };
        if (w.webContents.isLoading()) w.webContents.once('did-finish-load', ready);
        else ready();
      }
      let busy = false;
      let read = 0;
      let last = '';
      timer = setInterval(() => {
        if (busy) return;
        const c = screen.getCursorScreenPoint();
        const now = Date.now();
        const stale = now - read > 900;
        if (!stale && last === `${c.x},${c.y}`) return;
        last = `${c.x},${c.y}`;
        busy = true;
        void (async () => {
          if (stale) { await readWindows(); read = Date.now(); }
          const t = await look(c.x, c.y);
          const layer = layers.find((l) => l.d.id === screen.getDisplayNearestPoint(c).id);
          if (!layer) return;
          const b = layer.d.bounds;
          show(layer.w, t ? { rect: { ...t.rect, x: t.rect.x - b.x, y: t.rect.y - b.y }, app: t.window.app, title: t.window.title ?? '', icon: iconOf(t.window.pid), blocked: t.blocked } : { app: 'Desktop' });
        })().catch(() => {}).finally(() => { busy = false; });
      }, 40);
    });
    if (timer) clearInterval(timer);
    for (const { w } of layers) if (!w.isDestroyed()) w.destroy();
    if (!pick) return { ok: false, cancelled: true };
    await wait(120); // the highlight has to be off the screen before the picture is taken
    const crop = cropFor(pick.rect, pick.d.bounds, 0);
    const scale = pick.d.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(pick.d.size.width * scale), height: Math.round(pick.d.size.height * scale) } });
    const shot = (sources.find((s) => s.display_id === String(pick.d.id)) ?? (sources.length === 1 ? sources[0] : undefined))?.thumbnail;
    if (!crop || !shot || shot.isEmpty()) return { ok: false, error: 'Nimbus could not take a picture of that. Check Screen Recording in System Settings, then try again.' };
    const k = shot.getSize().width / pick.d.bounds.width;
    let image = shot.crop({ x: Math.round(crop.x * k), y: Math.round(crop.y * k), width: Math.max(1, Math.round(crop.width * k)), height: Math.max(1, Math.round(crop.height * k)) });
    const size = image.getSize();
    const longest = Math.max(size.width, size.height);
    if (longest > MAX_SIDE) image = image.resize({ width: Math.round((size.width * MAX_SIDE) / longest), quality: 'best' });
    return { ok: true, png: image.toPNG(), name: pick.window?.app || 'Screen', context: pointContext(pick.window, pick.text), window: pick.window };
  } catch (err) {
    return { ok: false, error: `Pointing stopped: ${(err as Error).message}` };
  } finally {
    if (timer) clearInterval(timer);
    if (escape) globalShortcut.unregister('Escape');
    for (const { w } of layers) if (!w.isDestroyed()) w.destroy();
    probe.stop();
    running = false;
    back();
  }
}
