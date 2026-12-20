import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUnconfirmedSends, flagUnconfirmedSends, sendKindOf } from '../backend/antigravity-bot/write-check.ts';
import { withoutUncheckedNote } from '../shared/old-notes.ts';
import { planReadBacks, readBack } from '../backend/antigravity-bot/read-back.ts';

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

test('reading the help page of a tool is not a change to check', () => {
  assert.equal(sendKindOf(cmd(1, 'gcalendar mutate update --help')), null);
  assert.equal(sendKindOf(cmd(1, '"gmail mutate send --help"')), null);
  assert.equal(sendKindOf(cmd(1, 'gmail mutate send --to a@b.com --body "try --help first"'))?.kind, 'mail');
});

test('an event that was changed is looked up by the id in the command when the answer was cut off', () => {
  const plans = planReadBacks([cmd(1, 'gcalendar mutate update elrsaojr81357nf3 --attendee a@b.com --json')], [done(2, '{ "attendees": [ { "em')]);
  assert.equal(plans[0].type === 'gcalendar' && plans[0].id, 'elrsaojr81357nf3');
});

test('an old "could not be checked" warning is not shown; one about something wrong is', () => {
  const note = (line: string) => `Invited both.\n\n⚠️ Not confirmed:\n• ${line}\nCheck it before you count on it.`;
  assert.equal(withoutUncheckedNote(note('the calendar event could not be checked: no id')), 'Invited both.');
  assert.match(withoutUncheckedNote(note('the email is not in Gmail')), /not in Gmail/);
});

test('a send with no id is not passed: it is blocked from read-back and reported as not checked', async () => {
  const calls = [cmd(3, 'gcalendar mutate create --summary Sync'), cmd(5, 'gmail mutate send --to a@b.com')];
  // "Message sent." alone used to count as confirmation; with nothing to look up it is now "could not be checked"
  const bare = [done(4, 'Event created.'), done(6, 'Message sent.')];
  assert.deepEqual(findUnconfirmedSends('Booked and sent.', calls, bare), [], 'no tool error to quote');
  const problems = await readBack(planReadBacks(calls, bare), { run: async () => assert.fail('nothing to run'), binDir: '/x', sinceMs: 0 });
  assert.deepEqual(problems, [
    "the calendar event could not be checked: the tool's answer has no event id to look it up by",
    "the email could not be checked: the tool's answer has no message id to look it up by",
  ]);
});

test('sends Nimbus cannot look up are logged as not checked, never as fine, and do not warn the user', async () => {
  const calls = [
    cmd(1, `osascript -e 'tell application "Microsoft Outlook" to send (make new outgoing message with properties {subject:"Hi"})'`),
    cmd(3, `osascript -e 'tell application "Messages" to send theText to buddy "Ann"'`),
    { step: 5, name: 'mcp_tool', args: { ServerName: 'outlook-mcp', ToolName: 'send_mail' } },
  ];
  const results = [done(2, ''), done(4, ''), done(6, '{"id":"AAMkAD123456"}')];
  const notes: string[] = [];
  const problems = await readBack(planReadBacks(calls, results), { run: async () => assert.fail('nothing to run'), binDir: '/x', sinceMs: 0, platform: 'darwin', onUnchecked: (n) => notes.push(n) });
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, [
    'the email could not be checked: Outlook sends are not read back yet',
    'the message could not be checked: Nimbus could not tell from the script what text was sent',
    'the message could not be checked: Nimbus can only look up Gmail messages',
  ]);
});

test('a failed send is reported with the tool\'s own error', () => {
  const problems = findUnconfirmedSends('Sent.', [cmd(2, 'gmail mutate send --to a@b.com')], [{ step: 3, status: 'error', output: '', error: 'invalid recipient' }]);
  assert.match(problems[0], /the email did not go through: invalid recipient/);
});

test('results pair with their own calls, so a read\'s id never stands in for a send', () => {
  const calls = [cmd(1, 'gmail search "from:ann"'), cmd(3, 'gmail mutate send --to ann@b.com')];
  const results = [done(2, '{"id":"m1","snippet":"..."}'), done(4, 'permission check failed')];
  assert.deepEqual(planReadBacks(calls, results), [
    { type: 'blocked', what: 'the email', reason: "the tool's answer has no message id to look it up by" },
  ]);
});

test('Messages report nothing on success: a clean exit raises no tool error (the read-back decides), an error does', () => {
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

test("a send with no id in the tool's answer still warns: that is a real doubt, not Nimbus being unable to look", async () => {
  const problems = await readBack(planReadBacks([cmd(1, 'gmail mutate send --to a@b.com --subject Hi')], [done(2, 'ok')]), { run: async () => assert.fail('nothing to run'), binDir: '/x', sinceMs: 0, platform: 'darwin' });
  assert.deepEqual(problems, ["the email could not be checked: the tool's answer has no message id to look it up by"]);
});
