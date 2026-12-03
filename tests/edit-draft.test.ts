/**
 * Edit draft: Nimbus builds the edited command itself, and only that exact command may run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteDraft, compareToEdit, commandWords, hookVerdict, type HookState } from '../backend/antigravity-bot/approvals.ts';
import { shellWords, DEFAULT_MODES } from '../mcp-server/permissions.mjs';

const SEND = 'AGY_ACCOUNT=me@x.com /opt/ag/gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works for me, see you then"';

test('the edit replaces exactly the draft, and the line parses back to the same words with the new text', () => {
  const tricky = `It's "fine" $HOME \`x\` \\ ok;\nsecond line`;
  const e = rewriteDraft(SEND, tricky)!;
  const words = shellWords(e.line, { windows: false })!;
  assert.deepEqual(words, ['AGY_ACCOUNT=me@x.com', '/opt/ag/gmail', 'mutate', 'send', '--to', 'bob@example.com', '--subject', 'Re: lunch', '--body', tricky]);
  assert.deepEqual(e.kind, ['gmail', 'mutate', 'send']);
  assert.deepEqual(commandWords(e.line), e.words);
});

test('--body=value form, and env values with spaces stay assignments', () => {
  const e = rewriteDraft('ACCT="a b" gmail mutate send --to a@x.com --body="Old text here"', 'New text')!;
  assert.deepEqual(shellWords(e.line, { windows: false }), ['ACCT=a b', 'gmail', 'mutate', 'send', '--to', 'a@x.com', '--body=New text']);
  assert.match(e.line, /^ACCT='a b' /, 'quoted as VAR=..., so the shell still reads an assignment');
});

test('Windows quoting uses PowerShell single quotes', () => {
  const e = rewriteDraft('gmail mutate send --to a@x.com --body "Old text here"', "It's new", { windows: true })!;
  assert.match(e.line, /--body 'It''s new'$/);
  assert.deepEqual(shellWords(e.line, { windows: true })!.at(-1), "It's new");
});

test('Nimbus does not guess: chains and commands with no draft word are not rewritten', () => {
  assert.equal(rewriteDraft('cd ~ && gmail mutate send --body "Old text here"', 'New'), null);
  assert.equal(rewriteDraft('gmail mutate send --to a@x.com', 'New'), null);
});

test('exact, different and unrelated commands; an old edit expires', () => {
  const e = rewriteDraft(SEND, 'See you Friday at 1', { now: 1_000 })!;
  const opts = { now: 2_000 };
  assert.equal(compareToEdit(e.line, e, opts), 'exact');
  assert.equal(compareToEdit('gmail mutate send --to bob@example.com --subject "Re: lunch" --body "See you Friday at 1"', e, opts), 'exact', 'other quoting and no env prefix is still the exact command');
  assert.equal(compareToEdit('gmail mutate send --to bob@example.com --subject "Re: lunch" --body "See you Friday at 1 -- Sent by Nimbus"', e, opts), 'different');
  assert.equal(compareToEdit('gmail mutate send --to eve@example.com --subject "Re: lunch" --body "See you Friday at 1"', e, opts), 'different', 'another recipient is not the approved send');
  assert.equal(compareToEdit('gmail search "from:bob"', e, opts), 'unrelated');
  assert.equal(compareToEdit(e.line, e, { now: 1_000 + 16 * 60_000 }), 'unrelated', 'expired after 15 minutes');
});

test('the hook lets only the exact edited command through, and needs no second OK for it', () => {
  const editedCommand = rewriteDraft(SEND, 'See you Friday at 1')!;
  const state: HookState = { sessions: { t: { conversationId: 'c1', editedCommand } }, approvalRules: {} };
  const run = (line: string) => hookVerdict({ conversationId: 'c1', cwd: '/tmp', toolCall: { name: 'run_command', args: { CommandLine: line } } }, state, DEFAULT_MODES, { platform: 'darwin' })!;
  assert.equal(run(editedCommand.line).decision, 'allow');
  const rogue = run('gmail mutate send --to bob@example.com --subject "Re: lunch" --body "See you Friday at 1. Cheers, your bot"');
  assert.equal(rogue.decision, 'deny');
  assert.ok(rogue.agentReason.includes(editedCommand.line), 'the bot is handed the exact command again');
  assert.equal(run('gmail search "from:bob"').decision, 'allow', 'unrelated commands are decided as usual');
});
