import type { ReportSection } from './report.ts';

/**
 * The repair layer between a bot's report block and the strict checker in report.ts.
 *
 * Models write report data the way they write prose: a bar chart called "chart", a label that is a
 * whole sentence, "1,200 USD" for a number, a table whose rows are objects, a block cut off halfway.
 * One slip used to cost the whole report. Here every slip that has an obvious meaning is read the way
 * the bot meant it, and anything that cannot be drawn as a picture is kept as text, so a report is
 * never lost over its form. Nothing is invented: repairs only rename, trim, re-shape or move what the
 * bot wrote. Numbers without sources are drawn with a plain warning instead of being shown as fact.
 *
 * Pure: no fs, no Electron.
 */

/** Shown as the only source of a report whose numbers came with none. */
export const NO_SOURCES_NOTE = 'Not given: the bot did not say where these numbers came from, so check them before relying on them.';

const LIMITS = {
  title: 120,
  subtitle: 300,
  heading: 200,
  text: 4000,
  bullet: 600,
  statLabel: 80,
  statValue: 40,
  statHint: 120,
  column: 80,
  cell: 400,
  barLabel: 60,
  barTitle: 120,
  unit: 20,
  tabLabel: 40,
  source: 300,
  sections: 60,
  items: 40,
  stats: 12,
  rows: 200,
  columns: 12,
  tabs: 8,
  sources: 30,
};

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);

/** Text cut to `max` characters at a word boundary, ending in an ellipsis. */
export function clip(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space >= max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

/** Long body text keeps its paragraphs. */
function clipBlock(text: string, max: number): string {
  const s = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  return s.length <= max ? s : clip(s, max);
}

/** The first of `keys` that holds something. */
function pick(o: Raw, keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return undefined;
}

/** Anything a model might put where text belongs, as text ('' when there is none). */
function toText(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(toText).filter(Boolean).join(', ');
  if (isObj(v)) {
    const label = toText(pick(v, ['label', 'name', 'title', 'key', 'heading']));
    const body = toText(pick(v, ['text', 'value', 'content', 'description', 'detail', 'body', 'url']));
    if (label && body && label !== body) return `${label}: ${body}`;
    return label || body || Object.values(v).map(toText).filter(Boolean).join(', ');
  }
  return '';
}

/** A number from 1200, "1,200", "$1.2k", "45%", "3.4M", "1 200 views"; undefined when there is none. */
export function toNumber(v: unknown): { value: number; percent: boolean } | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? { value: v, percent: false } : undefined;
  if (typeof v !== 'string') return undefined;
  const m = /^[^\d+\-.]{0,4}([-+]?\d[\d,\s]*(?:\.\d+)?|[-+]?\.\d+)\s*([kKmMbB](?![a-z])|%)?/.exec(v.trim().replace(/[  ]/g, ' '));
  if (!m) return undefined;
  let value = Number(m[1].replace(/[,\s]/g, ''));
  if (!Number.isFinite(value)) return undefined;
  const suffix = m[2]?.toLowerCase();
  if (suffix === 'k') value *= 1e3;
  else if (suffix === 'm') value *= 1e6;
  else if (suffix === 'b') value *= 1e9;
  return { value, percent: suffix === '%' };
}

const TYPE_ALIASES: Record<string, ReportSection['type'] | 'drop'> = {
  heading: 'heading', header: 'heading', title: 'heading', subheading: 'heading', subtitle: 'heading', section: 'heading', h1: 'heading', h2: 'heading', h3: 'heading',
  text: 'text', paragraph: 'text', p: 'text', markdown: 'text', md: 'text', body: 'text', summary: 'text', content: 'text', prose: 'text', description: 'text', code: 'text',
  note: 'note', callout: 'note', aside: 'note', tip: 'note', warning: 'note', caution: 'note', info: 'note', quote: 'note', blockquote: 'note', insight: 'note', takeaway: 'note',
  bullets: 'bullets', bullet: 'bullets', list: 'bullets', bulletlist: 'bullets', ul: 'bullets', ol: 'bullets', numbered: 'bullets', checklist: 'bullets', steps: 'bullets', points: 'bullets', keypoints: 'bullets',
  stats: 'stats', stat: 'stats', kpi: 'stats', kpis: 'stats', metric: 'stats', metrics: 'stats', numbers: 'stats', cards: 'stats', scorecard: 'stats', highlights: 'stats',
  table: 'table', grid: 'table', datatable: 'table', spreadsheet: 'table', comparison: 'table', matrix: 'table',
  bars: 'bars', bar: 'bars', barchart: 'bars', chart: 'bars', graph: 'bars', histogram: 'bars', columnchart: 'bars', column: 'bars', linechart: 'bars', line: 'bars', piechart: 'bars', pie: 'bars', donut: 'bars', plot: 'bars',
  tabs: 'tabs', tab: 'tabs', tabbed: 'tabs', tabgroup: 'tabs',
  divider: 'drop', separator: 'drop', spacer: 'drop', hr: 'drop', break: 'drop', pagebreak: 'drop',
};

