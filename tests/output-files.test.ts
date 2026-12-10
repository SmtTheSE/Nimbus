import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canOpen, isLocalPath, isResultType, pathsIn, stripFileTags, taggedFiles, wantsScreenshot } from '../shared/output-files.ts';
import { collectOutputFiles } from '../backend/output-files.ts';
import { byteRange, readTextStart } from '../backend/file-preview.ts';
import { plainReply } from '../shared/plain-reply.ts';

const tag = (p: string) => `<nimbus-file>${p}</nimbus-file>`;

test('file tags are read, and never shown, also half-streamed', () => {
  const reply = `Here's the chart.\n\n${tag('/Users/a/My chart.png')}\n${tag('C:\\Users\\a\\b.xlsx')}`;
  assert.deepEqual(taggedFiles(reply), ['/Users/a/My chart.png', 'C:\\Users\\a\\b.xlsx']);
  assert.equal(plainReply(reply), "Here's the chart.");
  const whole = `Done.\n${tag('/Users/a/b.png')}`;
  for (let n = 'Done.\n'.length; n <= whole.length; n++) assert.equal(stripFileTags(whole.slice(0, n)).trim(), 'Done.', whole.slice(0, n));
  for (const other of ['a < b', '<b>bold</b>', 'if (a <n) x', '<note>hi</note>']) assert.equal(stripFileTags(other), other);
});

test('paths are found with spaces, in links, in JSON and on Windows', () => {
  assert.deepEqual(pathsIn('Saved to /Users/a/My Report.pdf, done.'), ['/Users/a/My Report.pdf']);
  assert.deepEqual(pathsIn('[x](file:///Users/a/My%20Notes.md)').includes('/Users/a/My Notes.md'), true);
  assert.deepEqual(pathsIn(JSON.stringify({ filePath: 'C:\\Users\\a\\b c.png' })), ['C:\\Users\\a\\b c.png']);
  assert.deepEqual(pathsIn('see https://example.com/Users/a/x.png and https://x.com/home/a.png'), []);
  assert.equal(isLocalPath('\\\\evil\\share\\a.png'), false, 'a network path is never looked at');
  assert.equal(isLocalPath('//evil/share/a.png'), false);
});

test('only a request for the picture itself counts as wanting a screenshot', () => {
  for (const p of ['take a screenshot', 'Screenshot my screen please', 'take a picture of my screen', '/screen']) assert.equal(wantsScreenshot(p), 'one', p);
  assert.equal(wantsScreenshot('send me screenshots of each page'), 'all');
  for (const p of ['open Spotify', 'what is on the screen?', '[Attached files: /tmp/Screenshot 1.png]\nfix this']) assert.equal(wantsScreenshot(p), null, p);
});

test('programs are never opened, and code is not mistaken for a result', () => {
  for (const f of ['a.app', 'a.command', 'a.sh', 'a.exe', 'a.bat', 'a.lnk', 'a.js', 'a.dmg', 'a.py', 'a']) assert.equal(canOpen(f), false, f);
  for (const f of ['a.pdf', 'a.PNG', 'a.docx', 'a.mp4', 'a.csv']) assert.equal(canOpen(f), true, f);
  assert.equal(isResultType('x.ts'), false);
  assert.equal(isResultType('x.csv'), true);
});

