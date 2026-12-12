import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractReports, parseReportSpec, renderReportHtml, reportLink, REPORT_GUIDE, ReportError, REPORT_OFFER, REPORT_TURN_NOTE, wantsVisualReport } from '../shared/report.ts';
import { ReportStore } from '../backend/reports.ts';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';

const SPEC = {
  title: 'Outreach report',
  subtitle: 'Four weeks of posts',
  sources: ['Posts sheet, exported 3 Dec'],
  sections: [
    { type: 'heading', text: 'What worked' },
    { type: 'bullets', items: ['Facebook brings the reach'] },
    { type: 'note', text: 'TikTok is not launched yet' },
    { type: 'stats', items: [{ label: 'Views', value: 1154, hint: '86% from Facebook' }] },
    { type: 'table', columns: ['Platform', 'Posts'], rows: [['Facebook', 8], ['X', '9']] },
    { type: 'tabs', tabs: [{ label: 'Facebook', sections: [{ type: 'bars', title: 'Views', items: [{ label: '25 Nov · Records', value: '277' }, { label: '28 Nov', value: 86 }], highlight: 0 }] }] },
  ],
};

const block = (spec: unknown) => '```nimbus-report\n' + JSON.stringify(spec) + '\n```';

test('a good report is checked and kept, numbers as text become text', () => {
  const spec = parseReportSpec(SPEC);
  assert.equal(spec.title, 'Outreach report');
  const stats = spec.sections[3] as { items: { value: string }[] };
  assert.equal(stats.items[0].value, '1154');
  const tabs = spec.sections[5] as { tabs: { sections: { items: { value: number }[] }[] }[] };
  assert.equal(tabs.tabs[0].sections[0].items[0].value, 277, 'a bar value written as text is read as a number');
});

test('a report with numbers must say where they came from', () => {
  assert.throws(() => parseReportSpec({ ...SPEC, sources: [] }), /numbers but no sources/);
  // Words only need no source
  assert.doesNotThrow(() => parseReportSpec({ title: 'Ideas', sections: [{ type: 'bullets', items: ['Try a referral offer'] }] }));
});

test('broken reports are refused with a plain reason', () => {
  const bad = (sections: unknown[], msg: RegExp) => assert.throws(() => parseReportSpec({ title: 'X', sources: ['s'], sections }), (e: unknown) => e instanceof ReportError && msg.test((e as Error).message));
  bad([{ type: 'chart' }], /unknown type "chart"/);
  bad([{ type: 'table', columns: ['A', 'B'], rows: [['1']] }], /row 1 has 1 cells; the table has 2 columns/);
  bad([{ type: 'bars', items: [{ label: 'a', value: -1 }] }], /value must be a number of 0 or more/);
  bad([{ type: 'bars', items: [{ label: 'a', value: 1 }], highlight: 3 }], /highlight/);
  bad([{ type: 'tabs', tabs: [{ label: 'a', sections: [{ type: 'tabs', tabs: [] }] }] }], /tabs cannot sit inside tabs/);
  bad([], /at least one item/);
  assert.throws(() => parseReportSpec({ sections: [{ type: 'text', text: 'x' }] }), /The title is missing/);
});