/** The section type a block means: its own word for it, or what its fields look like. */
function sectionType(o: Raw): ReportSection['type'] | 'drop' | undefined {
  const word = String(o.type ?? o.kind ?? o.component ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (word && TYPE_ALIASES[word]) return TYPE_ALIASES[word];
  if (Array.isArray(o.tabs)) return 'tabs';
  if (o.columns !== undefined || o.headers !== undefined || o.rows !== undefined) return 'table';
  if (Array.isArray(o.labels) && Array.isArray(o.values)) return 'bars';
  const items = pick(o, ['items', 'data', 'points', 'values', 'bars', 'metrics', 'stats']);
  if (Array.isArray(items) && items.length) {
    if (items.every((x) => !isObj(x))) return 'bullets';
    const numeric = items.every((x) => isObj(x) && toNumber(pick(x, ['value', 'count', 'y', 'amount', 'total'])) !== undefined);
    return numeric && items.length > 6 ? 'bars' : 'stats';
  }
  if (pick(o, ['text', 'content', 'body', 'value', 'markdown']) !== undefined) return 'text';
  return undefined;
}

/** Everything readable in a block, for a section that can only be kept as text. */
function anyText(o: unknown): string {
  if (isObj(o)) {
    return Object.entries(o)
      .filter(([k]) => k !== 'type' && k !== 'kind')
      .map(([, v]) => (Array.isArray(v) ? v.map(toText).filter(Boolean).join('\n') : toText(v)))
      .filter(Boolean)
      .join('\n');
  }
  return toText(o);
}

function asList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null || v === '') return [];
  if (typeof v === 'string') return v.split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  return [v];
}

const more = (n: number, what: string): Raw => ({ type: 'note', text: `…and ${n} more ${what} not shown.` });
const titleHeading = (o: Raw): Raw[] => {
  const title = toText(o.title);
  return title ? [{ type: 'heading', text: clip(title, LIMITS.heading) }] : [];
};

function heading(o: Raw): Raw[] {
  const text = toText(pick(o, ['text', 'title', 'content', 'label', 'value']));
  return text ? [{ type: 'heading', text: clip(text, LIMITS.heading) }] : [];
}

function textSection(o: Raw, type: 'text' | 'note'): Raw[] {
  const v = pick(o, ['text', 'content', 'body', 'markdown', 'value', 'description', 'items']);
  let text = Array.isArray(v) ? v.map(toText).filter(Boolean).join('\n\n') : toText(v);
  if (!text) text = anyText({ ...o, title: undefined });
  if (type === 'note') text = text.replace(/^\(([\s\S]*)\)$/, '$1');
  const title = toText(o.title);
  const out: Raw[] = [];
  if (title && title !== text) out.push({ type: 'heading', text: clip(title, LIMITS.heading) });
  if (text) out.push({ type, text: clipBlock(text, LIMITS.text) });
  return out;
}

function bullets(o: Raw): Raw[] {
  const items = asList(pick(o, ['items', 'points', 'bullets', 'list', 'content', 'text', 'values', 'steps']))
    .map((x) => clip(toText(x), LIMITS.bullet))
    .filter(Boolean);
  const out = titleHeading(o);
  if (!items.length) return out;
  out.push({ type: 'bullets', items: items.slice(0, LIMITS.items) });
  if (items.length > LIMITS.items) out.push(more(items.length - LIMITS.items, 'points'));
  return out;
}

