import { REPORT_FONT_LATIN, REPORT_FONT_LATIN_EXT } from './report-font.ts';
import { parseLooseJson, repairReportSpec } from './report-repair.ts';

/**
 * Reports: a bot writes a report as data, Nimbus draws it as a page.
 *
 * A bot ends its reply with a fenced block:
 *
 *   ```nimbus-report
 *   { "title": "...", "sources": ["..."], "sections": [ { "type": "bars", ... } ] }
 *   ```
 *
 *   parseReportSpec    checks the data; a report with numbers must say where they came from
 *   extractReports     takes the blocks out of a reply; each goes through the repair layer
 *                      (report-repair.ts) first, so a slip in the bot's data never loses the report
 *   renderReportHtml   one self-contained HTML page in the sketch style: handwriting, dotted paper,
 *                      wobbly boxes and bars, like a quick whiteboard talk. No network, no outside files.
 *
 * Pure: no fs, no Electron. backend/reports.ts stores them; Studio shows them.
 */

export type ReportSection =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'note'; text: string }
  | { type: 'stats'; items: { label: string; value: string; hint?: string }[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
  | { type: 'bars'; title?: string; items: { label: string; value: number }[]; highlight?: number; unit?: string }
  | { type: 'tabs'; tabs: { label: string; sections: ReportSection[] }[] };

export interface ReportSpec {
  title: string;
  subtitle?: string;
  /** Where the facts and numbers came from: a sheet, an email, a file, a page. */
  sources: string[];
  sections: ReportSection[];
}

export const REPORT_FENCE = 'nimbus-report';
const MAX_TEXT = 4000;
const MAX_SECTIONS = 60;
const MAX_ITEMS = 40;
const MAX_ROWS = 200;
const MAX_COLUMNS = 12;

export class ReportError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function str(v: unknown, where: string, { max = MAX_TEXT, optional = false } = {}): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (optional) return undefined;
    throw new ReportError(`${where} is missing.`);
  }
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') throw new ReportError(`${where} must be text.`);
  const s = v.trim();
  if (!s && !optional) throw new ReportError(`${where} is empty.`);
  if (s.length > max) throw new ReportError(`${where} is longer than ${max} characters.`);
  return s || undefined;
}

function list(v: unknown, where: string, max: number): unknown[] {
  if (!Array.isArray(v) || !v.length) throw new ReportError(`${where} needs at least one item.`);
  if (v.length > max) throw new ReportError(`${where} has more than ${max} items.`);
  return v;
}

function section(raw: unknown, where: string, depth: number): ReportSection {
  if (!isObj(raw)) throw new ReportError(`${where} must be an object.`);
  const type = raw.type;
  switch (type) {
    case 'heading':
      return { type, text: str(raw.text, `${where} text`, { max: 200 })! };
    case 'text':
    case 'note':
      return { type, text: str(raw.text, `${where} text`)! };
    case 'bullets':
      return { type, items: list(raw.items, `${where} items`, MAX_ITEMS).map((x, i) => str(x, `${where} item ${i + 1}`, { max: 600 })!) };
    case 'stats':
      return {
        type,
        items: list(raw.items, `${where} items`, 12).map((x, i) => {
          if (!isObj(x)) throw new ReportError(`${where} item ${i + 1} must be an object.`);
          return {
            label: str(x.label, `${where} item ${i + 1} label`, { max: 80 })!,
            value: str(x.value, `${where} item ${i + 1} value`, { max: 40 })!,
            hint: str(x.hint, `${where} item ${i + 1} hint`, { max: 120, optional: true }),
          };
        }),
      };
    case 'table': {
      const columns = list(raw.columns, `${where} columns`, MAX_COLUMNS).map((c, i) => str(c, `${where} column ${i + 1}`, { max: 80 })!);
      const rows = list(raw.rows, `${where} rows`, MAX_ROWS).map((r, i) => {
        if (!Array.isArray(r)) throw new ReportError(`${where} row ${i + 1} must be a list.`);
        if (r.length !== columns.length) throw new ReportError(`${where} row ${i + 1} has ${r.length} cells; the table has ${columns.length} columns.`);
        return r.map((c, j) => (c === null || c === undefined || c === '' ? '' : str(c, `${where} row ${i + 1} cell ${j + 1}`, { max: 400 })!));
      });
      return { type, columns, rows };
    }
    case 'bars': {
      const items = list(raw.items, `${where} items`, MAX_ITEMS).map((x, i) => {
        if (!isObj(x)) throw new ReportError(`${where} item ${i + 1} must be an object.`);
        const value = typeof x.value === 'string' ? Number(x.value.replace(/[,\s]/g, '')) : x.value;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new ReportError(`${where} item ${i + 1} value must be a number of 0 or more.`);
        return { label: str(x.label, `${where} item ${i + 1} label`, { max: 60 })!, value };
      });
      let highlight: number | undefined;
      if (raw.highlight !== undefined && raw.highlight !== null) {
        if (!Number.isInteger(raw.highlight) || (raw.highlight as number) < 0 || (raw.highlight as number) >= items.length) throw new ReportError(`${where} highlight must be the number of one bar, from 0.`);
        highlight = raw.highlight as number;
      }
      return { type, title: str(raw.title, `${where} title`, { max: 120, optional: true }), items, highlight, unit: str(raw.unit, `${where} unit`, { max: 20, optional: true }) };
    }
    case 'tabs': {
      if (depth > 0) throw new ReportError(`${where}: tabs cannot sit inside tabs.`);
      return {
        type,
        tabs: list(raw.tabs, `${where} tabs`, 8).map((t, i) => {
          if (!isObj(t)) throw new ReportError(`${where} tab ${i + 1} must be an object.`);
          return {
            label: str(t.label, `${where} tab ${i + 1} label`, { max: 40 })!,
            sections: list(t.sections, `${where} tab ${i + 1} sections`, MAX_SECTIONS).map((s, j) => section(s, `${where} tab ${i + 1} section ${j + 1}`, depth + 1)),
          };
        }),
      };
    }
    default:
      throw new ReportError(`${where} has an unknown type "${String(type)}". Use heading, text, bullets, note, stats, table, bars or tabs.`);
  }
}

