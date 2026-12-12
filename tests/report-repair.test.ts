import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractReports, parseReportSpec, renderReportHtml, reportFromBlock, type ReportSection } from '../shared/report.ts';
import { clip, NO_SOURCES_NOTE, parseLooseJson, repairReportSpec, toNumber } from '../shared/report-repair.ts';

const block = (body: string) => '```nimbus-report\n' + body + '\n```';
const kinds = (sections: ReportSection[]) => sections.map((s) => s.type);

test('the Burma Shop report: a bar label longer than 60 characters no longer loses the report', () => {
  const longLabel = 'Request leaves out required carrier fields from the Viettel Post order spec';
  const spec = {
    title: 'Viettel Post create shipment failure',
    sources: ['Bruno collection', 'Viettel Post order spec'],
    sections: [
      { type: 'heading', text: 'Root causes' },
      { type: 'text', text: 'Eight causes found.' },
      { type: 'bars', title: 'Impact by cause', items: [{ label: longLabel, value: 9 }, { label: 'Warehouse ID zero', value: 6 }] },
    ],
  };
  const { reports, errors, text } = extractReports(`Shipments fail for three reasons.\n\n${block(JSON.stringify(spec))}`);
  assert.deepEqual(errors, []);
  assert.equal(text, 'Shipments fail for three reasons.');
  const r = reports[0];
  const bars = r.sections.find((s) => s.type === 'bars') as Extract<ReportSection, { type: 'bars' }>;
  assert.ok(bars.items[0].label.length <= 60 && bars.items[0].label.endsWith('…'), 'the label is cut at a word, with an ellipsis');
  const tbl = r.sections.find((s) => s.type === 'table') as Extract<ReportSection, { type: 'table' }>;
  assert.equal(tbl.rows[0][0], longLabel, 'the whole label is kept in a table under the chart');
  const html = renderReportHtml(r, { createdAt: '2026-12-12T10:00:00Z' });
  assert.match(html, /chart-h/, 'long labels turn the chart on its side so they read straight');
  const chart = html.slice(html.indexOf('<figure class="chart'), html.indexOf('</figure>'));
  assert.doesNotMatch(chart, /rotate\(/, 'no tilted labels');
  assert.match(chart, /<title>Request leaves out required carrier fields/, 'hovering a bar shows its whole label');
});

test('what models call things is read the way they meant it', () => {
  const r = reportFromBlock(
    JSON.stringify({
      name: 'Sales',
      references: 'Orders sheet',
      content: [
        { type: 'paragraph', content: 'Sales rose.' },
        { type: 'kpi', metrics: { Revenue: '$12,400', Orders: 312 } },
        { type: 'bar_chart', labels: ['Mon', 'Tue'], values: ['1.2k', '900'] },
        { type: 'list', points: ['Restock', { title: 'Ads', text: 'cut TikTok spend' }] },
        { type: 'callout', text: '(Prices changed on Tuesday)' },
        { type: 'divider' },
        { type: 'data_table', rows: [{ Product: 'Tea', Units: 40 }, { Product: 'Rice', Units: 12, Note: 'low' }] },
      ],
    })
  );
  assert.equal(r.title, 'Sales');
  assert.deepEqual(r.sources, ['Orders sheet']);
  assert.deepEqual(kinds(r.sections), ['text', 'stats', 'bars', 'bullets', 'note', 'table']);
  const bars = r.sections[2] as Extract<ReportSection, { type: 'bars' }>;
  assert.deepEqual(bars.items.map((i) => i.value), [1200, 900]);
  assert.deepEqual((r.sections[3] as { items: string[] }).items, ['Restock', 'Ads: cut TikTok spend']);
  assert.equal((r.sections[4] as { text: string }).text, 'Prices changed on Tuesday');
  const table = r.sections[5] as Extract<ReportSection, { type: 'table' }>;
  assert.deepEqual(table.columns, ['Product', 'Units', 'Note']);
  assert.deepEqual(table.rows, [['Tea', '40', ''], ['Rice', '12', 'low']]);
});

test('shapes that cannot be drawn as asked are kept another way, never dropped', () => {
  const r = reportFromBlock(
    JSON.stringify({
      title: 'P&L',
      sources: ['Ledger'],
      sections: [
        { type: 'bars', items: [{ label: 'Jan', value: 5 }, { label: 'Feb', value: -3 }] },
        { type: 'table', columns: ['A', 'B'], rows: [['1'], ['2', '3', '4']] },
        { type: 'tabs', tabs: [{ label: 'Only', sections: [{ type: 'tabs', tabs: [{ label: 'Inner', sections: ['deep text'] }] }] }] },
        { type: 'sparkline', caption: 'Weekly trend', series: 'up 4%' },
        { type: 'stats', items: Array.from({ length: 15 }, (_, i) => ({ label: `M${i}`, value: i })) },
      ],
    })
  );
  assert.deepEqual(kinds(r.sections), ['table', 'table', 'heading', 'heading', 'text', 'text', 'stats', 'stats']);
  assert.deepEqual((r.sections[0] as { rows: string[][] }).rows, [['Jan', '5'], ['Feb', '-3']], 'a chart with a negative becomes a table, exactly');
  assert.deepEqual((r.sections[1] as { rows: string[][] }).rows, [['1', ''], ['2', '3 · 4']], 'short rows are padded, extra cells join the last column');
  assert.match((r.sections[5] as { text: string }).text, /Weekly trend[\s\S]*up 4%/);
  assert.equal((r.sections[6] as { items: unknown[] }).items.length + (r.sections[7] as { items: unknown[] }).items.length, 15, 'too many cards become two grids');
});

test('numbers without sources are drawn with a plain warning, not shown as fact', () => {
  const r = reportFromBlock('{"title": "x", "sections": [{"type": "stats", "items": [{"label": "Views", "value": 10}]}]}');
  assert.deepEqual(r.sources, [NO_SOURCES_NOTE]);
  const words = reportFromBlock('{"title": "Ideas", "sections": [{"type": "bullets", "items": ["a"]}]}');
  assert.deepEqual(words.sources, [], 'words alone need no source');
});

test('JSON as models write it: comments, raw line breaks, smart quotes, extra text, a cut-off block', () => {
  assert.deepEqual(parseLooseJson('{"a": 1, // count\n "b": [1, 2,],}'), { a: 1, b: [1, 2] });
  assert.deepEqual(parseLooseJson('{"t": "line one\nline two"}'), { t: 'line one\nline two' });
  assert.deepEqual(parseLooseJson('{“t”: “x”}'), { t: 'x' });
  assert.deepEqual(parseLooseJson('Here is the report:\n{"t": "x"}\nHope it helps!'), { t: 'x' });
  assert.deepEqual(parseLooseJson('{"t": "x", "s": [{"type": "text", "text": "half'), { t: 'x', s: [{ type: 'text', text: 'half' }] });
  assert.deepEqual(parseLooseJson('{"t": "x", "s": [1, 2], "u":'), { t: 'x', s: [1, 2] });
  assert.throws(() => parseLooseJson('not json at all'), SyntaxError);

  // A reply cut off before the closing fence still gives its report
  const { reports, errors } = extractReports('Done.\n\n```nimbus-report\n{"title": "Cut", "sections": [{"type": "text", "text": "Everything up to here"}');
  assert.deepEqual(errors, []);
  assert.equal(reports[0].title, 'Cut');
});

test('anything at all in the block gives a report that passes the strict check', () => {
  const odd: unknown[] = [[], {}, 'just words', 42, [{ type: 'text', text: 'x' }], { report: { title: 'Wrapped', sections: ['a'] } }, { sections: [null, 7, [], { type: 'mystery' }] }];
  for (const raw of odd) assert.doesNotThrow(() => parseReportSpec(repairReportSpec(raw)), JSON.stringify(raw));
  assert.equal(reportFromBlock('{"report": {"title": "Wrapped", "sections": ["a"]}}').title, 'Wrapped');
});

test('helpers: numbers in words, and cuts at a word', () => {
  assert.deepEqual(toNumber('$1.2k'), { value: 1200, percent: false });
  assert.deepEqual(toNumber('45%'), { value: 45, percent: true });
  assert.deepEqual(toNumber('1,200 views'), { value: 1200, percent: false });
  assert.deepEqual(toNumber('-3.5'), { value: -3.5, percent: false });
  assert.equal(toNumber('n/a'), undefined);
  assert.equal(clip('one two three four', 12), 'one two…');
  assert.equal(clip('short', 12), 'short');
});
