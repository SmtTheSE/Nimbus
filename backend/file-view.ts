/**
 * What is inside a file, for the viewer in the chat: documents as text, sheets as tables, slides,
 * archives as a list. Files come from anywhere, so every size is capped and nothing in them runs.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { extOf, fileKindOf, type FileView, type ViewBlock } from '../shared/output-files.ts';
import { MAX_PDF_BYTES, readTextStart } from './file-preview.ts';
import { openZip, type ZipFile } from './zip.ts';

const MAX_ROWS = 500;
const MAX_COLS = 40;
const MAX_BLOCKS = 3000;
const MAX_IMAGES_BYTES = 12 * 1024 * 1024;
const MAX_LIST = 500;
const TEXT_BYTES = 512 * 1024;

export async function viewFile(file: string): Promise<FileView> {
  try {
    const st = await fs.stat(file);
    if (st.isDirectory()) return await listFolder(file);
    if (!st.size) return { type: 'none', why: 'This file is empty.' };
    const ext = extOf(file);
    if (ext === 'pdf') return st.size <= MAX_PDF_BYTES ? { type: 'pdf', bytes: new Uint8Array(await fs.readFile(file)) } : tooBig;
    if (['docx', 'xlsx', 'xlsm', 'pptx', 'odt', 'ods', 'odp', 'epub', 'pages', 'numbers', 'key'].includes(ext)) {
      const zip = await openZip(file);
      try {
        return await viewZipped(zip, ext);
      } finally {
        await zip.close();
      }
    }
    if (ext === 'zip') {
      const zip = await openZip(file);
      const entries = [...zip.entries.values()].filter((e) => !e.name.endsWith('/') && !e.name.startsWith('__MACOSX/'));
      await zip.close();
      return { type: 'list', entries: entries.slice(0, MAX_LIST).map((e) => ({ name: e.name, size: e.size })), total: entries.length };
    }
    if (fileKindOf(file) === 'archive') return await listArchive(file);
    if (['doc', 'rtf', 'rtfd', 'wordml', 'webarchive'].includes(ext) && process.platform === 'darwin') {
      const text = await run('/usr/bin/textutil', ['-convert', 'txt', '-stdout', file]);
      if (text.trim()) return { type: 'doc', blocks: text.split('\n').filter((l) => l.trim()).slice(0, MAX_BLOCKS).map((l) => ({ t: 'p', text: l })) };
    }
    const { text, truncated } = await readTextStart(file, TEXT_BYTES);
    if (text === undefined || ext === 'rtf') return { type: 'none', why: 'Nimbus can’t show what is inside this kind of file yet.' };
    if (ext === 'csv' || ext === 'tsv') return { type: 'sheets', sheets: [cap('', parseCsv(text, ext === 'tsv' ? '\t' : undefined), truncated)] };
    if (ext === 'md' || ext === 'markdown') return { type: 'markdown', text, truncated };
    if (ext === 'ipynb') return { type: 'markdown', text: notebook(text), truncated: false };
    if ((ext === 'html' || ext === 'htm') && !truncated) return { type: 'html', text };
    if (ext === 'json' && !truncated) return { type: 'text', text: pretty(text) };
    return { type: 'text', text, truncated };
  } catch {
    return { type: 'none', why: 'This file could not be read.' };
  }
}

const tooBig: FileView = { type: 'none', why: 'This file is too big to show here.' };

const run = (cmd: string, args: string[]): Promise<string> =>
  new Promise((resolve) => execFile(cmd, args, { timeout: 10_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (_err, out) => resolve(String(out || ''))));

async function listFolder(dir: string): Promise<FileView> {
  const all = (await fs.readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.')).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  const entries = await Promise.all(all.slice(0, MAX_LIST).map(async (e) => ({ name: e.isDirectory() ? `${e.name}/` : e.name, size: e.isFile() ? (await fs.stat(path.join(dir, e.name)).catch(() => null))?.size : undefined })));
  return { type: 'list', entries, total: all.length };
}

/** tar and friends, by the system's own tar (bsdtar, on both macOS and Windows). It only lists. */
async function listArchive(file: string): Promise<FileView> {
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar';
  const names = (await run(tar, ['-tf', file])).split(/\r?\n/).filter((n) => n && !n.endsWith('/'));
  if (!names.length) return { type: 'none', why: 'Nimbus can’t list what is inside this file.' };
  return { type: 'list', entries: names.slice(0, MAX_LIST).map((name) => ({ name })), total: names.length };
}