function hasNumbers(sections: ReportSection[]): boolean {
  return sections.some((s) => s.type === 'stats' || s.type === 'table' || s.type === 'bars' || (s.type === 'tabs' && s.tabs.some((t) => hasNumbers(t.sections))));
}

/** The checked report, or a ReportError saying in plain words what is wrong. */
export function parseReportSpec(raw: unknown): ReportSpec {
  if (!isObj(raw)) throw new ReportError('A report must be an object with a title and sections.');
  const title = str(raw.title, 'The title', { max: 120 })!;
  const subtitle = str(raw.subtitle, 'The subtitle', { max: 300, optional: true });
  const sections = list(raw.sections, 'The report', MAX_SECTIONS).map((s, i) => section(s, `Section ${i + 1}`, 0));
  const sources = raw.sources === undefined ? [] : Array.isArray(raw.sources) ? raw.sources.map((s, i) => str(s, `Source ${i + 1}`, { max: 300 })!) : (() => { throw new ReportError('Sources must be a list.'); })();
  if (sources.length > 30) throw new ReportError('A report has at most 30 sources.');
  // Work from reality: numbers without a source are not shown as facts
  if (hasNumbers(sections) && !sources.length) throw new ReportError('This report has numbers but no sources. Say where each number came from (the sheet, email, file or page).');
  return { title, subtitle, sources, sections };
}

/**
 * A report from whatever the bot wrote in its block: repaired, then checked. Should the repaired data
 * still fail the check, every word of it is kept as a text-only report rather than lost.
 */
export function reportFromBlock(body: string): ReportSpec {
  const raw = parseLooseJson(body);
  const repaired = repairReportSpec(raw);
  try {
    return parseReportSpec(repaired);
  } catch {
    const words = (v: unknown): string[] => (typeof v === 'string' ? [v] : typeof v === 'number' ? [String(v)] : Array.isArray(v) ? v.flatMap(words) : isObj(v) ? Object.entries(v).filter(([k]) => k !== 'type').flatMap(([, x]) => words(x)) : []);
    const lines = words(repaired.sections).map((l) => l.trim()).filter(Boolean);
    return parseReportSpec({ title: repaired.title, sources: [], sections: [{ type: 'text', text: (lines.join('\n\n') || 'This report came back empty.').slice(0, MAX_TEXT) }] });
  }
}

