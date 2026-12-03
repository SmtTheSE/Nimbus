/**
 * Verified writes: after a write, check in code that the thing really exists and matches,
 * and report a mismatch instead of success.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Reads `filePath` back and compares it with `content` (utf8). Returns { ok, reason?, bytes? }. */
export function verifyFileContent(filePath, content) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return { ok: false, reason: `${filePath} exists but is not a file` };
    const want = Buffer.from(content, 'utf8');
    const got = fs.readFileSync(filePath);
    if (got.length !== want.length) return { ok: false, reason: `${filePath} has ${got.length} bytes, expected ${want.length}` };
    if (sha(got) !== sha(want)) return { ok: false, reason: `${filePath} was written but its content differs from what was requested` };
    return { ok: true, bytes: got.length };
  } catch (e) {
    return { ok: false, reason: e.code === 'ENOENT' ? `${filePath} does not exist after the write` : `could not check ${filePath}: ${e.message}` };
  }
}

/** Clipboard check: `read` returns the current clipboard text. */
export async function verifyClipboard(text, read) {
  try {
    const got = await read();
    // Windows clipboards add a trailing newline; macOS pbpaste does not
    return got.replace(/\r?\n$/, '') === text.replace(/\r?\n$/, '')
      ? { ok: true }
      : { ok: false, reason: 'the clipboard does not hold the requested text' };
  } catch (e) {
    return { ok: false, reason: `could not read the clipboard back: ${e.message}` };
  }
}
