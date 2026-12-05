/**
 * Pasting an image into the chat (a screenshot, a picture copied from a page): the image has no
 * file on disk, so Nimbus saves it in its data folder and attaches it like a dropped file. These
 * are the rules for what may be saved. Pure and deterministic: see tests/paste.test.ts.
 */

/** Image types a paste may carry, and the file extension each is saved with. */
export const PASTE_IMAGE_TYPES: Readonly<Record<string, string>> = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
});

/** The largest image a paste may save. */
export const MAX_PASTE_BYTES = 20 * 1024 * 1024;
/** Pasted images kept in the data folder; older ones are removed. */
export const KEEP_PASTED = 200;

/** Why a pasted file can't be saved, or null when it can. */
export function whyNotPasteable(type: unknown, size: number): string | null {
  if (typeof type !== 'string' || !PASTE_IMAGE_TYPES[type]) return 'Only images can be pasted. Drop other files on the chat instead.';
  if (!Number.isFinite(size) || size <= 0) return 'That image is empty.';
  if (size > MAX_PASTE_BYTES) return 'That image is over 20 MB.';
  return null;
}

/** True when the bytes really are the image type claimed (checked by the first bytes, not the label). */
export function looksLikeImage(bytes: Uint8Array, type: string): boolean {
  const at = (sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
  switch (type) {
    case 'image/png':
      return at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return at([0xff, 0xd8, 0xff]);
    case 'image/gif':
      return at([0x47, 0x49, 0x46, 0x38]);
    case 'image/webp':
      return at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8);
    default:
      return false;
  }
}

/** Images shown inline in the chat, by extension; the largest one shown. */
export const PREVIEW_IMAGE_TYPES: Readonly<Record<string, string>> = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' });
export const MAX_PREVIEW_BYTES = 15 * 1024 * 1024;

/** The image type of a file name a chat shows inline, or null. */
export function previewTypeOf(name: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return PREVIEW_IMAGE_TYPES[ext] || null;
}

/** "Pasted image 2026-12-06 at 14.05.33.png", in the computer's own time, the way screenshots are named. */
export function pastedName(type: string, when: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}`;
  const time = `${p(when.getHours())}.${p(when.getMinutes())}.${p(when.getSeconds())}`;
  return `Pasted image ${day} at ${time}.${PASTE_IMAGE_TYPES[type] || 'png'}`;
}