test('report blocks come out of the reply; a broken one is named, not dropped silently', () => {
  const reply = `Facebook brings 86% of views.\n\n${block(SPEC)}\n\n${'```nimbus-report\n{not json\n```'}`;
  const { text, reports, errors } = extractReports(reply);
  assert.equal(text, 'Facebook brings 86% of views.');
  assert.equal(reports.length, 1);
  assert.deepEqual(errors, ['The report data was not valid JSON.']);
  assert.deepEqual(extractReports('No report here.'), { text: 'No report here.', reports: [], errors: [] });
});

test('the page is the sketch style, self-contained, and safe with any text', () => {
  const html = renderReportHtml(parseReportSpec({ ...SPEC, title: 'Q4 <script>alert(1)</script>' }), { createdAt: '2026-12-04T10:00:00Z' });
  assert.ok(!html.includes('<script>alert(1)'), 'text is escaped');
  assert.match(html, /Q4 &lt;script&gt;/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /(src|href)="https?:/, 'no outside files: it opens offline');
  assert.match(html, /--hand: "Nimbus Hand"/);
  assert.equal((html.match(/@font-face \{ font-family: "Nimbus Hand";[^}]*src: url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}\)/g) || []).length, 2, 'the handwriting font travels inside the page, so every device draws it the same');
  assert.match(html, /font-src data:/, 'the page lets its own font load, and nothing else');
  assert.ok(Buffer.byteLength(html) < 400_000, 'the font keeps a page well under the 1 MB share limit');
  assert.match(html, /radial-gradient\(var\(--dot\)/, 'dotted paper');
  assert.match(html, /Where this came from/);
  assert.match(html, /4 December 2026/);
  assert.match(html, /<tspan[^>]*>25 Nov<\/tspan><tspan[^>]*>Records<\/tspan>/, 'long labels split into two lines');
  assert.equal(html, renderReportHtml(parseReportSpec({ ...SPEC, title: 'Q4 <script>alert(1)</script>' }), { createdAt: '2026-12-04T10:00:00Z' }), 'same report, same drawing');
});

test('stored reports: a reply becomes a link; ids cannot leave the reports folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-reports-'));
  const store = new ReportStore(dir);
  const { text, reports } = store.publishFromReply(`Here it is.\n\n${block(SPEC)}`, { projectId: 'p1', threadId: 't1' });
  assert.equal(reports.length, 1);
  const r = reports[0];
  assert.match(r.id, /^rep_[a-z0-9]{12}$/);
  assert.equal(text, `Here it is.\n\n${reportLink(r.id, 'Outreach report')}`);
  assert.equal(store.get(r.id)?.threadId, 't1');
  assert.match(store.html(r.id) || '', /<h1><span>Outreach report<\/span><\/h1>/);
  assert.deepEqual(store.list().map((x) => x.id), [r.id]);
  assert.equal(store.get('../../etc/passwd'), null);
  assert.equal(store.htmlPath('rep_../../x'), null);
  assert.equal(store.remove(r.id), true);
  assert.equal(store.get(r.id), null);
  assert.equal(store.publishFromReply('plain reply').text, 'plain reply');
  // Numbers with no sources are still drawn, with a warning where the sources go
  const unsourced = store.publishFromReply('```nimbus-report\n{"title":"x","sections":[{"type":"bars","items":[{"label":"a","value":1}]}]}\n```');
  assert.equal(unsourced.reports.length, 1);
  assert.match(store.html(unsourced.reports[0].id) || '', /did not say where these numbers came from/);
});

test('every bot is told to always deliver research and reports as a drawn report', () => {
  const persona = buildPersonaPreamble({ botName: 'Deal', platform: 'darwin' });
  assert.ok(persona.includes(REPORT_GUIDE));
  assert.match(REPORT_GUIDE, /answer in chat by default/);
  assert.ok(REPORT_GUIDE.includes(REPORT_OFFER));
});

test('report links open inside Nimbus', () => {
  assert.equal(reportLink('rep_abc', 'Q4 [draft]'), '[Open report: Q4 draft](nimbus://report/rep_abc)');
});

test('a trailing comma (a common model slip) does not lose the report', () => {
  const { reports, errors } = extractReports('```nimbus-report\n{"title": "Ideas", "sections": [{"type": "bullets", "items": ["a", "b",]},]}\n```');
  assert.deepEqual(errors, []);
  assert.equal(reports.length, 1);
});