/** Reply text with each report block taken out, the reports found, and why any block could not be read at all. */
export function extractReports(reply: string): { text: string; reports: ReportSpec[]; errors: string[] } {
  const reports: ReportSpec[] = [];
  const errors: string[] = [];
  // A block cut off before its closing fence still counts: it runs to the end of the reply
  const block = new RegExp('```' + REPORT_FENCE + '[^\\n]*\\n([\\s\\S]*?)(?:\\n?```|$(?![\\s\\S]))', 'g');
  const text = reply.replace(block, (_m, body: string) => {
    try {
      reports.push(reportFromBlock(body));
    } catch (err) {
      errors.push(err instanceof SyntaxError ? 'The report data was not valid JSON.' : (err as Error).message);
    }
    return '';
  });
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), reports, errors };
}

/** The chat line that opens a stored report inside Nimbus. */
export function reportLink(id: string, title: string): string {
  return `[Open report: ${title.replace(/[[\]]/g, '')}](nimbus://report/${encodeURIComponent(id)})`;
}

// ---------------------------------------------------------------- the sketch page

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Same seed, same wobble: the page looks hand-drawn but renders the same every time. */
function rng(seedText: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A rectangle drawn by hand: each side bows a little, and the corners overshoot. */
function roughRect(x: number, y: number, w: number, h: number, rand: () => number, j = 1.6): string {
  const o = () => (rand() - 0.5) * 2 * j;
  const pts = [
    [x + o(), y + o()],
    [x + w + o(), y + o()],
    [x + w + o(), y + h + o()],
    [x + o(), y + h + o()],
  ];
  let d = `M${r1(pts[0][0] - 1.5)} ${r1(pts[0][1])}`;
  for (let i = 1; i <= 4; i++) {
    const [px, py] = pts[i - 1];
    const [nx, ny] = pts[i % 4];
    const cx = (px + nx) / 2 + o();
    const cy = (py + ny) / 2 + o();
    d += ` Q${r1(cx)} ${r1(cy)} ${r1(nx + (i === 4 ? 1.5 : 0))} ${r1(ny)}`;
  }
  return d;
}

/** A hand-drawn underline under a heading. */
function squiggle(width: number, rand: () => number): string {
  let d = `M2 ${r1(5 + rand() * 2)}`;
  const steps = Math.max(3, Math.round(width / 40));
  for (let i = 1; i <= steps; i++) d += ` T${r1((width / steps) * i)} ${r1(4 + rand() * 4)}`;
  return d;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));

