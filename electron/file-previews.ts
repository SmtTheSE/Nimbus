/** Showing, opening and saving the files under a reply (see shared/output-files.ts). */
import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell, type IpcMainInvokeEvent } from 'electron';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { canOpen, extOf, fileKindOf, isLocalPath, type FilePreview } from '../shared/output-files.ts';
import { viewFile } from '../backend/file-view.ts';
import { byteRange, mediaTypeOf, readTextStart } from '../backend/file-preview.ts';

const SCHEME = 'nimbus-media';
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif' };
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** Must run before the app is ready. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, stream: true } }]);
}

/** Videos and sounds a page may play: an unguessable address per file, so a page can't ask for any other. */
const media = new Map<string, string>();
const mediaIds = new Map<string, string>();

const pictureTypes = new Map<string, string>();

function mediaUrl(file: string, pictureType?: string): string {
  if (pictureType) pictureTypes.set(file, pictureType);
  let id = mediaIds.get(file);
  if (!id) {
    id = crypto.randomUUID();
    mediaIds.set(file, id);
    media.set(id, file);
  }
  return `${SCHEME}://file/${id}`;
}

function serveMedia(request: Request): Response {
  const file = media.get(new URL(request.url).pathname.slice(1));
  if (!file) return new Response(null, { status: 404 });
  try {
    const size = fs.statSync(file).size;
    const range = byteRange(request.headers.get('range'), size);
    if (range === 'invalid') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const { start, end } = range ?? { start: 0, end: size - 1 };
    const headers: Record<string, string> = { 'Content-Type': pictureTypes.get(file) ?? mediaTypeOf(file), 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    const body = Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream;
    return new Response(body, { status: range ? 206 : 200, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function resolve(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const full = /^~[\\/]/.test(raw) ? path.join(os.homedir(), raw.slice(2)) : raw;
  return isLocalPath(full) && path.isAbsolute(full) ? full : null;
}

/** The first page of a document: Quick Look on macOS (Electron's own stretches it to a square there), the shell's thumbnail on Windows. */
async function thumbnail(file: string): Promise<string | null> {
  if (process.platform !== 'darwin') {
    const thumb = await nativeImage.createThumbnailFromPath(file, { width: 900, height: 900 }).catch(() => null);
    return thumb && !thumb.isEmpty() ? thumb.toDataURL() : null;
  }
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'nimbus-thumb-'));
  try {
    await new Promise<void>((done) => execFile('/usr/bin/qlmanage', ['-t', '-s', '900', '-o', dir, file], { timeout: 10_000 }, () => done()));
    const png = (await fs.promises.readdir(dir)).find((n) => n.endsWith('.png'));
    return png ? `data:image/png;base64,${(await fs.promises.readFile(path.join(dir, png))).toString('base64')}` : null;
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

async function preview(raw: unknown): Promise<FilePreview> {
  const none: FilePreview = { exists: false, size: 0, kind: 'other', canOpen: false };
  const file = resolve(raw);
  if (!file) return none;
  try {
    const st = await fs.promises.stat(file);
    if (st.isDirectory()) return { ...none, exists: true, folder: true, viewable: true };
    if (!st.isFile()) return none;
    const kind = fileKindOf(file);
    const base: FilePreview = { exists: true, size: st.size, kind, canOpen: canOpen(file) };
    const type = IMAGE_TYPES[extOf(file)];
    if (type && st.size > 0 && st.size <= MAX_IMAGE_BYTES) return { ...base, image: `data:${type};base64,${(await fs.promises.readFile(file)).toString('base64')}` };
    if (type && st.size > 0) return { ...base, image: mediaUrl(file, type) };
    if (kind === 'video' || kind === 'audio') return { ...base, url: mediaUrl(file) };
    if (kind === 'text') return { ...base, viewable: true, ...(await readTextStart(file)) };
    const viewable = kind === 'document' || kind === 'archive';
    if (kind !== 'archive') {
      // Anything Quick Look knows (fonts, 3D models, Photoshop files) gets a picture; Windows draws a plain icon for those
      const image = kind === 'other' && process.platform !== 'darwin' ? null : await thumbnail(file);
      if (image) return { ...base, viewable, image };
    }
    if (kind === 'other') {
      // A type nobody listed may still be plain text
      const start = await readTextStart(file);
      if (start.text) return { ...base, viewable: true, ...start };
    }
    return { ...base, viewable };
  } catch {
    return none;
  }
}

/** A free name in a folder: "Report.pdf", then "Report (2).pdf". */
function freeName(dir: string, name: string): string {
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  for (let n = 2, to = path.join(dir, name); ; n++) {
    if (!fs.existsSync(to)) return to;
    to = path.join(dir, `${stem} (${n})${ext}`);
  }
}

export function registerFilePreviews(): void {
  protocol.handle(SCHEME, serveMedia);

  ipcMain.handle('nimbus:files:preview', (_e: IpcMainInvokeEvent, file: unknown) => preview(file));

  ipcMain.handle('nimbus:files:view', async (_e: IpcMainInvokeEvent, raw: unknown) => {
    const file = resolve(raw);
    return file ? viewFile(file) : { type: 'none', why: 'This file was moved or deleted.' };
  });

  ipcMain.handle('nimbus:files:open', async (_e: IpcMainInvokeEvent, raw: unknown) => {
    const file = resolve(raw);
    if (!file || !fs.existsSync(file)) return { ok: false, error: 'This file was moved or deleted.' };
    // Only what can't run is opened; an app or script is shown in its folder, for the user to decide.
    // The type is read from where a link really points.
    if (!canOpen(fs.realpathSync(file))) {
      shell.showItemInFolder(file);
      return { ok: true };
    }
    const error = await shell.openPath(file);
    return error ? { ok: false, error } : { ok: true };
  });

  ipcMain.handle('nimbus:files:reveal', (_e: IpcMainInvokeEvent, raw: unknown) => {
    const file = resolve(raw);
    if (!file || !fs.existsSync(file)) return { ok: false, error: 'This file was moved or deleted.' };
    shell.showItemInFolder(file);
    return { ok: true };
  });

  ipcMain.handle('nimbus:files:save', async (e: IpcMainInvokeEvent, raw: unknown) => {
    const file = resolve(raw);
    if (!file || !fs.existsSync(file)) return { ok: false, error: 'This file was moved or deleted.' };
    const owner = BrowserWindow.fromWebContents(e.sender);
    const options = { title: 'Save file', defaultPath: freeName(app.getPath('downloads'), path.basename(file)) };
    const choice = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
    if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
    try {
      if (path.resolve(choice.filePath) !== path.resolve(file)) await fs.promises.copyFile(file, choice.filePath);
      return { ok: true, path: choice.filePath };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
}
