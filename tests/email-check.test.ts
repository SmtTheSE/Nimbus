import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_MODES } from '../mcp-server/permissions.mjs';
import { emailOf, emailsInLine, holdSend, noteSent, sendProblems, SEND_CHECK_FILE, SEND_CHECK_MS } from '../mcp-server/send-check.mjs';
import { hookVerdict } from '../backend/antigravity-bot/approvals.ts';

const mail = (line: string) => emailsInLine(line)[0];
const wrong = (line: string) => sendProblems(mail(line));
const GOOD = 'gmail mutate send --to ann@site.com --subject "Launch plan" --body "Hi Ann, here is the plan."';
const temp = (t: { after: (fn: () => void) => void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-send-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('a finished email has nothing to say about it', () => {
  for (const line of [
    GOOD,
    'AGY_ACCOUNT=me@x.com ~/.gemini/antigravity-cli/bin/gmail mutate send --to="Ann Lee <ann@site.com>, bob@site.co.uk" --subject=Hi --body="[Draft 2] see [1] and <b>this</b>"',
    'gmail mutate send-with-attachment --to ann@site.com --subject Report --body "The report is attached." --file report.pdf',
    'gmail mutate reply 18c2 --body "Thanks for the file you attached."',
    'gmail mutate send --to ann@site.com --subject Hi --body "Nothing is attached, the link is below."',
    'gmail mutate send --to "$TO" --subject Hi --body "Hello"',
    'gmail mutate send --to ann@site.com --subject Hi --body-file /gone/away.txt',
  ]) assert.deepEqual(wrong(line), [], line);
});

test('an unfinished one is caught, and says what is missing', () => {
  assert.match(wrong('gmail mutate send --to ann@site.com --subject Report --body "Please find attached the report."')[0], /no file is/);
  assert.match(wrong('gmail mutate send --to ann@site.com --subject Hi --body "Hi [Name], hello"')[0], /"\[Name\]" was never filled in/);
  assert.match(wrong('gmail mutate reply 18c2 --body "Best, {{sender_name}}"')[0], /never filled in/);
  assert.match(wrong('gmail mutate send --to ann --subject Hi --body Hello')[0], /"ann" is not an email address/);
  assert.deepEqual(wrong('gmail mutate send --to ann@site.com --body ""'), ['it has no subject', 'it has no text']);
  assert.match(sendProblems(emailOf(['mutate', 'send', '--to', 'a@b.co', '--subject', 'x', '--body-file', 'f'])!, () => 'Dear [Your Client]')[0], /Your Client/);
});

test('reading, drafting, help pages and other programs are not sends', () => {
  for (const line of ['gmail readonly search "please find attached"', 'gmail mutate create-draft --to ann --body "[Name]"', 'gmail mutate send --help', 'echo "gmail mutate send --to ann"', 'git commit -m "mutate send"'])
    assert.deepEqual(emailsInLine(line), [], line);
});

test('it holds once, never twice, and forgets after half a day', (t) => {
  const dir = temp(t);
  const bad = [mail('gmail mutate send --to ann@site.com --subject Hi --body "Hi [Name]"')];
  assert.match(holdSend(dir, bad, 1000), /^Not sent yet\. .*never filled in.*run the same command once more/);
  assert.equal(holdSend(dir, bad, 2000), '');
  const good = [mail(GOOD)];
  assert.equal(holdSend(dir, good, 1000), '');
  noteSent(dir, good, 1000);
  assert.match(holdSend(dir, good, 2000), /already sent exactly this email/);
  assert.equal(holdSend(dir, good, 3000), '');
  noteSent(dir, good, 4000);
  assert.equal(holdSend(dir, good, 4000 + SEND_CHECK_MS), '');
  assert.equal(holdSend(path.join(dir, 'missing'), bad), '', 'a hold that cannot be saved is not made');
  assert.ok(!fs.readFileSync(path.join(dir, SEND_CHECK_FILE), 'utf8').includes('ann@'), 'no address or text is kept');
});

test('the approval hook: one hold, then the usual permissions; both gates agree', (t) => {
  const dir = temp(t);
  const state = { sessions: { x: { conversationId: 'c1' } } } as never;
  const run = (line: string, autonomous: boolean) => hookVerdict({ conversationId: 'c1', cwd: '/tmp', toolCall: { name: 'run_command', args: { CommandLine: line } } }, state, DEFAULT_MODES, { dataDir: dir, autonomous })!;
  const bad = 'gmail mutate send --to ann@site.com --subject Report --body "I have attached the report"';
  const first = run(bad, true);
  assert.deepEqual([first.decision, first.code], ['deny', 'send-check']);
  assert.equal(run(bad, true).decision, 'allow');
  // Asked for an OK every time in guarded mode: never "already sent"
  assert.equal(run(GOOD, false).decision, 'ask');
  assert.equal(run(GOOD, false).decision, 'ask');
  // On its own, the second identical one is held
  assert.equal(run(GOOD, true).decision, 'allow');
  assert.equal(holdSend(dir, [mail(GOOD)], Date.now(), 'tool'), '', 'the tool does not mistake the hook for an earlier send');
  assert.equal(run(GOOD, true).code, 'send-check');
  noteSent(dir, [mail(GOOD)], Date.now(), 'tool');
  assert.equal(run(GOOD, true).decision, 'allow');
  assert.equal(holdSend(dir, [mail(GOOD)], Date.now(), 'tool'), '', 'and is not held again by the tool');
});

test('Google mail sent through Nimbus is checked the same way', (t) => {
  const args = { app: 'gmail', args: ['mutate', 'send', '--to', 'ann@site.com', '--subject', 'Hi', '--body', 'Hi [First Name]'] };
  // Arguments arrive as an object or as JSON text
  for (const Arguments of [args, JSON.stringify(args)]) {
    const v = hookVerdict({ conversationId: 'c1', toolCall: { name: 'call_mcp_tool', args: { ServerName: 'nimbus-os-control', ToolName: 'os_google_act', Arguments } } }, { sessions: { x: { conversationId: 'c1' } } } as never, DEFAULT_MODES, { dataDir: temp(t) })!;
    assert.equal(v.code, 'send-check');
  }
});
