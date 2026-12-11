import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SIGN_IN_RULE, signInAnswer, signInOf, signInOutcome, signInUrl, splitSignIn, stripSignIn } from '../shared/sign-in.ts';
import { plainReply } from '../shared/plain-reply.ts';
import { PAUSE_FILE, PAUSE_MS, endSignInPause, readSignInPause, startSignInPause } from '../mcp-server/sign-in-pause.mjs';
import { classifyCommand, classifyMcpCall, decide, DEFAULT_MODES } from '../mcp-server/permissions.mjs';
import { hookVerdict } from '../backend/antigravity-bot/approvals.ts';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';

const BLOCK = 'I\'ll post the Reel as soon as you\'re in.\n\n<sign-in>\nsite: Facebook\nurl: https://www.facebook.com/login/?next=%2Fbusiness#top\nwhy: To post the PatPet Reel from Meta Business Suite\n</sign-in>';

test('a sign-in block becomes a card and leaves the answer', () => {
  const { text, signIn } = splitSignIn(BLOCK);
  assert.equal(text, "I'll post the Reel as soon as you're in.");
  assert.deepEqual(signIn, {
    site: 'Facebook',
    url: 'https://www.facebook.com/login/?next=%2Fbusiness',
    host: 'facebook.com',
    why: 'To post the PatPet Reel from Meta Business Suite',
  });
  assert.equal(stripSignIn(BLOCK), "I'll post the Reel as soon as you're in.");
  assert.equal(plainReply(BLOCK).includes('sign-in'), false, 'never shown as text');
});

test('only a public https sign-in page is accepted', () => {
  assert.equal(signInUrl('http://facebook.com/login'), null, 'not https');
  assert.equal(signInUrl('https://user:pass@facebook.com/login'), null, 'no credentials in the link');
  assert.equal(signInUrl('javascript:alert(1)'), null);
  assert.equal(signInUrl('https://localhost:3000/login'), null);
  assert.equal(signInUrl('https://192.168.1.10/login'), null);
  assert.equal(signInUrl('https://[::1]/login'), null);
  assert.equal(signInUrl('https://intranet/login'), null);
  assert.equal(signInUrl(`https://x.com/${'a'.repeat(600)}`), null);
  assert.deepEqual(signInUrl('https://www.threads.com/login'), { url: 'https://www.threads.com/login', host: 'threads.com' });
  // A block with a bad link shows no card, and is still taken out of the answer
  const bad = splitSignIn('Need a login.\n<sign-in>\nsite: Bank\nurl: http://bank.example/login\n</sign-in>');
  assert.equal(bad.signIn, null);
  assert.equal(bad.text, 'Need a login.');
});

test('a cut-off block is dropped; the first valid block wins; labels are plain one-liners', () => {
  assert.deepEqual(splitSignIn('Waiting.\n<sign-in>\nsite: X\nurl: https://x.com/i/fl'), { text: 'Waiting.', signIn: null });
  const two = splitSignIn('<sign-in>\nurl: https://x.com/login\n</sign-in>\n<sign-in>\nsite: TikTok\nurl: https://www.tiktok.com/login\n</sign-in>');
  assert.equal(two.signIn?.host, 'x.com');
  assert.equal(two.signIn?.site, 'x.com', 'the host stands in for a missing name');
  const long = splitSignIn(`<sign-in>\nsite: <b>${'F'.repeat(80)}</b>\nurl: https://facebook.com\nwhy: ${'w'.repeat(300)}\n</sign-in>`).signIn!;
  assert.ok(long.site.length <= 40 && !long.site.includes('<'));
  assert.ok(long.why.length <= 140);
});

test('a block can ask for a new account, a code or details', () => {
  const of = (lines: string) => splitSignIn(`Hi.\n<sign-in>\n${lines}\nsite: Acme\nurl: https://acme.com/x\n</sign-in>`).signIn;
  assert.equal(of('form: sign-up')?.form, 'signup');
  assert.equal(of('form: code')?.form, 'code');
  assert.equal(of('form: login')?.form, undefined);
  assert.deepEqual(of('form: details\nfields: Passport number | Date of birth | Passport number')?.fields, ['Passport number', 'Date of birth']);
  assert.equal(of('form: details'), null, 'nothing to ask for');
  for (const form of ['signup', 'code', 'details'] as const) {
    const r = signInOf({ antigravity: { signIn: { site: 'Acme', url: 'https://acme.com', form, fields: ['ID'] } } })!;
    assert.equal(r.form, form);
    assert.equal(signInOutcome(r, signInAnswer('Acme', 'done', form)), 'done');
    assert.equal(signInOutcome(r, signInAnswer('Acme', 'skip', form)), 'skip');
    assert.equal(signInOutcome(r, 'something else'), null);
  }
});

test('sending a login hands it to the bot', () => {
  const r = signInOf({ antigravity: { signIn: { site: 'Acme', url: 'https://acme.com' } } })!;
  assert.equal(signInOutcome(r, signInAnswer('Acme', 'sent')), 'done');
  assert.match(SIGN_IN_RULE, /login is ready: call os_vault_sign_in/);
});

