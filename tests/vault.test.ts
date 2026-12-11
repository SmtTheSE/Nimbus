import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Vault, newPassword, totpCode, VAULT_FILE } from '../backend/vault.ts';
import { chromeEndpoint, type BrowserFill, type SignInStatus } from '../backend/browser-fill.ts';
import { loginsFromCsv, parseCsv, parseSite, parseTotp, signsInAt, siteMatches, validCardNumber, type VaultDraft } from '../shared/vault.ts';
import { classifyPath } from '../mcp-server/permissions.mjs';

const flip = (b: Buffer) => Buffer.from(b.map((x) => x ^ 0x5a));
const sealer = { encrypt: (t: string) => flip(Buffer.from(t)), decrypt: (b: Buffer) => flip(b).toString() };
const bot = { id: 'b1', name: 'Jenny' };

function setup(status: SignInStatus = 'signed_in', filled = 1) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-vault-'));
  const calls: any[] = [];
  const asked: string[] = [];
  let allow = true;
  const fill: BrowserFill = {
    signIn: async (input) => (calls.push(input), { status, filled: true }),
    fillOpen: async (input) => (calls.push(input), { filled }),
  };
  const vault = new Vault({ dataDir, sealer, fill });
  const caller = { bot, ask: async (what: string) => (asked.push(what), allow) };
  return { vault, dataDir, calls, asked, caller, file: path.join(dataDir, VAULT_FILE), deny: () => (allow = false) };
}
const login = (extra: Partial<VaultDraft> = {}): VaultDraft => ({ kind: 'login', site: 'github.com', username: 'ann', password: 'hunter2-secret', ...extra });
const card: VaultDraft = { kind: 'card', number: '4242 4242 4242 4242', expiry: '8/2029', cvc: '123', name: 'Ann Lee' };

test('a login only matches its own site, over https', () => {
  assert.ok(siteMatches('github.com', 'https://github.com/login'));
  assert.ok(siteMatches('github.com', 'https://gist.github.com/'));
  for (const bad of ['http://github.com/', 'https://github.com.evil.io/', 'https://notgithub.com/', 'https://evil.io/github.com', 'https://github.com@evil.io/', 'data:text/html,github.com', '']) assert.ok(!siteMatches('github.com', bad), bad);
  assert.ok(!siteMatches('', 'https://a.com'));
});

test('a website is read as typed, made secure, and never a whole hosting service', () => {
  assert.deepEqual(parseSite('WWW.GitHub.com/login'), { site: 'github.com', url: 'https://www.github.com/login' });
  assert.equal(parseSite('http://shop.com')!.url, 'https://shop.com/');
  for (const bad of ['', 'nope', 'javascript:alert(1)', 'file:///etc', 'https://a:b@c.com', '10.0.0.1', 'vercel.app', 'co.uk', 'com']) assert.equal(parseSite(bad), null, bad);
});

test('the file is sealed, private, and locked to bots; views hold no secrets', () => {
  const t = setup();
  t.vault.put(login({ totp: 'JBSW Y3DP EHPK 3PXP' }));
  const items = t.vault.put(card);
  const raw = fs.readFileSync(t.file, 'utf8');
  for (const secret of ['hunter2', '4242', 'JBSW']) assert.ok(!raw.includes(secret));
  const seen = JSON.stringify(items) + t.vault.describe(bot);
  for (const secret of ['hunter2', '424242', 'JBSWY3DP', '"123"']) assert.ok(!seen.includes(secret), secret);
  if (process.platform !== 'win32') assert.equal(fs.statSync(t.file).mode & 0o777, 0o600); // no POSIX modes on Windows
  assert.ok(classifyPath(t.file, 'read', { dataDir: t.dataDir }).some((a: { locked?: string }) => a.locked));
});

test('without a keychain nothing is kept, and a file that will not open is never written over', () => {
  const t = setup();
  t.vault.put(login());
  const before = fs.readFileSync(t.file, 'utf8');
  for (const other of [null, { encrypt: sealer.encrypt, decrypt: () => { throw new Error('x'); } }]) {
    const v = new Vault({ dataDir: t.dataDir, sealer: other });
    assert.throws(() => v.list(), /keychain/);
    assert.throws(() => v.put(login({ site: 'b.com' })), /keychain/);
    assert.equal(v.describe(bot), '');
  }
  assert.equal(fs.readFileSync(t.file, 'utf8'), before);
  assert.throws(() => new Vault({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'nv-')), sealer: null }).put(login()), /keychain/);
});

test('editing keeps the saved password, except on a different website', async () => {
  const t = setup();
  const [it] = t.vault.put(login());
  t.vault.put({ id: it.id, kind: 'login', site: 'github.com', username: 'ann2', password: '', note: 'work' });
  await t.vault.signIn(t.caller, { site: 'github.com' });
  assert.equal(t.calls[0].password, 'hunter2-secret');
  assert.throws(() => t.vault.put({ id: it.id, kind: 'login', site: 'evil.com', username: 'ann', password: '' }), /password again/);
  assert.equal(t.vault.put(login({ password: 'new', username: 'ANN2' })).length, 1, 'the same account is updated');
});

