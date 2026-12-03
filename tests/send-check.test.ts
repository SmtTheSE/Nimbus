import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUnconfirmedSends, flagUnconfirmedSends, sendKindOf } from '../backend/antigravity-bot/write-check.ts';

const cmd = (step: number, line: string) => ({ step, name: 'run_command', args: { CommandLine: line } });
const done = (step: number, output: string) => ({ step, status: 'done' as const, output, error: null });

test('outward actions are recognised; everything else is not', () => {
  assert.equal(sendKindOf(cmd(1, 'gcalendar mutate create --title "Sync" --start 2026-12-04T10:00'))?.kind, 'event');
  assert.equal(sendKindOf(cmd(1, '/x/gmail mutate send --to a@b.com --body "hi"'))?.kind, 'mail');
  assert.equal(sendKindOf(cmd(1, `osascript -e 'tell application "Messages" to send "hi" to buddy "Ann"'`))?.kind, 'message');
  assert.equal(sendKindOf({ name: 'mcp_tool', args: { ServerName: 'gmail-mcp', ToolName: 'send_message' } })?.kind, 'mail');
  assert.equal(sendKindOf(cmd(1, 'gmail search "is:unread"')), null);
  assert.equal(sendKindOf(cmd(1, 'gcalendar list --days 2')), null);
});

test('a calendar create or mail send is confirmed by the id in the tool\'s answer', () => {
  const calls = [cmd(3, 'gcalendar mutate create --title Sync'), cmd(5, 'gmail mutate send --to a@b.com')];
  const ok = [done(4, '{"id":"evt_9f2","htmlLink":"https://calendar.google.com/x"}'), done(6, '{"id":"18c2","threadId":"18c2"}')];
  assert.deepEqual(findUnconfirmedSends('Booked and sent.', calls, ok), []);
  const bare = [done(4, ''), done(6, '{"id":"18c2"}')];
  assert.match(findUnconfirmedSends('Booked and sent.', calls, bare)[0], /calendar event was not confirmed: the tool's answer has no event id/);
});

test('a failed send is reported with the tool\'s own error', () => {
  const problems = findUnconfirmedSends('Sent.', [cmd(2, 'gmail mutate send --to a@b.com')], [{ step: 3, status: 'error', output: '', error: 'invalid recipient' }]);
  assert.match(problems[0], /the email did not go through: invalid recipient/);
});

test('results pair with their own calls, so a read\'s output never confirms a send', () => {
  const calls = [cmd(1, 'gmail search "from:ann"'), cmd(3, 'gmail mutate send --to ann@b.com')];
  const results = [done(2, '{"id":"m1","snippet":"..."}'), done(4, 'permission check failed')];
  const problems = findUnconfirmedSends('Replied to Ann.', calls, results);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /the email was not confirmed/);
});

test('Messages report nothing on success: a clean exit is enough, an error is not', () => {
  const line = `osascript -e 'tell application "Messages" to send "on my way" to buddy "Ann"'`;
  assert.deepEqual(findUnconfirmedSends('Texted Ann.', [cmd(1, line)], [done(2, '')]), []);
  assert.match(findUnconfirmedSends('Texted Ann.', [cmd(1, line)], [done(2, 'execution error: Messages got an error')])[0], /may not have been sent/);
});

test('a send still running is left to the inbox, not flagged', () => {
  assert.deepEqual(findUnconfirmedSends('Sending now.', [cmd(1, 'gmail mutate send --to a@b.com')], [{ step: 2, status: 'running', output: '', error: null }]), []);
});

test('"I sent it" with no tool at all in the turn is flagged; plain talk is not', () => {
  assert.match(flagUnconfirmedSends("Done, I've sent the email to Bob.", [], []), /Not confirmed:\n- the reply says something was sent or scheduled, but no tool ran/);
  assert.equal(flagUnconfirmedSends('Want me to send it to Bob?', [], []).includes('Not confirmed'), false);
  assert.equal(flagUnconfirmedSends('Here is a draft for Bob.', [], []), 'Here is a draft for Bob.');
  assert.equal(flagUnconfirmedSends('Your sync is scheduled for 3pm tomorrow.', [], []).includes('Not confirmed'), false, 'stating a fact is not a claim of doing it');
  assert.match(flagUnconfirmedSends('The invite has been sent to the team.', [], []), /Not confirmed/);
});
