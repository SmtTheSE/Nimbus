import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { parseCsv, viewFile } from '../backend/file-view.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-view-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A real zip on disk, every entry compressed. */
function zip(name: string, parts: Record<string, string>): string {
  const files: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [n, text] of Object.entries(parts)) {
    const raw = Buffer.from(text);
    const packed = zlib.deflateRawSync(raw);
    const title = Buffer.from(n);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(at, 42);
    files.push(local, title, packed);
    list.push(entry, title);
    at += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.concat([...files, directory, end]));
  return file;
}
const put = (name: string, data: string | Buffer) => {
  fs.writeFileSync(path.join(dir, name), data);
  return path.join(dir, name);
};

test('csv rows keep quoted commas, quotes and line breaks', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n'), [['a', 'b'], ['x, y', 'say "hi"\nthere']]);
  assert.deepEqual(parseCsv('a;b\n1,5;2'), [['a', 'b'], ['1,5', '2']]);
});

test('a Word document reads as headings, lists and tables', async () => {
  const p = (text: string, pr = '') => `<w:p><w:pPr>${pr}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const file = zip('a.docx', { 'word/document.xml': `<w:document><w:body>${p('Plan', '<w:pStyle w:val="Heading1"/>')}${p('Tom &amp; Ann')}${p('One', '<w:numPr><w:numId w:val="1"/></w:numPr>')}<w:tbl><w:tr><w:tc>${p('A')}</w:tc><w:tc>${p('B')}</w:tc></w:tr></w:tbl></w:body></w:document>` });
  assert.deepEqual(await viewFile(file), { type: 'doc', blocks: [{ t: 'h', level: 1, text: 'Plan' }, { t: 'p', text: 'Tom & Ann' }, { t: 'li', text: 'One' }, { t: 'table', rows: [['A', 'B']] }] });
});

test('a spreadsheet shows its sheets, with dates as dates', async () => {
  const file = zip('a.xlsx', {
    'xl/workbook.xml': '<workbook><sheets><sheet name="Costs" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Rent</t></si></sst>',
    'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" s="1" t="n"><v>46357</v></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(await viewFile(file), { type: 'sheets', sheets: [{ name: 'Costs', rows: [['Rent', '', '2026-12-01']], truncated: false }] });
});

test('slides, archives and folders open too', async () => {
  const deck = zip('a.pptx', {
    'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="r1"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml': '<p:sld><p:sp><p:nvPr><p:ph type="title"/></p:nvPr><a:p><a:r><a:t>Hello</a:t></a:r></a:p></p:sp></p:sld>',
  });
  assert.deepEqual(await viewFile(deck), { type: 'doc', blocks: [{ t: 'slide', text: 'Slide 1' }, { t: 'h', level: 2, text: 'Hello' }] });
  const pack = await viewFile(zip('a.zip', { 'x/y.txt': 'hi', '__MACOSX/z': '' }));
  assert.deepEqual(pack, { type: 'list', entries: [{ name: 'x/y.txt', size: 2 }], total: 1 });
  fs.mkdirSync(path.join(dir, 'sub'));
  const folder = await viewFile(dir);
  assert.ok(folder.type === 'list' && folder.entries[0].name === 'sub/');
});

test('broken, empty and unreadable files say so instead of failing', async () => {
  for (const f of [put('bad.docx', 'not a zip'), put('empty.csv', ''), put('b.bin', Buffer.from([0, 1, 2])), path.join(dir, 'gone.pdf')]) assert.equal((await viewFile(f)).type, 'none', f);
  const odd = put('odd.docx', '<!--'.repeat(1000));
  assert.equal((await viewFile(odd)).type, 'none');
});
