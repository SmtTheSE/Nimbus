/**
 * Files a bot made for the user, shown in the chat. A bot lists them with a tag on a line of its own,
 * `<nimbus-file>/full/path</nimbus-file>`; paths it only mentions are found too. Pure: what really
 * exists on this computer is checked in backend/output-files.ts. See tests/output-files.test.ts.
 */

const TAG_RE = /<nimbus-file>\s*([\s\S]*?)\s*<\/nimbus-file>/gi;

/** What bots are told. It goes with every message, so conversations started before it know it too. */
export const FILE_RULE =
  'When you make, save, export, download or capture a file for the user (any type, pictures and screenshots too), end the reply with one line per file: <nimbus-file>/full/path/to/file.ext</nimbus-file>. Nimbus shows each one in the chat to preview and save, so do not write the path yourself. For a screenshot they ask for, list the filePath os_screenshot returns.';

/** The files the bot tagged, in order. */
export function taggedFiles(text: string): string[] {
  return [...String(text || '').matchAll(TAG_RE)].map((m) => cleanPath(m[1])).filter(Boolean);
}

/** The reply without the tags, also while one is still being streamed in. */
export function stripFileTags(text: string): string {
  if (!/<n|<$/i.test(text)) return text;
  return text
    .replace(TAG_RE, '')
    .replace(/<nimbus-file>[^\n]*$/i, '')
    .replace(/<\/?(?:n(?:i(?:m(?:b(?:u(?:s(?:-(?:f(?:i(?:l(?:e)?)?)?)?)?)?)?)?)?)?)?$/i, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

/** A path as written (quoted, in backticks, as a file:// link) as a plain path. */
export function cleanPath(raw: string): string {
  let p = String(raw || '').trim().replace(/^[`"'<]+|[`"'>]+$/g, '').trim();
  if (/^file:\/\//i.test(p)) {
    p = p.replace(/^file:\/\/(?:localhost)?/i, '');
    try {
      p = decodeURIComponent(p);
    } catch {
      /* a stray % is part of the name */
    }
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); // file:///C:/…
  }
  return p;
}

/** A full path on this computer. Network paths are refused: only looking at one would contact that machine. */
export function isLocalPath(p: string): boolean {
  if (/[\0\n\r]/.test(p) || /^[\\/]{2}/.test(p)) return false;
  return /^(?:\/|~[\\/]|[A-Za-z]:[\\/])/.test(p);
}

const ROOT = String.raw`(?:~[\\/]|\/(?:Users|home|root|tmp|private|var|Volumes|mnt|media|opt)\/|[A-Za-z]:(?:\\{1,2}|\/(?!\/)))`;

/** Every file path written in a text. Guesses freely: the caller keeps only files that exist. */
export function pathsIn(text: string): string[] {
  const s = String(text || '').slice(0, 200_000);
  const out: string[] = [];
  const add = (raw: string) => {
    const p = cleanPath(raw).replace(/\\\\/g, '\\');
    if (isLocalPath(p) && /\.[A-Za-z0-9]{1,8}$/.test(p) && p.length < 1000 && !out.includes(p)) out.push(p);
  };
  for (const m of s.matchAll(/file:\/\/[^\s)<>"'`\]]+/gi)) add(m[0]);
  for (const m of s.matchAll(/`([^`\n]+)`|"([^"\n]+)"|'([^'\n]+)'|\]\(<?([^)\n>]+)>?\)/g)) add(m[1] ?? m[2] ?? m[3] ?? m[4]);
  // Bare: up to the first .ext that ends a word, so names with spaces are found too
  for (const m of s.matchAll(new RegExp(`(?<![\\w.:/\\\\~])${ROOT}[^\\n\`"'<>|]*?\\.[A-Za-z0-9]{1,8}(?![\\w/\\\\])`, 'g'))) add(m[0]);
  return out;
}

/** Every path in a tool call's arguments, however deep. */
export function pathsInArgs(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') {
    const whole = cleanPath(value);
    const alone = value.length < 1000 && isLocalPath(whole) && /\.[A-Za-z0-9]{1,8}$/.test(whole) ? [whole] : [];
    return [...new Set([...alone, ...pathsIn(value)])];
  }
  if (!value || typeof value !== 'object' || depth > 5) return [];
  return [...new Set(Object.values(value as object).flatMap((v) => pathsInArgs(v, depth + 1)))];
}

/** The user asked for a picture of the screen itself, rather than the bot looking at it to work. */
export function wantsScreenshot(prompt: string): 'one' | 'all' | null {
  const p = String(prompt || '').replace(/^\[Attached files:[^\]]*\]/i, '');
  if (!/\bscreen[\s-]?(?:shots?|caps?|grabs?|captures?)\b|\b(?:capture|snap|picture|photo|image)\b.{0,20}\b(?:screen|desktop)\b|^\/(?:screen|snap)\b/i.test(p)) return null;
  return /\bscreen[\s-]?(?:shots|caps|grabs|captures)\b/i.test(p) ? 'all' : 'one';
}

const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'heic', 'heif', 'tif', 'tiff'];
const VIDEO = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];
const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus', 'aiff'];
const DOC = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'pages', 'numbers', 'key', 'rtf', 'odt', 'ods', 'odp', 'epub'];
const TEXT = ['txt', 'md', 'markdown', 'csv', 'tsv', 'ipynb', 'ics', 'vcf', 'eml', 'json', 'jsonl', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'srt', 'vtt', 'html', 'htm', 'css', 'scss', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'cs', 'php', 'sql', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'r', 'lua', 'tex', 'diff', 'patch'];
const ARCHIVE = ['zip', 'tar', 'gz', 'tgz', '7z', 'rar'];
/** Text formats people keep as a result, rather than code written on the way to one. */
const TEXT_RESULT = ['txt', 'md', 'markdown', 'csv', 'tsv', 'ipynb', 'ics', 'vcf', 'eml', 'html', 'htm', 'srt', 'vtt'];