test('sign-in: which login, which bot, and only after a yes when you want to be asked', async () => {
  const t = setup();
  t.vault.put(login({ bots: ['other'] }));
  assert.match((await t.vault.signIn(t.caller, { site: 'github.com' })).text, /no login/);
  t.vault.put(login({ username: 'bob' }));
  t.vault.put(login({ username: 'cat', ask: true }));
  assert.match((await t.vault.signIn(t.caller, { site: 'github.com' })).text, /several logins.*bob.*cat/);
  const out = await t.vault.signIn(t.caller, { site: 'https://www.github.com/', username: 'CAT' });
  assert.ok(out.ok);
  assert.ok(!out.text.includes('hunter2'));
  assert.deepEqual(t.asked, ['your github.com login (cat)']);
  assert.equal(t.vault.list().find((i) => i.username === 'cat')!.usedBy, 'Jenny');
  t.deny();
  assert.equal((await t.vault.signIn(t.caller, { site: 'github.com', username: 'cat' })).ok, false);
  assert.equal(t.calls.length, 1);
  assert.ok(!t.vault.describe(null).includes('ann'), 'an unknown bot gets only what every bot may use');
});

test('a login is never used on a site that only looks like its own', async () => {
  const t = setup();
  t.vault.put(login());
  for (const site of ['github.com.evil.io', 'evil.io/github.com', 'notgithub.com']) assert.equal((await t.vault.signIn(t.caller, { site })).ok, false);
  assert.equal(t.calls.length, 0);
});

test('a card always asks, and its details never come back', async () => {
  const t = setup();
  t.vault.put({ ...card, ask: false });
  const out = await t.vault.payWith(t.caller, { site: 'shop.com' });
  assert.deepEqual(t.asked, ['your Visa 4242 on shop.com']);
  assert.ok(out.ok && !out.text.includes('4242') && /Do not press Pay/.test(out.text));
  t.deny();
  await t.vault.payWith(t.caller, { site: 'shop.com' });
  assert.equal(t.calls.length, 1);
  assert.throws(() => t.vault.put({ ...card, number: '4242424242424241' }), /card number/);
  assert.ok(validCardNumber('378282246310005'));
});

test('a new account gets its own password, kept only when it was filled in', async () => {
  const t = setup();
  assert.ok((await t.vault.newLogin(t.caller, { site: 'new.com', username: 'ann' })).ok);
  assert.deepEqual(t.vault.list().map((i) => [i.title, i.bots]), [['new.com', ['b1']]]);
  assert.ok((await t.vault.newLogin(t.caller, { site: 'new.com', username: 'Ann' })).ok);
  assert.equal(t.calls[1].values.password, t.calls[0].values.password, 'asked again, the same password');
  assert.equal(t.vault.list().length, 1);
  const other = { ...t.caller, bot: { id: 'b2', name: 'Kai' } };
  assert.equal((await t.vault.newLogin(other, { site: 'new.com', username: 'ann' })).ok, false, 'not a login it may use');
  const f = setup('signed_in', 0);
  assert.equal((await f.vault.newLogin(f.caller, { site: 'new.com', username: 'ann' })).ok, false);
  assert.equal(f.vault.list().length, 0);
  for (let i = 0; i < 50; i++) assert.match(newPassword(), /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%*_-]).{20}$/);
});

test('a login typed into the chat’s form is the bot’s to sign in with, saved only when you want', async () => {
  const request = { site: 'Acme', url: 'https://admin.acme.com/login?next=abc', host: 'admin.acme.com', why: '' };
  for (const save of [true, false]) {
    const t = setup();
    assert.equal((await t.vault.submitForm(request, { username: 'ann' }, 'b1')).ok, false, 'a password is needed');
    assert.ok((await t.vault.submitForm(request, { username: 'ann', password: 'secret-p', save }, 'b1')).ok);
    assert.equal(t.calls.length, 0, 'the bot takes it from here');
    assert.equal(t.vault.list().length, save ? 1 : 0);
    if (!save) {
      const other = { ...t.caller, bot: { id: 'b2', name: 'Kai' } };
      assert.equal((await t.vault.signIn(other, { site: 'acme.com' })).ok, false, 'another bot');
      assert.equal((await t.vault.signIn({ ...t.caller, bot: null }, { site: 'acme.com' })).ok, false);
      assert.equal((await t.vault.signIn(t.caller, { site: 'other.com' })).ok, false);
      assert.equal(t.calls.length, 0);
    }
    const out = await t.vault.signIn(t.caller, { site: 'acme.com' });
    assert.ok(out.ok && !out.text.includes('secret-p'));
    assert.deepEqual([t.calls[0].url, t.calls[0].username, t.calls[0].password], ['https://admin.acme.com/login', 'ann', 'secret-p']);
    assert.deepEqual(t.asked, [], 'sending the form was the yes');
  }
  const t = setup('refused');
  await t.vault.submitForm(request, { username: 'ann', password: 'wrong', save: false }, 'b1');
  assert.match((await t.vault.signIn(t.caller, { site: 'acme.com' })).text, /form again/);
  await t.vault.signIn(t.caller, { site: 'acme.com' });
  assert.equal(t.calls.length, 1, 'a refused login is not tried twice');
});