function sandbox() {
  // Under the project, not the temp folder: the rules for temporary files are tested apart
  const root = fs.mkdtempSync(path.join(import.meta.dirname, 'fixtures', 'out-'));
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir);
  const write = (rel: string, body = 'x', ageMs = 0) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    if (ageMs) fs.utimesSync(file, new Date(Date.now() - ageMs), new Date(Date.now() - ageMs));
    return file;
  };
  return { root, dataDir, write, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('what the bot lists, mentions and makes is shown; what it only read is not', () => {
  const s = sandbox();
  try {
    const sinceMs = Date.now() - 1000;
    const tagged = s.write('My photo.png', 'x', 60_000);
    const mentioned = s.write('notes.weird', 'x', 60_000);
    const wrote = s.write('src/app.py');
    const madeByShell = s.write('sales.xlsx');
    const read = s.write('old.pdf', 'x', 60_000);
    s.write('src/helper.ts');
    const files = collectOutputFiles({
      reply: `Done, see \`${mentioned}\`.\n${tag(tagged)}\n${tag('/nowhere/gone.png')}`,
      dataDir: s.dataDir,
      tempDirs: [],
      sinceMs,
      calls: [
        { name: 'call_mcp_tool', args: { ServerName: 'nimbus-os-control', ToolName: 'os_fs_write', Arguments: { filePath: wrote, content: 'x' } } },
        { name: 'run_command', args: { CommandLine: `python3 make.py --out "${madeByShell}" && touch ${path.join(s.root, 'src/helper.ts')}` } },
        { name: 'read_file', args: { Path: read } },
      ],
      results: [],
    });
    assert.deepEqual(files.map((f) => f.name), ['My photo.png', 'notes.weird', 'app.py', 'sales.xlsx']);
    assert.equal(files[0].path, tagged);
    assert.equal(files[0].size, 1);
  } finally {
    s.done();
  }
});

test('a screenshot the user asked for is shown and kept; one the bot took to work is not', () => {
  const s = sandbox();
  const tmp = path.join(os.tmpdir(), 'nimbus-screenshots');
  fs.mkdirSync(tmp, { recursive: true });
  const shot = path.join(tmp, `nimbus-screen-test-${process.pid}.png`);
  try {
    const sinceMs = Date.now() - 1000;
    fs.writeFileSync(shot, 'png');
    const work = { reply: 'Here it is.', dataDir: s.dataDir, sinceMs, results: [JSON.stringify({ status: 'captured', filePath: shot })] };
    assert.deepEqual(collectOutputFiles({ ...work, prompt: 'open Spotify and play ERA' }), []);
    const [file, ...rest] = collectOutputFiles({ ...work, prompt: 'take a screenshot' });
    assert.equal(rest.length, 0);
    assert.equal(path.dirname(file.path!), path.join(fs.realpathSync(s.dataDir), 'outputs'));
    fs.rmSync(shot);
    assert.equal(fs.readFileSync(file.path!, 'utf8'), 'png', 'still there once the temporary one is gone');
  } finally {
    fs.rmSync(shot, { force: true });
    s.done();
  }
});

test('pictures Antigravity generated show; its planning notes do not', () => {
  const s = sandbox();
  try {
    const sinceMs = Date.now() - 1000;
    for (const n of ['cat.png', 'task.md', 'implementation_plan.md', 'cat.png.metadata.json', '.hidden.png']) s.write(`brain/${n}`);
    s.write('brain/earlier.png', 'x', 60_000);
    const files = collectOutputFiles({ reply: 'Made it.', dataDir: s.dataDir, sinceMs, brainDir: path.join(s.root, 'brain') });
    assert.deepEqual(files.map((f) => f.name), ['cat.png']);
  } finally {
    s.done();
  }
});

test('players can seek, and a binary file is not shown as text', async () => {
  assert.equal(byteRange(null, 10), null);
  assert.deepEqual(byteRange('bytes=2-5', 10), { start: 2, end: 5 });
  assert.deepEqual(byteRange('bytes=2-', 10), { start: 2, end: 9 });
  assert.deepEqual(byteRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.equal(byteRange('bytes=20-', 10), 'invalid');
  const s = sandbox();
  try {
    assert.equal((await readTextStart(s.write('a.txt', 'héllo'))).text, 'héllo');
    assert.equal((await readTextStart(s.write('b.txt', 'a\0b'))).text, undefined);
    assert.equal((await readTextStart(s.write('c.txt', 'x'.repeat(70_000)))).truncated, true);
  } finally {
    s.done();
  }
});