function stats(o: Raw): Raw[] {
  const source = pick(o, ['items', 'stats', 'metrics', 'data', 'values', 'cards']);
  // {"Views": 1154, "Posts": 8}
  const raw = isObj(source) ? Object.entries(source).map(([label, value]) => ({ label, value })) : asList(source);
  const items = raw
    .map((x) => {
      if (!isObj(x)) return null;
      const label = toText(pick(x, ['label', 'name', 'title', 'metric', 'key', 'kpi']));
      const value = toText(pick(x, ['value', 'count', 'amount', 'total', 'number', 'stat', 'figure']));
      if (!label || !value) return null;
      const hint = toText(pick(x, ['hint', 'note', 'detail', 'change', 'delta', 'trend', 'description', 'context', 'subtitle']));
      // A "value" that is a sentence keeps its whole text as the hint under a short value
      if (value.length > LIMITS.statValue) return { label: clip(label, LIMITS.statLabel), value: clip(value, LIMITS.statValue), hint: clip(hint || value, LIMITS.statHint) };
      return { label: clip(label, LIMITS.statLabel), value, ...(hint ? { hint: clip(hint, LIMITS.statHint) } : {}) };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const out = titleHeading(o);
  // More cards than fit one grid: several grids
  for (let i = 0; i < items.length; i += LIMITS.stats) out.push({ type: 'stats', items: items.slice(i, i + LIMITS.stats) });
  return out;
}

function table(o: Raw): Raw[] {
  let rows = asList(pick(o, ['rows', 'data', 'items', 'body', 'values']));
  let columns = asList(pick(o, ['columns', 'headers', 'header', 'cols', 'fields'])).map((c) => toText(isObj(c) ? pick(c, ['label', 'title', 'name', 'key']) : c));
  // Rows written as objects: their keys are the columns
  if (rows.length && rows.every(isObj)) {
    const keys = columns.length ? columns : [...new Set(rows.flatMap((r) => Object.keys(r as Raw)))];
    rows = rows.map((r) => keys.map((k) => (r as Raw)[k]));
    columns = keys;
  }
  rows = rows.map((r) => (Array.isArray(r) ? r : [r]));
  // No header given: the first row is the header when it is all words
  if (!columns.length && rows.length > 1 && (rows[0] as unknown[]).every((c) => typeof c === 'string' && toNumber(c) === undefined)) columns = (rows.shift() as unknown[]).map(toText);
  // The header sets the width; with no header, the widest row does
  const width = Math.min(LIMITS.columns, columns.length || Math.max(...rows.map((r) => (r as unknown[]).length), 1));
  columns = Array.from({ length: width }, (_, i) => clip(columns[i] || (i === 0 ? 'Item' : `Column ${i + 1}`), LIMITS.column));
  const cells = rows
    .map((r) => {
      const row = (r as unknown[]).map(toText);
      // Extra cells join the last column instead of being lost; short rows are padded
      const fitted = row.length > width ? [...row.slice(0, width - 1), row.slice(width - 1).filter(Boolean).join(' · ')] : [...row, ...Array<string>(width - row.length).fill('')];
      return fitted.map((c) => clip(c, LIMITS.cell));
    })
    .filter((r) => r.some(Boolean));
  const out = titleHeading(o);
  if (!cells.length) return out;
  out.push({ type: 'table', columns, rows: cells.slice(0, LIMITS.rows) });
  if (cells.length > LIMITS.rows) out.push(more(cells.length - LIMITS.rows, 'rows'));
  return out;
}

function bars(o: Raw): Raw[] {
  const source = pick(o, ['items', 'data', 'bars', 'values', 'points', 'series']);
  let raw: unknown[];
  if (Array.isArray(o.labels) && Array.isArray(o.values)) raw = (o.labels as unknown[]).map((label, i) => ({ label, value: (o.values as unknown[])[i] }));
  else if (isObj(source)) raw = Object.entries(source).map(([label, value]) => ({ label, value })); // {"Mon": 3, "Tue": 5}
  else raw = asList(source);
  // [["Mon", 3], ["Tue", 5]]
  raw = raw.map((x) => (Array.isArray(x) && x.length >= 2 ? { label: x[0], value: x[1] } : x));
  let percent = false;
  let highlight: number | undefined;
  const items: { label: string; value: number }[] = [];
  for (const x of raw) {
    if (!isObj(x)) continue;
    const label = toText(pick(x, ['label', 'name', 'x', 'category', 'key', 'period', 'date', 'month', 'title']));
    const n = toNumber(pick(x, ['value', 'count', 'y', 'amount', 'total', 'number', 'views', 'score']));
    if (!label || !n) continue;
    percent ||= n.percent;
    if (x.highlight === true || x.highlighted === true) highlight = items.length;
    items.push({ label, value: n.value });
  }
  const title = toText(pick(o, ['title', 'caption', 'label']));
  const unit = toText(o.unit) || (percent ? '%' : '');
  const asTable = () => table({ title, columns: ['Item', unit || 'Value'], rows: items.map((i) => [i.label, String(i.value)]) });
  if (!items.length) return title ? [{ type: 'heading', text: clip(title, LIMITS.heading) }] : [];
  // Bars cannot go below zero: a chart with losses is kept exactly, as a table
  if (items.some((i) => i.value < 0)) return asTable();
  const kept = items.slice(0, LIMITS.items);
  if (highlight === undefined && typeof o.highlight === 'number' && Number.isInteger(o.highlight)) highlight = o.highlight;
  if (highlight === undefined && typeof o.highlight === 'string') {
    const at = kept.findIndex((i) => i.label.toLowerCase() === String(o.highlight).toLowerCase());
    if (at >= 0) highlight = at;
  }
  if (highlight !== undefined && (highlight < 0 || highlight >= kept.length)) highlight = undefined;
  const section: Raw = { type: 'bars', items: kept.map((i) => ({ label: clip(i.label, LIMITS.barLabel), value: i.value })) };
  if (title) section.title = clip(title, LIMITS.barTitle);
  if (unit) section.unit = clip(unit, LIMITS.unit);
  if (highlight !== undefined) section.highlight = highlight;
  // A chart whose labels had to be cut, or that had too many bars, keeps every word and number in a table under it
  if (items.some((i) => i.label.length > LIMITS.barLabel) || items.length > kept.length) return [section, ...asTable().filter((s) => s.type !== 'heading')];
  return [section];
}

function tabs(o: Raw, depth: number): Raw[] {
  const all = asList(o.tabs)
    .filter(isObj)
    .map((t, i) => {
      const content = pick(t, ['sections', 'content', 'blocks', 'items', 'body']);
      const sections = repairSections(Array.isArray(content) ? content : content === undefined ? [] : [content], depth + 1);
      return { label: clip(toText(pick(t, ['label', 'title', 'name'])) || `Part ${i + 1}`, LIMITS.tabLabel), sections };
    })
    .filter((t) => t.sections.length);
  // Tabs inside tabs, or a lone tab: a heading per tab reads the same
  if (depth > 0 || all.length < 2) return all.flatMap((t) => [{ type: 'heading', text: t.label }, ...t.sections]);
  const out: Raw[] = [{ type: 'tabs', tabs: all.slice(0, LIMITS.tabs).map((t) => ({ ...t, sections: t.sections.slice(0, LIMITS.sections) })) }];
  for (const t of all.slice(LIMITS.tabs)) out.push({ type: 'heading', text: t.label }, ...t.sections);
  return out;
}

function repairSection(raw: unknown, depth: number): Raw[] {
  if (typeof raw === 'string' || typeof raw === 'number') {
    const text = String(raw).trim();
    return text ? [{ type: 'text', text: clipBlock(text, LIMITS.text) }] : [];
  }
  if (Array.isArray(raw)) return repairSections(raw, depth);
  if (!isObj(raw)) return [];
  const type = sectionType(raw);
  switch (type) {
    case 'drop':
      return [];
    case 'heading':
      return heading(raw);
    case 'text':
    case 'note':
      return textSection(raw, type);
    case 'bullets':
      return bullets(raw);
    case 'stats':
      return stats(raw);
    case 'table':
      return table(raw);
    case 'bars':
      return bars(raw);
    case 'tabs':
      return tabs(raw, depth);
    default: {
      // A block of an unknown kind keeps its words
      const text = anyText(raw);
      return text ? [{ type: 'text', text: clipBlock(text, LIMITS.text) }] : [];
    }
  }
}

function repairSections(raw: unknown[], depth: number): Raw[] {
  return raw.flatMap((s) => repairSection(s, depth));
}

function hasNumbers(sections: Raw[]): boolean {
  return sections.some((s) => s.type === 'stats' || s.type === 'table' || s.type === 'bars' || (s.type === 'tabs' && (s.tabs as { sections: Raw[] }[]).some((t) => hasNumbers(t.sections))));
}

/**
 * A bot's report data put in the shape report.ts accepts, reading each slip the way the bot meant it.
 * The result passes parseReportSpec whenever the bot wrote anything at all.
 */
export function repairReportSpec(raw: unknown): Raw {
  // A bare list of sections, or a report wrapped in {"report": {...}}
  const o: Raw = Array.isArray(raw) ? { sections: raw } : isObj(raw) ? raw : { sections: [toText(raw)] };
  if (isObj(o.report) && !o.sections) return repairReportSpec({ ...o.report, title: (o.report as Raw).title ?? o.title });
  const content = pick(o, ['sections', 'content', 'blocks', 'body', 'items']);
  let sections = repairSections(Array.isArray(content) ? content : content === undefined ? [] : [content], 0);
  const title = clip(toText(pick(o, ['title', 'name', 'heading', 'topic'])) || 'Report', LIMITS.title);
  const subtitle = toText(pick(o, ['subtitle', 'summary', 'description', 'tagline', 'lede']));
  if (!sections.length) sections = [{ type: 'text', text: subtitle || 'This report came back empty.' }];
  if (sections.length > LIMITS.sections) sections = [...sections.slice(0, LIMITS.sections - 1), more(sections.length - LIMITS.sections + 1, 'sections')];
  let sources = asList(pick(o, ['sources', 'source', 'references', 'refs', 'citations', 'dataSources', 'data_sources']))
    .map((s) => clip(toText(s), LIMITS.source))
    .filter(Boolean)
    .slice(0, LIMITS.sources);
  if (hasNumbers(sections) && !sources.length) sources = [NO_SOURCES_NOTE];
  return { title, ...(subtitle ? { subtitle: clip(subtitle, LIMITS.subtitle) } : {}), sources, sections };
}

/**
 * JSON as models write it: trailing commas, comments, raw line breaks inside strings, smart quotes,
 * text before or after the object, or a block cut off before its last brackets.
 */
export function parseLooseJson(body: string): unknown {
  const text = body.replace(/^﻿/, '').trim();
  try {
    return JSON.parse(text);
  } catch {
    // mended below
  }
  const start = text.search(/[{[]/);
  if (start < 0) throw new SyntaxError('The report data was not valid JSON.');
  const from = text.slice(start);
  for (const t of [from, from.replace(/[“”„‟]/g, '"')]) {
    try {
      return JSON.parse(mendJson(t));
    } catch {
      // try the next way
    }
  }
  throw new SyntaxError('The report data was not valid JSON.');
}

/** One pass that tracks strings, so commas, comments and brackets inside text are left alone. */
function mendJson(src: string): string {
  let out = '';
  const stack: string[] = [];
  let inString = false;
  let closed = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (ch === '\\') {
        out += ch + (src[i + 1] ?? '');
        i++;
      } else if (ch === '"') {
        inString = false;
        out += ch;
      } else if (ch === '\n') out += '\\n';
      else if (ch === '\t') out += '\\t';
      else if (ch !== '\r') out += ch;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && src[i + 1] === '/') {
      while (i + 1 < src.length && src[i + 1] !== '\n') i++;
    } else if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? '}' : ']');
      out += ch;
    } else if (ch === '}' || ch === ']') {
      out = out.replace(/,\s*$/, '');
      if (stack[stack.length - 1] === ch) stack.pop();
      out += ch;
      // Text after the outermost value closes (a sentence after the JSON) is dropped
      if (!stack.length) {
        closed = true;
        break;
      }
    } else {
      out += ch;
    }
  }
  if (!closed) {
    // Cut off: close the open string, drop a dangling key, then close every bracket
    if (inString) out += '"';
    out = out.replace(/,\s*"[^"]*"\s*:?\s*$/, '').replace(/:\s*$/, ': null').replace(/,\s*$/, '');
    while (stack.length) out = out.replace(/,\s*$/, '') + stack.pop();
  }
  return out;
}
