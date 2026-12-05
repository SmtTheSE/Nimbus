/**
 * Which files may go between your computer and your phone. A bot's reply can name files (a PDF it
 * made, a file it found); those are sent to your own Telegram chat, but only ones that are plainly
 * yours to share: under your home folder, not hidden, not app data, not keys. Pure: the caller
 * passes in what it learned from the disk. See tests/remote.test.ts.
 */

/** Telegram's limit for files a bot sends. */
export const MAX_SEND_BYTES = 50 * 1024 * 1024;
/** Telegram's limit for files a bot downloads. */
export const MAX_RECEIVE_BYTES = 20 * 1024 * 1024;
/** More than this in one reply is a listing, not files to send. */
export const MAX_FILES_PER_REPLY = 3;

const SECRET_NAME = /(^|[^a-z])(id_(rsa|dsa|ecdsa|ed25519)|credentials?|secrets?|tokens?|passwords?|passwd|keychain)([^a-z]|$)|\.(pem|key|p12|pfx|kdbx|keystore|jks|ovpn|env)$|^\.env/i;

/** A Windows path such as C:\\Users\\sam or C:/Users/sam. */
const DRIVE = /^[A-Za-z]:[\\/]/;

/** One spelling for comparing paths: forward slashes, no trailing slash, and on Windows drives any case. */
function samePathForm(p: string): string {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return DRIVE.test(p) ? s.toLowerCase() : s;
}

/** Absolute or ~ paths a reply mentions: in `code`, in markdown links, as file:// URLs, or bare. */
export function pathsInReply(text: string, home: string): string[] {
  const found: string[] = [];
  const add = (raw: string) => {
    let p = raw.trim().replace(/[.,;:!?]+$/, '');
    if (p.startsWith('file://')) {
      try {
        p = decodeURIComponent(new URL(p).pathname).replace(/^\/([A-Za-z]:\/)/, '$1');
      } catch {
        return;
      }
    }
    if (p.startsWith('~/') || p.startsWith('~\\')) p = home + p.slice(1);
    if (!(p.startsWith('/') || DRIVE.test(p)) || p.includes('\n')) return;
    if (!found.includes(p)) found.push(p);
  };
  for (const m of text.matchAll(/`((?:~|\/|[A-Za-z]:[\\/]|file:\/\/)[^`\n]+)`/g)) add(m[1]);
  for (const m of text.matchAll(/\]\(((?:~|\/|[A-Za-z]:[\\/]|file:\/\/)[^)\s]+)\)/g)) add(m[1]);
  for (const m of text.matchAll(/(?:^|[\s(])((?:~|\/Users|\/home|[A-Z]:\\)[^\s`'")\]]*\.[A-Za-z0-9]{1,8})(?=$|[\s.,;:!?)\]])/gm)) add(m[1]);
  for (const m of text.matchAll(/(?:^|[\s(])(file:\/\/\/[^\s`'")\]]+)/gm)) add(m[1]);
  return found;
}

export interface FileFacts {
  /** The path after following links (fs.realpath). */
  real: string;
  isFile: boolean;
  size: number;
}

/** Why a file may not leave the computer, or null when it may. */
export function whyNotSendable(facts: FileFacts | null, home: string, dataDir: string): string | null {
  if (!facts) return 'not found';
  if (!facts.isFile) return 'not a file';
  const real = samePathForm(facts.real);
  const inside = (dir: string) => {
    const d = samePathForm(dir);
    return real === d || real.startsWith(`${d}/`);
  };
  if (!inside(home)) return 'outside your home folder';
  if (inside(dataDir)) return 'Nimbus data';
  const rel = facts.real.replace(/\\/g, '/').slice(samePathForm(home).length + 1).split('/');
  if (rel[0] === 'Library' || rel[0] === 'AppData') return 'app data';
  if (rel.some((part) => part.startsWith('.'))) return 'hidden';
  if (SECRET_NAME.test(rel.at(-1) || '')) return 'looks like a key or password';
  if (facts.size > MAX_SEND_BYTES) return 'over 50 MB';
  if (facts.size === 0) return 'empty';
  return null;
}

/** A file name from a phone, safe to save: no folders, no hidden or control characters, no leading dot. */
export function safeFileName(raw: unknown, fallback = 'file'): string {
  const base = String(raw ?? '')
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff:*?"<>|]/g, '')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(-120);
  return base || fallback;
}

/** "Open report" links (nimbus://report/<id>) in a reply, which mean nothing on a phone. */
export function reportIdsInReply(text: string): string[] {
  return [...new Set([...text.matchAll(/\(nimbus:\/\/report\/([^)\s]+)\)/g)].map((m) => decodeURIComponent(m[1])))];
}

/** The reply as a phone shows it: report links become their title, since the report comes attached. */
export function phoneReplyText(text: string): string {
  return text.replace(/\[Open report: ([^\]]*)\]\(nimbus:\/\/report\/[^)\s]+\)/g, 'Report: $1 (attached)');
}