test('a stored request is checked again when read back from disk', () => {
  assert.equal(signInOf(null), null);
  assert.equal(signInOf({ antigravity: { signIn: { site: 'Evil', url: 'file:///etc/passwd' } } }), null);
  assert.deepEqual(signInOf({ antigravity: { signIn: { site: 'Instagram', url: 'https://www.instagram.com/accounts/login/', why: '' } } }), {
    site: 'Instagram',
    url: 'https://www.instagram.com/accounts/login/',
    host: 'instagram.com',
    why: '',
  });
});

test('the buttons answer in plain words', () => {
  assert.equal(signInAnswer('Facebook', 'done'), "I'm signed in to Facebook. Carry on from where you stopped.");
  assert.equal(signInAnswer('Threads', 'skip'), 'Skip Threads for now and carry on with the rest.');
});

test('every bot is told never to handle a password or work around a login', () => {
  assert.match(SIGN_IN_RULE, /never ask for, look up, read, repeat or type a password/);
  assert.match(SIGN_IN_RULE, /never search chats, notes, files, mail or password managers/);
  assert.match(SIGN_IN_RULE, /Never work around a login/);
  assert.ok(buildPersonaPreamble({ botName: 'Social' }).includes(SIGN_IN_RULE));
  assert.ok(buildPersonaPreamble({ botName: 'Social', autonomous: true }).includes(SIGN_IN_RULE));
});

test('while a sign-in card waits, no bot may see or control the screen, even in Autonomous mode', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-signin-'));
  const now = Date.parse('2026-12-07T10:00:00Z');
  assert.equal(readSignInPause(dir, now), null);
  startSignInPause(dir, { site: 'Facebook', threadId: 't1' }, now);
  if (process.platform !== 'win32') assert.equal((fs.statSync(path.join(dir, PAUSE_FILE)).mode & 0o777).toString(8), '600'); // no POSIX modes on Windows
  const pause = readSignInPause(dir, now + 1000);
  assert.equal(pause?.site, 'Facebook');

  const ctx = { home: dir, dataDir: dir, cwd: dir };
  const see = classifyCommand('screencapture -x /tmp/s.png', ctx);
  const v = decide(see, DEFAULT_MODES, { autonomous: true, signInPause: pause });
  assert.equal(v.decision, 'deny');
  assert.equal(v.code, 'paused:sign-in');
  assert.match(v.agentReason, /signs in to Facebook/);
  assert.match(v.agentReason, /Do not try another way/);
  const click = classifyMcpCall('nimbus-os-control', 'os_ax_action', { action: 'press', label: 'Log in' }, ctx);
  assert.equal(click[0]?.key, 'computer.control');
  assert.equal(decide(click, DEFAULT_MODES, { signInPause: pause }).code, 'paused:sign-in');
  assert.equal(decide(classifyMcpCall('nimbus-os-control', 'os_screenshot', {}, ctx), DEFAULT_MODES, { signInPause: pause }).code, 'paused:sign-in');
  // Everything else carries on
  assert.notEqual(decide(classifyCommand('ls ~/Documents', ctx), DEFAULT_MODES, { signInPause: pause }).decision, 'deny');

  // The bot hook reads the pause from the data folder itself
  const shot = { conversationId: 'c1', toolCall: { name: 'run_command', args: { CommandLine: 'screencapture -x /tmp/s.png' } } };
  startSignInPause(dir, { site: 'Facebook', threadId: 't1' }); // live on the real clock
  const live = hookVerdict(shot, { sessions: {} }, DEFAULT_MODES, { dataDir: dir, home: dir });
  assert.equal(live?.decision, 'deny');
  assert.equal(live?.code, 'paused:sign-in');

  // Another chat cannot end it; its own chat can; and it always ends on its own
  assert.equal(endSignInPause(dir, 'other'), false);
  assert.ok(readSignInPause(dir));
  assert.equal(endSignInPause(dir, 't1'), true);
  assert.equal(readSignInPause(dir), null);
  startSignInPause(dir, { site: 'X', threadId: 't2' }, now);
  assert.equal(readSignInPause(dir, now + PAUSE_MS + 1), null, 'never stuck');
  fs.writeFileSync(path.join(dir, PAUSE_FILE), '{not json');
  assert.equal(readSignInPause(dir), null);
});

test('a second sign-in hold cannot clear the first chat’s computer lock', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-signin-multiple-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  startSignInPause(dir, { site: 'Google', threadId: 'one' });
  startSignInPause(dir, { site: 'GitHub', threadId: 'two' });
  assert.equal(readSignInPause(dir)?.threadId, 'two');
  assert.equal(endSignInPause(dir, 'two'), true);
  assert.equal(readSignInPause(dir)?.threadId, 'one');
  assert.equal(endSignInPause(dir, 'one'), true);
  assert.equal(readSignInPause(dir), null);
});