// ---- text formats ----

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** A Jupyter notebook as readable text: its notes and code, in order. */
function notebook(text: string): string {
  try {
    const { cells } = JSON.parse(text) as { cells: { cell_type: string; source: string | string[] }[] };
    return cells.map((c) => ([c.source].flat().join('') || '').trim()).map((s, i) => (cells[i].cell_type === 'code' ? `\`\`\`python\n${s}\n\`\`\`` : s)).filter(Boolean).join('\n\n');
  } catch {
    return text;
  }
}

/** Rows of a CSV: quoted cells, and a comma, semicolon or tab between them. */
export function parseCsv(text: string, sep?: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const head = s.slice(0, s.search(/\r?\n|$/));
  const by = sep ?? [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length && rows.length <= MAX_ROWS; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') cell += s[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === by) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some(Boolean));
}

function cap(name: string, rows: string[][], truncated = false): { name: string; rows: string[][]; truncated: boolean } {
  const wide = rows.some((r) => r.length > MAX_COLS);
  return { name, rows: rows.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS)), truncated: truncated || wide || rows.length > MAX_ROWS };
}

// ---- documents that are zips of XML ----

type Token = { tag: string; end: boolean; alone: boolean; attrs: string } | { text: string };

/** A text without the parts between two marks. Plain searching, so an odd file can't make it slow. */
function without(s: string, from: string, to: string): string {
  let out = '';
  let p = 0;
  for (;;) {
    const a = s.indexOf(from, p);
    if (a < 0) return out + s.slice(p);
    out += s.slice(p, a);
    const b = s.indexOf(to, a + from.length);
    if (b < 0) return out;
    p = b + to.length;
  }
}

function* tokens(xml: string): Generator<Token> {
  for (const m of without(xml, '<!--', '-->').matchAll(/<(\/?)([\w:.-]+)([^<>]*)>|([^<]+)/g)) {
    if (m[2]) yield { tag: m[2], end: Boolean(m[1]), alone: m[3].endsWith('/'), attrs: m[3] };
    else if (m[4]) yield { text: decode(m[4]) };
  }
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const decode = (s: string): string =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0;
    return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : '') : NAMED[name] ?? all;
  });
const attr = (attrs: string, name: string): string => decode(new RegExp(`(?:^|\\s)${name}=["']([^"']*)["']`).exec(attrs)?.[1] ?? '');

/** Relationship id → the part it points at, for one part of an Office file. */
async function relsOf(zip: ZipFile, part: string): Promise<Map<string, string>> {
  const dir = path.posix.dirname(part);
  const xml = (await zip.text(`${dir}/_rels/${path.posix.basename(part)}.rels`)) ?? '';
  const out = new Map<string, string>();
  for (const t of tokens(xml)) {
    if (!('tag' in t) || t.tag !== 'Relationship' || attr(t.attrs, 'TargetMode') === 'External') continue;
    const target = attr(t.attrs, 'Target');
    out.set(attr(t.attrs, 'Id'), target.startsWith('/') ? target.slice(1) : path.posix.join(dir, target));
  }
  return out;
}

const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

/** Pictures inside a document, until there are too many to send. */
function pictures(zip: ZipFile): (part: string) => Promise<ViewBlock | null> {
  let left = MAX_IMAGES_BYTES;
  return async (part) => {
    const type = IMAGE[extOf(part)];
    const size = zip.entries.get(part)?.size ?? Infinity;
    if (!type || size > left) return null;
    const bytes = await zip.read(part);
    if (!bytes) return null;
    left -= bytes.length;
    return { t: 'img', src: `data:${type};base64,${bytes.toString('base64')}` };
  };
}

