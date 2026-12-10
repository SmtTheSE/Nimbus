/** Reading parts of a file for its preview in the chat. No Electron here, so it is tested directly. */
import fs from 'node:fs/promises';
import { extOf } from '../shared/output-files.ts';

const TEXT_BYTES = 64 * 1024;
/** A PDF bigger than this opens in its own app. */
export const MAX_PDF_BYTES = 60 * 1024 * 1024;

const MEDIA: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aiff: 'audio/aiff',
};
export const mediaTypeOf = (file: string): string => MEDIA[extOf(file)] || 'application/octet-stream';

/** The part of a file a `Range` header asks for: null for all of it. Players need this to seek. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | null | 'invalid' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return size ? null : 'invalid';
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? 'invalid' : { start, end };
}

/** The start of a text file; nothing when it turns out not to be text. */
export async function readTextStart(file: string, limit = TEXT_BYTES): Promise<{ text?: string; truncated?: boolean }> {
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(limit), 0, limit, 0);
    const { size } = await handle.stat();
    const bytes = buffer.subarray(0, bytesRead);
    // Windows programs often save text as UTF-16, which is full of zeros
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
    if (!wide && bytes.includes(0)) return {};
    const text = new TextDecoder(wide ?? 'utf-8').decode(bytes, { stream: size > bytesRead });
    // Not really text: mostly characters that could not be read
    if ((text.match(/\uFFFD/g)?.length ?? 0) > 8 + text.length / 10) return {};
    return { text, truncated: size > bytesRead };
  } finally {
    await handle.close();
  }
}
