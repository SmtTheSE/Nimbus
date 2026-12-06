/**
 * Read-back evals: after a send or a calendar change, Nimbus looks it up where it should now be.
 * The lookups run through a fake runner, so these hold without Google, a Mac or Full Disk Access.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { planReadBacks, readBack, idFromOutput, type ReadBackDeps, type RunResult } from '../backend/antigravity-bot/read-back.ts';

const cmd = (step: number, CommandLine: string) => ({ name: 'run_command', step, args: { CommandLine } });
const ok = (step: number, output: string) => ({ step, status: 'done' as const, output, error: null });

interface Call {
  file: string;
  args: string[];
  env?: Record<string, string>;
}

function fakeDeps(answer: (c: Call) => RunResult, extra: Partial<ReadBackDeps> = {}): { deps: ReadBackDeps; calls: Call[] } {
  const calls: Call[] = [];
  const deps: ReadBackDeps = {
    run: async (file, args, _t, env) => {
      const c = { file, args, env };
      calls.push(c);
      return answer(c);
    },
    binDir: '/nonexistent/bin',
    sinceMs: Date.now() - 30_000,
    platform: 'darwin',
    home: '/Users/test',
    sleep: async () => {},
    ...extra,
  };
  return { deps, calls };
}

test('ids are taken from JSON first, then from "ID: ..." text', () => {
  assert.equal(idFromOutput('{"id": "18c2f0a1b2c3d4e5", "threadId": "x"}'), '18c2f0a1b2c3d4e5');
  assert.equal(idFromOutput('Message sent. ID: 18c2f0a1b2c3d4e5'), '18c2f0a1b2c3d4e5');
  assert.equal(idFromOutput('Event created: eventId=abc123def456'), 'abc123def456');
  assert.equal(idFromOutput('Sent.'), null);
});

test('plans: Gmail and Calendar by id with the same program and account; Messages by text; Mail by subject', () => {
  const plans = planReadBacks(
    [
      cmd(1, 'AGY_ACCOUNT=me@x.com /opt/ag/plugins/gmail/scripts/gmail mutate send --to b@x.com --subject "Re: lunch" --body "Friday works"'),
      cmd(3, 'gcalendar mutate create --summary "1:1 with Ann" --start 2026-12-04T10:00:00+07:00 --end 2026-12-04T10:30:00+07:00 --cal work@x.com --json'),
      cmd(5, `osascript -e 'tell application "Messages" to send "On my way \\"now\\"" to buddy "+15551234567"'`),
      cmd(7, `osascript -e 'tell application "Mail" to set m to make new outgoing message with properties {subject:"Invoice 42", content:"Attached", visible:false}' -e 'tell application "Mail" to send m'`),
      cmd(9, 'gmail search "is:unread"'),
    ],
    [ok(2, '{"id":"18c2f0a1b2c3d4e5","labelIds":["SENT"]}'), ok(4, 'Created event. ID: evt0123456789'), ok(6, ''), ok(8, ''), ok(10, '[]')],
  );
  assert.deepEqual(plans, [
    { type: 'gmail', what: 'the email', id: '18c2f0a1b2c3d4e5', subject: 'Re: lunch', via: { exe: '/opt/ag/plugins/gmail/scripts/gmail', env: { AGY_ACCOUNT: 'me@x.com' } } },
    { type: 'gcalendar', what: 'the calendar event', id: 'evt0123456789', cal: 'work@x.com', summary: '1:1 with Ann', via: { exe: null, env: {} } },
    { type: 'messages', what: 'the message', text: 'On my way "now"' },
    { type: 'mail_app', what: 'the email', subject: 'Invoice 42' },
  ]);
});

test('failed sends (quoted by the tool-answer check) and running ones (the inbox) get no lookup; an id-less one is blocked', () => {
  const plans = planReadBacks(
    [cmd(1, 'gmail mutate send --to a@x.com --subject S'), cmd(3, 'gmail mutate send --to a@x.com --subject S'), cmd(5, 'gmail mutate send --to a@x.com --subject S')],
    [{ step: 2, status: 'error', output: '', error: 'auth' }, { step: 4, status: 'running', output: '', error: null }, ok(6, 'Done.')],
  );
  assert.deepEqual(plans, [{ type: 'blocked', what: 'the email', reason: "the tool's answer has no message id to look it up by" }]);
});

test('a sent Gmail message that checks out raises nothing, and is looked up with the original program and account', async () => {
  const plans = planReadBacks(
    [cmd(1, 'AGY_ACCOUNT=me@x.com gmail mutate send --to b@x.com --subject "Re: lunch"')],
    [ok(2, '{"id":"18c2f0a1b2c3d4e5"}')],
  );
  const { deps, calls } = fakeDeps(() => ({ code: 0, stdout: JSON.stringify({ id: '18c2f0a1b2c3d4e5', labelIds: ['SENT'], payload: { headers: [{ name: 'Subject', value: 'Re: lunch' }] } }), stderr: '' }));
  assert.deepEqual(await readBack(plans, deps), []);
  assert.deepEqual(calls[0].args, ['readonly', 'get', '18c2f0a1b2c3d4e5', '--json']);
  assert.deepEqual(calls[0].env, { AGY_ACCOUNT: 'me@x.com' });
});

test('Gmail: missing, still a draft, or a different subject is reported', async () => {
  const plans = planReadBacks([cmd(1, 'gmail mutate send --to b@x.com --subject "Re: lunch"')], [ok(2, '{"id":"18c2f0a1b2c3d4e5"}')]);
  const missing = fakeDeps(() => ({ code: 1, stdout: '', stderr: 'googleapi: Error 404: Requested entity was not found.' }));
  assert.match((await readBack(plans, missing.deps))[0], /the email is not in Gmail/);
  const draft = fakeDeps(() => ({ code: 0, stdout: '{"labelIds":["DRAFT"],"subject":"Re: lunch"}', stderr: '' }));
  assert.match((await readBack(plans, draft.deps))[0], /still a draft/);
  const other = fakeDeps(() => ({ code: 0, stdout: '{"labelIds":["SENT"],"subject":"Lunch plans"}', stderr: '' }));
  assert.match((await readBack(plans, other.deps))[0], /subject "Lunch plans", not "Re: lunch"/);
  // Nimbus's own process not signed in: Gmail's "Sent: ID=…" stands, the note goes to the log only
  const signedOut = fakeDeps(() => ({ code: 1, stdout: 'Authentication Status: Not logged in', stderr: '' }));
  const notes: string[] = [];
  assert.deepEqual(await readBack(plans, { ...signedOut.deps, onUnchecked: (n) => notes.push(n) }), []);
  assert.match(notes[0], /could not be read back from Gmail: Authentication Status: Not logged in/);
});

test('Calendar: the event must exist, not be cancelled, and carry the asked-for title', async () => {
  const plans = planReadBacks(
    [cmd(1, 'gcalendar mutate create --summary "1:1 with Ann" --start 2026-12-04T10:00:00+07:00 --end 2026-12-04T10:30:00+07:00')],
    [ok(2, '{"id":"evt0123456789","htmlLink":"https://calendar.google.com/x"}')],
  );
  const good = fakeDeps(() => ({ code: 0, stdout: '{"id":"evt0123456789","status":"confirmed","summary":"1:1 with Ann"}', stderr: '' }));
  assert.deepEqual(await readBack(plans, good.deps), []);
  assert.deepEqual(good.calls[0].args, ['readonly', 'get', 'evt0123456789', '--cal', 'primary', '--json']);
  const gone = fakeDeps(() => ({ code: 1, stdout: '', stderr: 'Error 404: Not Found' }));
  assert.match((await readBack(plans, gone.deps))[0], /the calendar event is not in the calendar/);
  const cancelled = fakeDeps(() => ({ code: 0, stdout: '{"status":"cancelled","summary":"1:1 with Ann"}', stderr: '' }));
  assert.match((await readBack(plans, cancelled.deps))[0], /cancelled/);
  const renamed = fakeDeps(() => ({ code: 0, stdout: '{"status":"confirmed","summary":"1:1"}', stderr: '' }));
  assert.match((await readBack(plans, renamed.deps))[0], /titled "1:1", not "1:1 with Ann"/);
});

test('Messages: found in history with no error is fine; an error, nothing found, or no disk access is reported', async () => {
  const plans = planReadBacks([cmd(1, `osascript -e 'tell application "Messages" to send "On my way" to buddy "+15551234567"'`)], [ok(2, '')]);
  const sent = fakeDeps(() => ({ code: 0, stdout: '0\n', stderr: '' }));
  assert.deepEqual(await readBack(plans, sent.deps), []);
  assert.equal(sent.calls[0].file, 'sqlite3');
  assert.match(sent.calls[0].args.at(-1)!, /is_from_me = 1 AND date > \d+/);
  assert.match(sent.calls[0].args.at(-1)!, /'On my way'/);
  const failed = fakeDeps(() => ({ code: 0, stdout: '22\n', stderr: '' }));
  assert.match((await readBack(plans, failed.deps))[0], /failed to send: Messages shows a delivery error \(code 22\)/);
  const none = fakeDeps(() => ({ code: 0, stdout: '', stderr: '' }));
  assert.match((await readBack(plans, none.deps))[0], /is not in Messages/);
  assert.equal(none.calls.length, 3, 'retries while Messages catches up');
  const noAccess = fakeDeps(() => ({ code: 1, stdout: '', stderr: 'Error: unable to open database "chat.db": authorization denied' }));
  const notes: string[] = [];
  assert.deepEqual(await readBack(plans, { ...noAccess.deps, onUnchecked: (n) => notes.push(n) }), []);
  assert.match(notes[0], /needs Full Disk Access/);
});

test('Messages text with a quote cannot break out of the SQL string', async () => {
  const plans = planReadBacks([cmd(1, `osascript -e 'tell application "Messages" to send "it''s 5' OR 1=1 --" to buddy "x"'`)], [ok(2, '')]);
  const { deps, calls } = fakeDeps(() => ({ code: 0, stdout: '0', stderr: '' }));
  await readBack(plans, deps);
  const q = calls[0]?.args.at(-1) ?? '';
  // every single quote inside the literal is doubled, so the query keeps exactly its own structure
  assert.doesNotMatch(q.replace(/'(?:[^']|'')*'/g, "''"), /OR 1=1/);
});

test('Apple Mail: the subject must show up in the Sent mailbox', async () => {
  const plans = planReadBacks(
    [cmd(1, `osascript -e 'tell application "Mail" to set m to make new outgoing message with properties {subject:"Invoice 42"}' -e 'tell application "Mail" to send m'`)],
    [ok(2, '')],
  );
  const found = fakeDeps(() => ({ code: 0, stdout: 'Weekly notes, Invoice 42\n', stderr: '' }));
  assert.deepEqual(await readBack(plans, found.deps), []);
  const missing = fakeDeps(() => ({ code: 0, stdout: 'Weekly notes\n', stderr: '' }));
  assert.match((await readBack(plans, missing.deps))[0], /not in Mail's Sent mailbox/);
});

test('off macOS, Messages and Mail are logged as not checked, never passed and never a warning', async () => {
  const plans = planReadBacks([cmd(1, `osascript -e 'tell application "Messages" to send "hi" to buddy "x"'`)], [ok(2, '')]);
  const { deps, calls } = fakeDeps(() => ({ code: 0, stdout: '', stderr: '' }), { platform: 'win32' });
  const notes: string[] = [];
  assert.deepEqual(await readBack(plans, { ...deps, onUnchecked: (n) => notes.push(n) }), []);
  assert.deepEqual(notes, ['the message could not be checked: Messages and Mail are only read back on macOS']);
  assert.equal(calls.length, 0);
});

test("Antigravity's transcript quotes every argument; sends are still recognized and step summaries read clean", async () => {
  const { normalizeToolArgs } = await import('../backend/antigravity-bot/ls-client.ts');
  const args = normalizeToolArgs({
    CommandLine: '"gmail mutate send --to \\"nthu5599@gmail.com\\" --subject \\"Hello from Nimbus\\" --md --body-file \\"/tmp/intro.md\\""',
    WaitMsBeforeAsync: '10000',
    toolSummary: '"Send introduction email"',
  });
  assert.equal(args.CommandLine, 'gmail mutate send --to "nthu5599@gmail.com" --subject "Hello from Nimbus" --md --body-file "/tmp/intro.md"');
  assert.equal(args.toolSummary, 'Send introduction email');
  assert.equal(args.WaitMsBeforeAsync, '10000');
  const plans = planReadBacks([{ step: 1, name: 'run_command', args }], [ok(2, 'Command exited with code 0.\n\nCommand output:\nSent: ID=1a24bb65dade70f3 Thread=1a24bb65dade70f3')]);
  assert.deepEqual(plans, [{ type: 'gmail', what: 'the email', id: '1a24bb65dade70f3', subject: 'Hello from Nimbus', via: { exe: null, env: {} } }]);
  const mcp = normalizeToolArgs({ ToolName: '"os_fs_read"', Arguments: '{"filePath":"/x/report.pdf"}' });
  assert.deepEqual(mcp, { ToolName: 'os_fs_read', Arguments: { filePath: '/x/report.pdf' } });
  assert.deepEqual(normalizeToolArgs('{"CommandLine":"ls"}'), { CommandLine: 'ls' });
  assert.deepEqual(normalizeToolArgs(null), {});
  assert.equal(normalizeToolArgs({ content: '"quoted on purpose" and more' }).content, '"quoted on purpose" and more');
});