async function viewZipped(zip: ZipFile, ext: string): Promise<FileView> {
  if (ext === 'docx') return { type: 'doc', blocks: await wordBlocks(zip) };
  if (ext === 'xlsx' || ext === 'xlsm') return { type: 'sheets', sheets: await excelSheets(zip) };
  if (ext === 'pptx') return { type: 'doc', blocks: await slideBlocks(zip) };
  if (ext === 'ods') return { type: 'sheets', sheets: openSheets((await zip.text('content.xml')) ?? '') };
  if (ext === 'odt' || ext === 'odp') return { type: 'doc', blocks: openBlocks((await zip.text('content.xml')) ?? '') };
  if (ext === 'epub') return { type: 'doc', blocks: await bookBlocks(zip) };
  // Pages, Numbers and Keynote keep a picture of themselves inside
  const pdf = await zip.read('QuickLook/Preview.pdf');
  if (pdf) return { type: 'pdf', bytes: new Uint8Array(pdf) };
  for (const name of ['preview.jpg', 'QuickLook/Preview.jpg', 'QuickLook/Thumbnail.jpg']) {
    const jpg = await zip.read(name);
    if (jpg) return { type: 'doc', blocks: [{ t: 'img', src: `data:image/jpeg;base64,${jpg.toString('base64')}` }] };
  }
  return { type: 'none', why: 'Nimbus can’t show what is inside this kind of file yet.' };
}

async function wordBlocks(zip: ZipFile): Promise<ViewBlock[]> {
  const part = 'word/document.xml';
  const xml = (await zip.text(part)) ?? '';
  const rels = await relsOf(zip, part);
  const picture = pictures(zip);
  const out: ViewBlock[] = [];
  let text = '';
  let style = '';
  let list = false;
  let reading = false;
  let depth = 0;
  let rows: string[][] = [];
  for (const t of tokens(xml)) {
    if (out.length >= MAX_BLOCKS) break;
    if ('text' in t) {
      if (reading) text += t.text;
      continue;
    }
    const open = !t.end;
    if (t.tag === 'w:t') reading = open && !t.alone;
    else if (t.tag === 'w:tab' && open && /^\s*\/?$/.test(t.attrs)) text += '\t';
    else if (t.tag === 'w:br' && open) text += '\n';
    else if (t.tag === 'w:pStyle') style = attr(t.attrs, 'w:val');
    else if (t.tag === 'w:numPr' && open) list = true;
    else if (t.tag === 'w:tbl') {
      depth += open ? 1 : -1;
      if (open && depth === 1) rows = [];
      if (!open && depth === 0 && rows.length) out.push({ t: 'table', rows: rows.slice(0, MAX_ROWS) });
    } else if (t.tag === 'w:tr' && open && depth === 1 && !t.alone) rows.push([]);
    else if (t.tag === 'w:tc' && open && depth === 1) rows.at(-1)?.push('');
    else if (t.tag === 'a:blip' && open) {
      const img = await picture(rels.get(attr(t.attrs, 'r:embed')) ?? '');
      if (img) out.push(img);
    } else if (t.tag === 'w:p' && t.end) {
      const line = text.trim();
      if (depth) {
        const row = rows.at(-1);
        if (row?.length && line) row[row.length - 1] += (row.at(-1) ? '\n' : '') + line;
      } else if (line) {
        const level = /^(?:heading|title)\s*(\d?)/i.exec(style);
        out.push(level ? { t: 'h', level: Number(level[1] || 1), text: line } : { t: list || /^List/i.test(style) ? 'li' : 'p', text: line });
      }
      text = '';
      style = '';
      list = false;
    }
  }
  return out;
}

async function slideBlocks(zip: ZipFile): Promise<ViewBlock[]> {
  const main = 'ppt/presentation.xml';
  const rels = await relsOf(zip, main);
  const picture = pictures(zip);
  const out: ViewBlock[] = [];
  const slides: string[] = [];
  for (const t of tokens((await zip.text(main)) ?? '')) if ('tag' in t && t.tag === 'p:sldId') slides.push(rels.get(attr(t.attrs, 'r:id')) ?? '');
  for (const [i, slide] of slides.entries()) {
    if (out.length >= MAX_BLOCKS) break;
    out.push({ t: 'slide', text: `Slide ${i + 1}` });
    const inside = await relsOf(zip, slide);
    let text = '';
    let reading = false;
    let title = false;
    let placed = false;
    for (const t of tokens((await zip.text(slide)) ?? '')) {
      if ('text' in t) {
        if (reading) text += t.text;
      } else if (t.tag === 'a:t') reading = !t.end && !t.alone;
      else if (t.tag === 'a:br') text += '\n';
      else if (t.tag === 'p:sp' && !t.end) {
        title = false;
        placed = false;
      } else if (t.tag === 'p:ph') {
        title = /itle$/.test(attr(t.attrs, 'type'));
        placed = !title;
      } else if (t.tag === 'a:p' && t.end) {
        if (text.trim()) out.push(title ? { t: 'h', level: 2, text: text.trim() } : { t: placed ? 'li' : 'p', text: text.trim() });
        text = '';
      } else if (t.tag === 'a:blip' && !t.end) {
        const img = await picture(inside.get(attr(t.attrs, 'r:embed')) ?? '');
        if (img) out.push(img);
      }
    }
  }
  return out;
}

