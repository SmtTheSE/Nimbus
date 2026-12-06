import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendWorkLog, workLogLine } from '../shared/work-log.ts';
import { buildPersonaPreamble, SPEED_RULES } from '../backend/antigravity-bot/persona.ts';

const DAY = new Date('2026-12-06T13:58:59Z');

test('one dated line per finished job; chat and short questions are not jobs', () => {
  assert.equal(
    workLogLine(DAY, 'send an intro email to haru38126@gmail.com about the launch', 'I sent the introduction email to haru38126@gmail.com. It went out from your Gmail.'),
    '- 2026-12-06: send an intro email to haru38126@gmail.com about the launch → I sent the introduction email to haru38126@gmail.com.',
  );
  assert.equal(workLogLine(DAY, 'what time is it in Tokyo?', 'It is 10 pm.'), null);
  assert.equal(workLogLine(DAY, 'thanks!', 'Any time.'), null);
  assert.equal(workLogLine(DAY, 'tidy my downloads folder please', ''), null);
  assert.match(workLogLine(DAY, `summarize ${'x '.repeat(80)}`, 'Done.') || '', /…/);
});

test('the line goes under "## Work log", made if missing, other sections kept, oldest dropped to fit', () => {
  const line = '- 2026-12-06: sent the invoice → Sent.';
  assert.equal(appendWorkLog('', line, 6000), `## Work log\n${line}\n`);
  assert.equal(appendWorkLog('## Preferences\n- Short answers', line, 6000), `## Preferences\n- Short answers\n\n## Work log\n${line}\n`);
  const mid = '## Work log\n- 2026-12-01: old → ok\n\n## Rules\n- Sign as Chris\n';
  assert.equal(appendWorkLog(mid, line, 6000), `## Work log\n- 2026-12-01: old → ok\n${line}\n\n## Rules\n- Sign as Chris\n`);
  assert.equal(appendWorkLog(appendWorkLog(mid, line, 6000), line, 6000), appendWorkLog(mid, line, 6000), 'the same line is not added twice');
  const long = `## Work log\n${Array.from({ length: 40 }, (_, i) => `- 2026-11-${String(i % 28 + 1).padStart(2, '0')}: job ${i} → done`).join('\n')}\n`;
  const out = appendWorkLog(long, line, 6000);
  assert.equal(out.split('\n').filter((l) => l.startsWith('- ')).length, 30);
  assert.ok(out.trimEnd().endsWith(line));
  const tight = appendWorkLog(long, line, 200);
  assert.ok(tight.length <= 200 && tight.includes(line));
  assert.equal(appendWorkLog('x'.repeat(300), line, 200), 'x'.repeat(300), 'a memory already over the limit is left alone');
});

test('the bot is told to be quick: no setup checks, one-command email, memory shown with its hash', () => {
  const p = buildPersonaPreamble({ memoryFile: '/m/nimbus.md', memory: '## Preferences\n- Short', memoryHash: 'abcdef0123456789', aboutMeFile: '/m/about-me.md', aboutMe: '', aboutMeHash: '0123456789abcdef' });
  for (const rule of SPEED_RULES) assert.ok(p.includes(rule));
  assert.match(p, /no --version/);
  assert.match(p, /Do not draft first and then send the draft/);
  assert.match(p, /version hash abcdef0123456789/);
  assert.match(p, /empty so far \(version hash 0123456789abcdef\)/);
  assert.match(p, /do not call os_memory_read/);
  assert.match(p, /Nimbus adds the dated Work log line/);
  assert.doesNotMatch(p, /a dated Work log \(one line per finished job\)/);
});

test('speed rules: foreground waits long enough, independent calls together, no plan mode for everyday jobs', () => {
  const all = SPEED_RULES.join('\n');
  assert.match(all, /WaitMsBeforeAsync 30000/);
  assert.match(all, /together in one step/);
  assert.match(all, /Do not use plan mode/);
});