/** A label wrapped into at most two lines of `width` characters; the rest becomes an ellipsis. */
function wrapLabel(label: string, width: number): string[] {
  const parts = label.split(/\s+·\s+/);
  if (parts.length === 2 && parts.every((p) => p.length <= width)) return parts;
  const lines: string[] = [];
  let line = '';
  for (const word of label.split(/\s+/)) {
    if (!line) line = word;
    else if (`${line} ${word}`.length <= width) line = `${line} ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const out = lines.slice(0, 2).map((l) => (l.length > width ? `${l.slice(0, width - 1)}…` : l));
  if (lines.length > 2) out[1] = `${out[1].slice(0, width - 1).replace(/[\s,.;:]+$/, '')}…`;
  return out;
}

function barsSvg(s: Extract<ReportSection, { type: 'bars' }>, seed: string): string {
  const n = s.items.length;
  const slot = Math.max(46, Math.min(110, 760 / n));
  // Long labels split on " · " into two lines; when they still do not fit under a bar, or there are
  // many bars, the chart turns on its side so every label reads straight
  const lines = s.items.map((it) => it.label.split(/\s+·\s+/).slice(0, 2));
  const widest = Math.max(...lines.flat().map((l) => l.length)) * 7.4;
  if (widest > slot - 6 || n > 14) return hbarsSvg(s, seed);
  const rand = rng(seed);
  const width = Math.max(320, slot * n + 20);
  const chartH = 220;
  const top = 34;
  const twoLine = lines.some((l) => l.length > 1);
  const height = top + chartH + (twoLine ? 62 : 44);
  const max = niceMax(Math.max(...s.items.map((i) => i.value)));
  const unit = s.unit ? (s.unit === '%' ? '%' : ` ${s.unit}`) : '';
  const bars = s.items
    .map((it, i) => {
      const h = Math.max(3, (it.value / max) * chartH);
      const bw = slot * 0.5;
      const x = 10 + i * slot + (slot - bw) / 2;
      const y = top + chartH - h;
      const hot = s.highlight === i;
      const fill = hot ? '#2563eb' : '#93c5fd';
      const lx = 10 + i * slot + slot / 2;
      const ly = top + chartH + 22;
      const label = `<text x="${r1(lx)}" y="${ly}" class="lbl${hot ? ' hot' : ''}" text-anchor="middle">${lines[i].map((l, k) => `<tspan x="${r1(lx)}" dy="${k ? 17 : 0}">${esc(l)}</tspan>`).join('')}</text>`;
      return `<g><path d="${roughRect(x, y, bw, h, rand, 1.2)}" fill="${fill}" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"/><path d="${roughRect(x, y, bw, h, rand, 1.8)}" fill="none" stroke="#1f2937" stroke-width="0.8" opacity="0.55"/><text x="${r1(lx)}" y="${r1(y - 9)}" class="val${hot ? ' hot' : ''}" text-anchor="middle">${esc(fmt(it.value) + unit)}</text>${label}</g>`;
    })
    .join('');
  const base = `<path d="M4 ${top + chartH + 1} Q${r1(width / 2)} ${r1(top + chartH + 2 + rand() * 2)} ${width - 4} ${top + chartH}" stroke="#1f2937" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  return `<figure class="chart">${s.title ? `<figcaption>${esc(s.title)}</figcaption>` : ''}<div class="chart-scroll"><svg viewBox="0 0 ${r1(width)} ${height}" width="${r1(width)}" height="${height}" role="img" aria-label="${esc(s.title || 'Bar chart')}">${bars}${base}</svg></div></figure>`;
}

/** Bars on their side: the label sits to the left of its bar, in up to two straight lines. */
function hbarsSvg(s: Extract<ReportSection, { type: 'bars' }>, seed: string): string {
  const rand = rng(seed);
  const wrapped = s.items.map((it) => wrapLabel(it.label, 30));
  const labelW = Math.min(250, Math.max(70, Math.max(...wrapped.flat().map((l) => l.length)) * 7.2 + 14));
  const twoLine = wrapped.some((l) => l.length > 1);
  const rowH = twoLine ? 46 : 34;
  const chartW = 380;
  const unit = s.unit ? (s.unit === '%' ? '%' : ` ${s.unit}`) : '';
  const valueW = Math.max(...s.items.map((i) => (fmt(i.value) + unit).length)) * 8.4 + 16;
  const width = r1(labelW + chartW + valueW);
  const top = 8;
  const height = top + s.items.length * rowH + 10;
  const max = niceMax(Math.max(...s.items.map((i) => i.value)));
  const bars = s.items
    .map((it, i) => {
      const hot = s.highlight === i;
      const y = top + i * rowH;
      const bh = Math.min(22, rowH * 0.55);
      const by = y + (rowH - bh) / 2;
      const w = Math.max(3, (it.value / max) * chartW);
      const cy = y + rowH / 2;
      const lines = wrapped[i];
      const label = `<text x="${r1(labelW - 10)}" y="${r1(cy + 5 - (lines.length - 1) * 8.5)}" class="lbl${hot ? ' hot' : ''}" text-anchor="end">${lines.map((l, k) => `<tspan x="${r1(labelW - 10)}" dy="${k ? 17 : 0}">${esc(l)}</tspan>`).join('')}</text>`;
      return `<g><title>${esc(it.label)}</title>${label}<path d="${roughRect(labelW, by, w, bh, rand, 1.2)}" fill="${hot ? '#2563eb' : '#93c5fd'}" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"/><text x="${r1(labelW + w + 8)}" y="${r1(cy + 5)}" class="val${hot ? ' hot' : ''}">${esc(fmt(it.value) + unit)}</text></g>`;
    })
    .join('');
  const axis = `<path d="M${r1(labelW)} ${top - 2} Q${r1(labelW + 1 + rand())} ${r1(height / 2)} ${r1(labelW)} ${height - 6}" stroke="#1f2937" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  return `<figure class="chart chart-h">${s.title ? `<figcaption>${esc(s.title)}</figcaption>` : ''}<div class="chart-scroll"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(s.title || 'Bar chart')}">${bars}${axis}</svg></div></figure>`;
}

function longestWord(text: string): number {
  return text.split(/\s+/).reduce((m, w) => Math.max(m, w.length), 0);
}