const colOf = (ref: string): number => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** A date stored as Excel's day count. */
function excelDate(n: number): string {
  const iso = new Date(Math.round((n - 25569) * 86400) * 1000).toISOString();
  const day = iso.slice(0, 10);
  const time = iso.slice(11, 16);
  return n < 1 ? time : n % 1 ? `${day} ${time}` : day;
}

async function excelSheets(zip: ZipFile): Promise<{ name: string; rows: string[][]; truncated: boolean }[]> {
  const main = 'xl/workbook.xml';
  const rels = await relsOf(zip, main);
  const list: { name: string; part: string }[] = [];
  for (const t of tokens((await zip.text(main)) ?? '')) if ('tag' in t && t.tag === 'sheet') list.push({ name: attr(t.attrs, 'name'), part: rels.get(attr(t.attrs, 'r:id')) ?? '' });

  const shared: string[] = [];
  let reading = false;
  let phonetic = false;
  for (const t of tokens((await zip.text('xl/sharedStrings.xml')) ?? '')) {
    if ('text' in t) {
      if (reading && !phonetic) shared[shared.length - 1] += t.text;
    } else if (t.tag === 'si' && !t.end) shared.push('');
    else if (t.tag === 'rPh') phonetic = !t.end;
    else if (t.tag === 't') reading = !t.end && !t.alone;
  }

  // Which cell styles show a date or a percentage
  const formats = new Map<number, string>();
  const styles: ('date' | 'percent' | '')[] = [];
  let inXfs = false;
  for (const t of tokens((await zip.text('xl/styles.xml')) ?? '')) {
    if (!('tag' in t)) continue;
    if (t.tag === 'numFmt') formats.set(Number(attr(t.attrs, 'numFmtId')), attr(t.attrs, 'formatCode'));
    else if (t.tag === 'cellXfs') inXfs = !t.end;
    else if (t.tag === 'xf' && inXfs && !t.end) {
      const id = Number(attr(t.attrs, 'numFmtId'));
      const code = (formats.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      styles.push((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[ymdh]/i.test(code) ? 'date' : id === 9 || id === 10 || code.includes('%') ? 'percent' : '');
    }
  }

  const out: { name: string; rows: string[][]; truncated: boolean }[] = [];
  for (const { name, part } of list.slice(0, 30)) {
    const rows: string[][] = [];
    let more = false;
    let col = -1;
    let kind = '';
    let style = 0;
    let value = '';
    let take = false;
    for (const t of tokens((await zip.text(part)) ?? '')) {
      if ('text' in t) {
        if (take) value += t.text;
        continue;
      }
      if (t.tag === 'row' && !t.end) {
        if (rows.length >= MAX_ROWS) {
          more = true;
          break;
        }
        rows.push([]);
        col = -1;
      } else if (t.tag === 'c' && !t.end) {
        const ref = attr(t.attrs, 'r');
        col = ref ? colOf(ref) : col + 1;
        kind = attr(t.attrs, 't');
        style = Number(attr(t.attrs, 's')) || 0;
        value = '';
      } else if (t.tag === 'v' || t.tag === 't') take = !t.end && !t.alone;
      else if (t.tag === 'c' && t.end && value && col < MAX_COLS) {
        const n = Number(value);
        const row = rows.at(-1);
        if (!row) continue;
        while (row.length < col) row.push('');
        row[col] =
          kind === 's' ? shared[n] ?? ''
          : kind === 'b' ? (n ? 'TRUE' : 'FALSE')
          : (kind && kind !== 'n') || !Number.isFinite(n) ? value
          : styles[style] === 'date' && n >= 0 && n < 2958466 ? excelDate(n)
          : styles[style] === 'percent' ? `${Number((n * 100).toFixed(2))}%`
          : String(Number(n.toPrecision(12)));
      }
    }
    out.push(cap(name, rows, more));
  }
  return out;
}

function openSheets(xml: string): { name: string; rows: string[][]; truncated: boolean }[] {
  const out: { name: string; rows: string[][] }[] = [];
  let reading = 0;
  let repeat = 1;
  for (const t of tokens(xml)) {
    const rows = out.at(-1)?.rows;
    const row = rows?.at(-1);
    if ('text' in t) {
      if (reading && row?.length) row[row.length - 1] += t.text;
    } else if (t.tag === 'table:table' && !t.end) out.push({ name: attr(t.attrs, 'table:name'), rows: [] });
    else if (t.tag === 'table:table-row' && !t.end && !t.alone && rows && rows.length <= MAX_ROWS) rows.push([]);
    else if (t.tag === 'table:table-cell' && !t.end) {
      repeat = Math.min(Number(attr(t.attrs, 'table:number-columns-repeated')) || 1, MAX_COLS);
      if (row && row.length < MAX_COLS) row.push(...Array<string>(t.alone ? repeat : 1).fill(''));
    } else if (t.tag === 'text:p' && !t.alone) reading += t.end ? -1 : 1;
  }
  return out.map((s) => cap(s.name, s.rows.filter((r) => r.some(Boolean))));
}

function openBlocks(xml: string): ViewBlock[] {
  const out: ViewBlock[] = [];
  let text = '';
  let level = 0;
  let reading = 0;
  let lists = 0;
  for (const t of tokens(xml)) {
    if (out.length >= MAX_BLOCKS) break;
    if ('text' in t) {
      if (reading) text += t.text;
    } else if (t.tag === 'draw:page' && !t.end) out.push({ t: 'slide', text: attr(t.attrs, 'draw:name') || 'Slide' });
    else if (t.tag === 'text:list') lists += t.end ? -1 : t.alone ? 0 : 1;
    else if (t.tag === 'text:tab' || t.tag === 'text:s') text += ' ';
    else if ((t.tag === 'text:p' || t.tag === 'text:h') && !t.alone) {
      reading += t.end ? -1 : 1;
      if (!t.end) level = t.tag === 'text:h' ? Number(attr(t.attrs, 'text:outline-level')) || 1 : 0;
      else if (text.trim()) out.push(level ? { t: 'h', level, text: text.trim() } : { t: lists ? 'li' : 'p', text: text.trim() });
      if (t.end) text = '';
    }
  }
  return out;
}

/** The chapters of an e-book, in reading order. */
async function bookBlocks(zip: ZipFile): Promise<ViewBlock[]> {
  const opf = /full-path=["']([^"']+)["']/.exec((await zip.text('META-INF/container.xml')) ?? '')?.[1] ?? '';
  const items = new Map<string, string>();
  const order: string[] = [];
  for (const t of tokens((await zip.text(opf)) ?? '')) {
    if (!('tag' in t)) continue;
    if (t.tag === 'item') items.set(attr(t.attrs, 'id'), path.posix.join(path.posix.dirname(opf), attr(t.attrs, 'href')));
    else if (t.tag === 'itemref') order.push(items.get(attr(t.attrs, 'idref')) ?? '');
  }
  const out: ViewBlock[] = [];
  for (const part of order) {
    if (out.length >= MAX_BLOCKS) break;
    let text = '';
    let skip = '';
    for (const t of tokens((await zip.text(part)) ?? '')) {
      if ('text' in t) {
        if (!skip) text += t.text.replace(/\s+/g, ' ');
        continue;
      }
      if (/^(?:head|script|style)$/.test(t.tag)) skip = t.end ? '' : t.alone ? skip : t.tag;
      const kind = /^h([1-6])$/.exec(t.tag);
      if (!t.end || !(kind || /^(?:p|li|div|blockquote)$/.test(t.tag))) continue;
      if (text.trim()) out.push(kind ? { t: 'h', level: Number(kind[1]), text: text.trim() } : { t: t.tag === 'li' ? 'li' : 'p', text: text.trim() });
      text = '';
    }
  }
  return out;
}