test('stat cards adapt grid width, font size and wrapping for long text values', () => {
  const renderStats = (values: string[]) =>
    renderReportHtml(
      parseReportSpec({
        title: 'Stats test',
        sources: ['Measured'],
        sections: [{ type: 'stats', items: values.map((v, i) => ({ label: `Metric ${i + 1}`, value: v })) }],
      }),
    );

  const shortHtml = renderStats(['5', '1,154', '86%']);
  assert.match(shortHtml, /<div class="stats">/);
  assert.match(shortHtml, /\.stat \{[^}]*min-width: 0;/);
  assert.match(shortHtml, /\.stat > div \{[^}]*overflow-wrap: anywhere;/);

  const medHtml = renderStats(['5', '4 agents', '50 / 300hr']);
  assert.match(medHtml, /<div class="stats stats-med">/);

  const longHtml = renderStats(['Cloud vs. Local', 'Auto vs. Checkpointed', 'AI vs. Deterministic']);
  assert.match(longHtml, /<div class="stats stats-wide">/);
});

test('a report is drawn whenever the user asks for a report, or says yes to the offer', () => {
  assert.equal(wantsVisualReport('create report visualization of last month sales'), true);
  assert.equal(wantsVisualReport('Make a visual report for the team'), true);
  assert.equal(wantsVisualReport('can you visualize this as a report?'), true);
  assert.equal(wantsVisualReport('research the best flights to Bangkok'), false);
  assert.equal(wantsVisualReport('compare these three laptops'), false);
  assert.equal(wantsVisualReport('write a report on our outreach'), true);
  assert.equal(wantsVisualReport('research and find myanmar-vietnam food delivery on web and create report'), true);
  assert.equal(wantsVisualReport('create report'), true);
  assert.equal(wantsVisualReport('I need a quick report about our Facebook reach'), true);
  assert.equal(wantsVisualReport('Report on last week sales please'), true);
  assert.equal(wantsVisualReport('turn this into a report'), true);
  assert.equal(wantsVisualReport('tạo báo cáo doanh số tuần này'), true);
  // "report" as a verb, or a report that already exists, is not a request for one
  assert.equal(wantsVisualReport('report back when the upload is done'), false);
  assert.equal(wantsVisualReport('can you report this bug to the team'), false);
  assert.equal(wantsVisualReport('did the report arrive?'), false);
  assert.equal(wantsVisualReport('what did the reporter say'), false);
  assert.equal(wantsVisualReport('yes', `Done. ${REPORT_OFFER}`), true);
  assert.equal(wantsVisualReport('yes please', 'Should I send the email?'), false);
  assert.equal(wantsVisualReport('no thanks', `Done. ${REPORT_OFFER}`), false);
});

test('a report nobody asked for stays in chat as text, with one offer, and nothing is stored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-reports-'));
  const store = new ReportStore(dir);
  const { text, reports } = store.publishFromReply(`Facebook brings the reach.\n\n${block(SPEC)}`, { threadId: 't1', asked: false });
  assert.equal(reports.length, 0);
  assert.deepEqual(store.list(), []);
  assert.ok(!text.includes('nimbus-report'));
  assert.match(text, /^Facebook brings the reach\./);
  assert.match(text, /\*\*Outreach report\*\*/);
  assert.match(text, /- Views: 1154 \(86% from Facebook\)/);
  assert.match(text, /\| Platform \| Posts \|/);
  assert.match(text, /- 25 Nov · Records: 277/);
  assert.match(text, /Sources: Posts sheet, exported 3 Dec/);
  assert.ok(text.endsWith(REPORT_OFFER));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a report is never a website: bots are told not to build or deploy one, and Nimbus shares it', () => {
  assert.match(REPORT_GUIDE, /Never build a website, an HTML page/);
  assert.match(REPORT_GUIDE, /Netlify, Vercel, GitHub Pages, Cloudflare Pages/);
  assert.match(REPORT_GUIDE, /press Share on the report/);
  assert.ok(REPORT_TURN_NOTE.includes('```nimbus-report'));
  assert.match(REPORT_TURN_NOTE, /do not deploy or publish anything/);
});