function statsTier(items: { value: string }[]): '' | ' stats-med' | ' stats-wide' {
  const maxLen = items.reduce((m, i) => Math.max(m, i.value.length), 0);
  const maxWord = items.reduce((m, i) => Math.max(m, longestWord(i.value)), 0);
  if (maxLen > 16 || maxWord > 10) return ' stats-wide';
  if (maxLen > 9 || maxWord > 8) return ' stats-med';
  return '';
}

function sectionHtml(s: ReportSection, seed: string): string {
  const rand = rng(seed);
  switch (s.type) {
    case 'heading':
      return `<h2>${esc(s.text)}<svg class="squiggle" viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden="true"><path d="${squiggle(240, rand)}"/></svg></h2>`;
    case 'text':
      return s.text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    case 'note':
      return `<p class="note">(${esc(s.text)})</p>`;
    case 'bullets':
      return `<ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
    case 'stats':
      return `<div class="stats${statsTier(s.items)}">${s.items
        .map((i, k) => `<div class="stat" style="--tilt:${r1((rand() - 0.5) * 1.6)}deg"><div class="stat-value">${esc(i.value)}</div><div class="stat-label">${esc(i.label)}</div>${i.hint ? `<div class="stat-hint">${esc(i.hint)}</div>` : ''}<svg class="box" preserveAspectRatio="none" viewBox="0 0 200 100" aria-hidden="true"><path d="${roughRect(3, 3, 194, 94, rng(seed + k), 2)}"/></svg></div>`)
        .join('')}</div>`;
    case 'table':
      return `<div class="table-wrap"><table><thead><tr>${s.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${s.rows
        .map((r) => `<tr>${r.map((c, j) => `<td${/^[-+]?[\d,.]+%?$/.test(c) && j > 0 ? ' class="num"' : ''}>${esc(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`;
    case 'bars':
      return barsSvg(s, seed);
    case 'tabs': {
      const id = `t${Math.floor(rand() * 1e9).toString(36)}`;
      const nav = s.tabs.map((t, i) => `<button type="button" role="tab" class="tab" aria-selected="${i === 0}" data-tabs="${id}" data-tab="${i}">${esc(t.label)}</button>`).join('');
      const panels = s.tabs
        .map((t, i) => `<div role="tabpanel" class="panel" data-tabs="${id}" data-panel="${i}"${i === 0 ? '' : ' hidden'}><div class="print-only tab-title">${esc(t.label)}</div>${t.sections.map((x, j) => sectionHtml(x, `${seed}.${i}.${j}`)).join('')}</div>`)
        .join('');
      return `<div class="tabs"><div class="tab-nav" role="tablist">${nav}</div>${panels}</div>`;
    }
  }
}

// The page carries its own handwriting font, so it looks the same on every device (no device has
// Shantell Sans, and each fell back to a different hand: Chalkboard, Segoe Print, a phone's script font)
const FONT_FACES = [
  [REPORT_FONT_LATIN, 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'],
  [REPORT_FONT_LATIN_EXT, 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF'],
]
  .map(([data, range]) => `@font-face { font-family: "Nimbus Hand"; font-style: normal; font-weight: 300 800; font-display: block; src: url(data:font/woff2;base64,${data}) format("woff2"); unicode-range: ${range}; }`)
  .join('\n');

const HAND = `"Nimbus Hand", "Shantell Sans", "Kalam", "Patrick Hand", "Chalkboard SE", "Bradley Hand", "Segoe Print", "Ink Free", "Comic Sans MS", cursive`;

const CSS = `
${FONT_FACES}
:root { --ink: #1f2937; --muted: #6b7280; --paper: #fbfaf7; --dot: #d9d6cf; --blue: #2563eb; --marker: #fde68a; --hand: ${HAND}; }
* { box-sizing: border-box; }
html { background: var(--paper); }
body { margin: 0; color: var(--ink); font-family: var(--hand); font-size: 19px; line-height: 1.55;
  background-color: var(--paper); background-image: radial-gradient(var(--dot) 1.1px, transparent 1.2px); background-size: 22px 22px; }
main { max-width: 920px; margin: 0 auto; padding: 56px 40px 72px; }
.doodle { width: 26px; height: 26px; background: var(--blue); border-radius: 5px 7px 4px 8px; transform: rotate(-4deg); margin-bottom: 26px; box-shadow: 1px 1px 0 var(--ink); }
h1 { font-size: 40px; line-height: 1.2; margin: 0 0 6px; font-weight: 700; letter-spacing: 0.2px; overflow-wrap: break-word; }
h1 span { background: linear-gradient(104deg, transparent 0.6%, var(--marker) 2.4%, var(--marker) 96%, transparent 98%); background-size: 100% 46%; background-position: 0 88%; background-repeat: no-repeat; padding: 0 4px; }
.subtitle { color: var(--muted); font-size: 21px; margin: 4px 0 30px; }
h2 { position: relative; display: inline-block; max-width: 100%; font-size: 28px; margin: 38px 0 10px; font-weight: 700; overflow-wrap: break-word; }
h2 .squiggle { position: absolute; left: -2px; right: -6px; bottom: -8px; width: calc(100% + 8px); height: 12px; }
h2 .squiggle path { fill: none; stroke: var(--blue); stroke-width: 2.4; stroke-linecap: round; }
p { margin: 10px 0; max-width: 46em; }
.note { color: var(--muted); font-size: 20px; margin-left: 1.2em; }
ul { list-style: none; padding: 0; margin: 12px 0; }
li { position: relative; padding-left: 1.3em; margin: 7px 0; max-width: 44em; }
li::before { content: ""; position: absolute; left: 0.25em; top: 0.68em; width: 7px; height: 7px; border-radius: 50%; background: var(--ink); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr)); gap: 18px; margin: 18px 0 8px; }
.stats.stats-med { grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); }
.stats.stats-wide { grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); }
.stat { position: relative; min-width: 0; padding: 16px 18px 14px; transform: rotate(var(--tilt)); }
.stat .box { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.stat .box path { fill: #fff; fill-opacity: 0.75; stroke: var(--ink); stroke-width: 1.7; vector-effect: non-scaling-stroke; }
.stat > div { position: relative; z-index: 1; min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
.stat-value { font-size: 34px; font-weight: 700; line-height: 1.12; margin-bottom: 4px; hyphens: auto; }
.stats.stats-med .stat-value { font-size: 25px; line-height: 1.18; }
.stats.stats-wide .stat-value { font-size: 22px; line-height: 1.22; }
.stat-label { font-size: 17px; font-weight: 600; line-height: 1.25; }
.stat-hint { font-size: 15px; line-height: 1.35; color: var(--muted); margin-top: 4px; }
.table-wrap { overflow-x: auto; margin: 16px 0; border: 1.8px solid var(--ink); border-radius: 14px 6px 12px 5px / 6px 12px 5px 14px; background: rgba(255,255,255,0.7); }
table { border-collapse: collapse; width: 100%; font-size: 17.5px; }
th { text-align: left; font-weight: 700; padding: 10px 14px; border-bottom: 1.8px solid var(--ink); white-space: nowrap; }
td { padding: 9px 14px; border-bottom: 1.4px dashed #cbc7bd; vertical-align: top; overflow-wrap: break-word; }
tr:last-child td { border-bottom: 0; }
td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.chart { margin: 20px 0 10px; }
.chart figcaption { font-size: 21px; font-weight: 700; margin-bottom: 4px; }
.chart-scroll { overflow-x: auto; }
.chart svg { display: block; max-width: none; }
.chart-h svg { max-width: 100%; height: auto; }
.chart text { font-family: var(--hand); fill: var(--ink); }
.chart .val { font-size: 15px; fill: var(--muted); }
.chart .lbl { font-size: 14px; fill: var(--muted); }
.chart .hot { fill: var(--ink); font-weight: 700; }
.tabs { margin: 18px 0; }
.tab-nav { display: flex; flex-wrap: wrap; gap: 18px; margin-bottom: 6px; }
.tab { font: inherit; font-size: 20px; color: var(--muted); background: none; border: 0; padding: 2px 2px 6px; cursor: pointer; border-bottom: 2.4px solid transparent; }
.tab[aria-selected="true"] { color: var(--ink); font-weight: 700; border-bottom-color: var(--blue); border-radius: 0 0 3px 6px; }
.tab:focus-visible { outline: 2px dashed var(--blue); outline-offset: 3px; }
.print-only { display: none; }
footer { margin-top: 54px; padding-top: 16px; border-top: 1.6px dashed #cbc7bd; color: var(--muted); font-size: 16px; }
footer h3 { font-size: 18px; margin: 0 0 6px; color: var(--ink); }
footer ol { margin: 0 0 14px; padding-left: 1.3em; list-style: decimal; }
footer li { padding-left: 0.2em; margin: 3px 0; }
footer li::before { display: none; }
.made { font-size: 14px; }
@media (max-width: 640px) { main { padding: 34px 20px 48px; } h1 { font-size: 32px; } body { font-size: 18px; } }
@media print {
  body { background-image: none; }
  main { padding: 0; }
  .tab-nav { display: none; }
  .panel[hidden] { display: block !important; }
  .print-only { display: block; }
  .tab-title { font-size: 22px; font-weight: 700; margin-top: 22px; }
  .chart-scroll, .table-wrap { overflow: visible; }
  h2, .stat, .chart, tr { break-inside: avoid; }
}`;

const TAB_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('.tab');if(!b)return;var g=b.getAttribute('data-tabs'),i=b.getAttribute('data-tab');document.querySelectorAll('.tab[data-tabs="'+g+'"]').forEach(function(x){x.setAttribute('aria-selected',String(x===b))});document.querySelectorAll('.panel[data-tabs="'+g+'"]').forEach(function(p){p.hidden=p.getAttribute('data-panel')!==i})});`;

/** The whole report as one page: no outside fonts, images or scripts, so it opens anywhere, offline. */
export function renderReportHtml(spec: ReportSpec, { createdAt }: { createdAt?: string } = {}): string {
  const seed = spec.title;
  const when = createdAt ? new Date(createdAt) : null;
  const dated = when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const body = spec.sections.map((s, i) => sectionHtml(s, `${seed}#${i}`)).join('\n');
  const sources = spec.sources.length ? `<h3>Where this came from</h3><ol>${spec.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:">
<title>${esc(spec.title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<div class="doodle" aria-hidden="true"></div>
<h1><span>${esc(spec.title)}</span></h1>
${spec.subtitle ? `<p class="subtitle">${esc(spec.subtitle)}</p>` : ''}
${body}
<footer>${sources}<div class="made">Made with Nimbus${dated ? ` · ${esc(dated)}` : ''}</div></footer>
</main>
<script>${TAB_SCRIPT}</script>
</body>
</html>
`;
}

/** The one line a bot ends with when a visual report would help but was not asked for. */
export const REPORT_OFFER = 'Want this as a visual report? Say "create report visualization".';

/**
 * Whether the user asked for a report: a report is the thing they want made ("create report",
 * "research X and write a report", "a report on our outreach", "make a visual report", "báo cáo"),
 * or they said yes to the offer. Every report is drawn in the sketch style and shared with Nimbus's
 * own link, never built as a website. Research, analysis and comparisons on their own get a plain
 * chat answer, and "report" as a verb ("report back", "report this bug") is not a report.
 */
const REPORT_MADE =
  /\b(?:create|make|write|build|generate|prepare|produce|draft|compile|do|give me|send me|get me|need|want|put together|turn (?:it|this|that|these|them|everything) into|as)\b[^.?!\n]{0,40}\breports?\b(?!\s+(?:back|it|this|that|them|to\b|a bug|an? (?:bug|issue|problem|error)))/;
const REPORT_FIRST = /^\s*(?:(?:a|an|the|my)\s+)?(?:\w+\s+){0,2}reports?\s+(?:on|about|of|for|covering)\b/;
export function wantsVisualReport(prompt: string, lastAssistant = ''): boolean {
  const p = String(prompt || '').toLowerCase();
  if (/\breport visuali[sz]ation\b|\bvisual(?:i[sz]ed)? report\b|\bvisuali[sz]e\b[^.?!\n]{0,40}\breport\b|\breport\b[^.?!\n]{0,40}\bvisuali[sz]e\b/.test(p)) return true;
  if (REPORT_MADE.test(p) || REPORT_FIRST.test(p)) return true;
  if (/báo cáo|အစီရင်ခံစာ/.test(p)) return true;
  const offered = String(lastAssistant || '').includes('create report visualization');
  return offered && /^\s*(?:y|yes|yeah|yep|yup|sure|ok|okay|please|do it|go ahead|create it|make it)\b/.test(p);
}

/** A report the user did not ask to see drawn, as plain chat text, so nothing in it is lost. */
export function reportAsText(spec: ReportSpec): string {
  const out: string[] = [`**${spec.title}**`];
  if (spec.subtitle) out.push(spec.subtitle);
  const walk = (sections: ReportSection[]): void => {
    for (const s of sections) {
      if (s.type === 'heading') out.push(`**${s.text}**`);
      else if (s.type === 'text' || s.type === 'note') out.push(s.text);
      else if (s.type === 'bullets') out.push(s.items.map((i) => `- ${i}`).join('\n'));
      else if (s.type === 'stats') out.push(s.items.map((i) => `- ${i.label}: ${i.value}${i.hint ? ` (${i.hint})` : ''}`).join('\n'));
      else if (s.type === 'bars') out.push([s.title ? `**${s.title}**` : '', ...s.items.map((i) => `- ${i.label}: ${i.value}${s.unit ? ` ${s.unit}` : ''}`)].filter(Boolean).join('\n'));
      else if (s.type === 'table') out.push([`| ${s.columns.join(' | ')} |`, `| ${s.columns.map(() => '---').join(' | ')} |`, ...s.rows.map((r) => `| ${r.join(' | ')} |`)].join('\n'));
      else if (s.type === 'tabs') for (const t of s.tabs) { out.push(`**${t.label}**`); walk(t.sections); }
    }
  };
  walk(spec.sections);
  if (spec.sources.length) out.push(`Sources: ${spec.sources.join('; ')}`);
  return out.join('\n\n');
}

/** Added to a turn where the user asked for a report, so the bot answers with the block. */
export const REPORT_TURN_NOTE =
  '(Nimbus: the user asked for a report. Do the research, then deliver it as one ```' + REPORT_FENCE + ' block at the end of your reply, after two or three lines with the main finding. Nimbus draws it and shares it. Do not build a website or HTML page, and do not deploy or publish anything.)';

/** What a bot is told about writing reports (see backend/antigravity-bot/persona.ts). */
export const REPORT_GUIDE = [
  'Reports: answer in chat by default, research and analysis included. When the user asks for a report in their own words (for example "create report", "research X and write a report", "a report on our sales", "make a visual report"), or says yes after you offered one, give two or three lines in chat (the main finding) and put the report in one block at the end of your reply.',
  'A report is always that block: Nimbus draws it as a hand-sketched page and shares it with its own private link. Never build a website, an HTML page, a slide deck or an app for a report, and never deploy or publish one anywhere (Netlify, Vercel, GitHub Pages, Cloudflare Pages, Surge, Firebase or any other host). If the user wants a public link, tell them to press Share on the report.',
  'When a report would really help but was not asked for, end with this one line and nothing more: ' + REPORT_OFFER,
  'The block:',
  '```' + REPORT_FENCE,
  '{"title": "...", "subtitle": "one line", "sources": ["where each fact or number came from"], "sections": [',
  ' {"type": "heading", "text": "..."}, {"type": "text", "text": "..."}, {"type": "bullets", "items": ["..."]}, {"type": "note", "text": "an aside"},',
  ' {"type": "stats", "items": [{"label": "Views", "value": "1,154", "hint": "86% from Facebook"}]},',
  ' {"type": "table", "columns": ["Platform", "Posts"], "rows": [["Facebook", "8"]]},',
  ' {"type": "bars", "title": "Views by post", "items": [{"label": "25 Nov", "value": 277}], "highlight": 0},',
  ' {"type": "tabs", "tabs": [{"label": "Facebook", "sections": [ ... ]}]}',
  ']}',
  '```',
  'The block must be valid JSON. Nimbus draws it as a hand-sketched page the user can open, save and share. Use only real data from tools, files and memory; a report with numbers must list its sources. Lead with the finding, keep each section short, and use bars for numbers over time or across things.',
  'Make it read like a sharp analyst wrote it, not a template: open with stats (2 to 6 headline numbers, each value short like "86%" or "$1,154", the why in its hint), then the sections that answer the question, then what to do next as bullets.',
  'Pick the form by the data: bars only for one number per thing (a label of 1 to 4 words like "25 Nov" or "Facebook", at most 15 bars, highlight the bar that matters); a table for several facts per thing or anything with words; bullets for causes, steps and actions; a note for one caveat. Never put a sentence in a bar label or a stat value: put it in a table, a bullet or the hint.',
  'Keep text tight: headings under 8 words, bullets one or two lines, tables up to 6 columns. Use tabs only for 2 to 6 parallel parts (platforms, months, teams).',
].join('\n');
