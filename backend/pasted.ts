import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { KEEP_PASTED, MAX_PREVIEW_BYTES, looksLikeImage, pastedName, previewTypeOf, whyNotPasteable } from '../shared/paste.ts';

/**
 * Saves an image pasted into the chat in `dir` (Nimbus data, "pasted"), never over another file,
 * and keeps only the newest KEEP_PASTED there. Bytes must really be the image type claimed.
 */
export function savePastedImage(dir: string, type: unknown, raw: unknown, now = new Date()): { path: string; name: string; size: number } {
  const bytes = raw instanceof Uint8Array ? raw : null;
  const why = whyNotPasteable(type, bytes?.length ?? 0);
  if (why) throw new Error(why);
  if (!looksLikeImage(bytes!, type as string)) throw new Error('That does not look like an image.');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = pastedName(type as string, now);
  const ext = path.extname(name);
  const stem = name.slice(0, -ext.length);
  for (let n = 1; n < 100; n++) {
    const file = path.join(dir, n === 1 ? name : `${stem} (${n})${ext}`);
    try {
      fs.writeFileSync(file, bytes!, { flag: 'wx', mode: 0o600 });
      prune(dir);
      return { path: file, name: path.basename(file), size: bytes!.length };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Too many pasted images at once.');
}

function prune(dir: string) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('Pasted image '))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(KEEP_PASTED)) fs.rmSync(path.join(dir, f), { force: true });
}

/**
 * A local image for the chat to show inline, as a data URL: only real image files (checked by their
 * first bytes) up to 15 MB, under your home folder or the temp folder, after following links.
 * Null for anything else, and the chat shows a plain file card instead. Nothing leaves this computer.
 */
export function imagePreview(file: unknown, roots: string[] = [os.homedir(), os.tmpdir()]): string | null {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
  const type = previewTypeOf(file);
  if (!type) return null;
  try {
    const real = fs.realpathSync(file);
    const inside = roots.some((r) => {
      const root = fs.realpathSync(r);
      const rel = path.relative(root, real);
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    if (!inside) return null;
    const st = fs.statSync(real);
    if (!st.isFile() || st.size === 0 || st.size > MAX_PREVIEW_BYTES) return null;
    const bytes = fs.readFileSync(real);
    if (!looksLikeImage(bytes, type)) return null;
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}