export type FileKind = 'image' | 'video' | 'audio' | 'text' | 'document' | 'archive' | 'other';

export const extOf = (name: string): string => /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1].toLowerCase() ?? '';

export function fileKindOf(name: string): FileKind {
  const ext = extOf(name);
  if (IMAGE.includes(ext)) return 'image';
  if (VIDEO.includes(ext)) return 'video';
  if (AUDIO.includes(ext)) return 'audio';
  if (TEXT.includes(ext)) return 'text';
  if (DOC.includes(ext)) return 'document';
  if (ARCHIVE.includes(ext)) return 'archive';
  return 'other';
}

/** A type worth showing when the bot made it without saying so. */
export function isResultType(name: string): boolean {
  const kind = fileKindOf(name);
  return kind !== 'other' && (kind !== 'text' || TEXT_RESULT.includes(extOf(name)));
}

/** Types the app may open with one click: they show something and cannot run. Others open in their folder. */
export function canOpen(name: string): boolean {
  const kind = fileKindOf(name);
  return kind === 'image' || kind === 'video' || kind === 'audio' || (kind === 'document' && extOf(name) !== 'xlsm') || (kind === 'text' && ['txt', 'md', 'markdown', 'csv', 'tsv', 'ics', 'vcf', 'eml', 'json', 'log', 'xml', 'yaml', 'yml', 'srt', 'vtt', 'html', 'htm'].includes(extOf(name)));
}

/** What Studio needs to show one file. */
export interface FilePreview {
  exists: boolean;
  size: number;
  folder?: boolean;
  kind: FileKind;
  /** A picture: the image itself, or a thumbnail of a document or video's first page. */
  image?: string;
  /** Plays a video or sound. */
  url?: string;
  /** The start of a text file. */
  text?: string;
  truncated?: boolean;
  /** The viewer can show what is inside (see FileView). */
  viewable?: boolean;
  canOpen: boolean;
}

/** One piece of a document. */
export type ViewBlock =
  | { t: 'h'; level: number; text: string }
  | { t: 'p' | 'li' | 'slide'; text: string }
  | { t: 'table'; rows: string[][] }
  | { t: 'img'; src: string };

/** What is inside a file, for the full-window viewer (backend/file-view.ts). */
export type FileView =
  | { type: 'pdf'; bytes: Uint8Array }
  | { type: 'doc'; blocks: ViewBlock[] }
  | { type: 'sheets'; sheets: { name: string; rows: string[][]; truncated?: boolean }[] }
  | { type: 'list'; entries: { name: string; size?: number }[]; total: number }
  | { type: 'markdown' | 'html' | 'text'; text: string; truncated?: boolean }
  | { type: 'none'; why: string };