test('a site may sign people in on its own login address, and nowhere else', () => {
  for (const [saved, at] of [['admin.shopify.com', 'https://accounts.shopify.com/lookup'], ['shopify.com', 'https://accounts.shopify.com/'], ['app.shop.com.vn', 'https://login.shop.com.vn/'], ['my.site.com', 'https://www.site.com/login']]) assert.ok(signsInAt(saved, at), at);
  for (const [saved, at] of [['admin.shopify.com', 'http://accounts.shopify.com/'], ['admin.shopify.com', 'https://evil.shopify.com/'], ['a.myshopify.com', 'https://login.myshopify.com/'], ['ann.github.io', 'https://login.github.io/'], ['shop.com.vn', 'https://login.com.vn/'], ['shop.com', 'https://accounts.shop.com.evil.io/'], ['localhost', 'https://login.localhost/']]) assert.ok(!signsInAt(saved, at), at);
});

test('the other forms: a new account goes to the Vault, a code and details to the page', async () => {
  const at = { site: 'Acme', url: 'https://acme.com/join', host: 'acme.com', why: '' };
  const t = setup();
  assert.equal((await t.vault.submitForm({ ...at, form: 'signup' }, { username: '' }, 'b1')).ok, false);
  assert.ok((await t.vault.submitForm({ ...at, form: 'signup' }, { username: 'a@b.com' }, 'b1')).ok);
  assert.equal(t.calls.length, 0, 'nothing is filled in yet');
  assert.ok((await t.vault.newLogin(t.caller, { site: 'acme.com', username: 'a@b.com' })).ok, 'then the bot has it filled in');
  const made = t.calls[0].values.password;
  assert.equal(made.length, 20);
  await t.vault.submitForm({ ...at, form: 'signup' }, { username: 'a@b.com' }, 'b1');
  await t.vault.newLogin(t.caller, { site: 'acme.com', username: 'a@b.com' });
  assert.equal(t.calls[1].values.password, made, 'sending the form twice keeps the first password');

  assert.equal((await t.vault.submitForm({ ...at, form: 'code' }, { code: 'no' }, 'b1')).ok, false);
  assert.ok((await t.vault.submitForm({ ...at, form: 'code' }, { code: '123 456' }, 'b1')).ok);
  assert.deepEqual(t.calls[2], { site: 'acme.com', url: 'https://acme.com/join', code: '123456' });
  const details = { ...at, form: 'details' as const, fields: ['Passport number'] };
  assert.equal((await t.vault.submitForm(details, { values: {} }, 'b1')).ok, false);
  assert.ok((await t.vault.submitForm(details, { values: { 'Passport number': 'X1', other: 'ignored' } }, 'b1')).ok);
  assert.deepEqual(t.calls[3], { site: 'acme.com', url: 'https://acme.com/join', fields: [['Passport number', 'X1']] });
});

test('authenticator codes match the standard', () => {
  const key = parseTotp('otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=y')!;
  assert.equal(totpCode(key, 59_000), '287082');
  assert.equal(totpCode(key, 1111111109_000), '081804');
  assert.equal(parseTotp('otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&digits=8'), null);
  assert.equal(parseTotp('123456'), null);
});

test('password manager exports', () => {
  assert.deepEqual(parseCsv('﻿a,"b ""q"", c"\r\n"x\ny",z'), [['a', 'b "q", c'], ['x\ny', 'z']]);
  const chrome = loginsFromCsv('name,url,username,password,note\ngh,https://github.com/login,ann,"p,w",code 99\nold,http://old.com,a,b,\nno,https://x.com,a,,\n');
  assert.deepEqual(chrome.drafts, [{ kind: 'login', site: 'https://github.com/login', username: 'ann', password: 'p,w', totp: '' }]);
  assert.equal(chrome.skipped, 2);
  assert.equal(loginsFromCsv('Title,URL,Username,Password,Notes,OTPAuth\nx,https://a.com,u,p,,otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ').drafts[0].totp, 'GEZDGNBVGY3TQOJQ');
  assert.equal(loginsFromCsv('folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,x,,,0,https://a.com,u,p,').drafts.length, 1);
  const t = setup();
  t.vault.put(login());
  const r = t.vault.importCsv('url,username,password\nhttps://github.com,ANN,other\nhttps://b.com,u,p\n');
  assert.deepEqual([r.added, r.skipped, r.items.length], [1, 1, 2]);
  assert.throws(() => t.vault.importCsv('hello'), /No logins/);
});

test('Chrome is only ever this computer’s', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'));
  const write = (s: string) => fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), s);
  write('9222\n/devtools/browser/abc-1');
  assert.equal(chromeEndpoint([dir]), 'ws://127.0.0.1:9222/devtools/browser/abc-1');
  for (const bad of ['evil.com:1\n/devtools/browser/a', '9222\n@evil.com/', '9222']) {
    write(bad);
    assert.equal(chromeEndpoint([dir]), null);
  }
});
