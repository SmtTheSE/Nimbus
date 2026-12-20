import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dataKey, isKeySealed, keySealer, layeredSealer, macKeyStore, type KeyStore } from '../backend/data-key.ts';
import { GoogleAccounts, GOOGLE_LOCKED } from '../backend/google-accounts.ts';
import { Vault } from '../backend/vault.ts';

const memoryStore = (): KeyStore & { hex: string | null } => {
  const s = { hex: null as string | null, get: () => s.hex, set: (h: string) => ((s.hex = h), true) };
  return s;
};
// Stands in for Electron's safeStorage: only the build that made the key can open it
const buildKey = (build: string) => ({
  encrypt: (t: string) => Buffer.from(`v10${build}:${Buffer.from(t).toString('base64')}`),
  decrypt: (b: Buffer) => {
    const [head, body] = b.toString().split(':');
    if (head !== `v10${build}`) throw new Error('keychain refused this build');
    return Buffer.from(body, 'base64').toString();
  },
});
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-key-'));
const roots = (d: string) => ({ plugins: path.join(d, 'plugins'), cache: path.join(d, 'cache') }) as never;

test("Nimbus's key is made once, kept, and opens what it sealed", () => {
  const store = memoryStore();
  const key = dataKey(store)!;
  assert.equal(key.length, 32);
  assert.deepEqual(dataKey(store), key, 'the same key the next time');
  const sealer = keySealer(key);
  const sealed = sealer.encrypt('hello');
  assert.ok(isKeySealed(sealed));
  assert.equal(sealer.decrypt(sealed), 'hello');
  assert.throws(() => keySealer(Buffer.alloc(32, 1)).decrypt(sealed), 'another key cannot open it');
  // A keychain that does not keep it is never used to seal anything
  assert.equal(dataKey({ get: () => null, set: () => true }), null);
});

test('the key goes to the keychain on stdin, never on a command line', () => {
  const calls: { args: string[]; input?: string }[] = [];
  let kept = '';
  const store = macKeyStore((cmd, args, input) => {
    calls.push({ args, input });
    if (args[0] === '-i') {
      kept = /-w "([0-9a-f]+)"/.exec(input || '')?.[1] || '';
      return { status: 0, stdout: '' };
    }
    return kept ? { status: 0, stdout: `${kept}\n` } : { status: 44, stdout: '' };
  });
  const key = dataKey(store);
  assert.ok(key);
  assert.ok(calls.every((c) => !c.args.some((a) => /^[0-9a-f]{64}$/.test(a))), 'not in argv');
});

test('after an update, saved Google accounts still open, move to the Nimbus key, and never ask again', () => {
  const d = dir();
  const store = memoryStore();
  const old = new GoogleAccounts({ dataDir: d, roots: roots(d), sealer: buildKey('1.19.17') });
  fs.writeFileSync(path.join(d, 'google-accounts.json'), JSON.stringify({ version: 2, sealed: buildKey('1.19.17').encrypt(JSON.stringify({ version: 1, accounts: [{ email: 'a@x.com', addedAt: 'now', grants: { c: { clientId: 'c', scopes: [], accessToken: 't', expiresAt: 0 } } }] })).toString('base64') }));
  assert.equal(old.status().accounts.length, 1);
  // The update: the old build's key still opens once (the user allowed it), then the Nimbus key takes over
  const notes: string[] = [];
  const updated = new GoogleAccounts({ dataDir: d, roots: roots(d), sealer: layeredSealer(keySealer(dataKey(store)!), buildKey('1.19.17')), log: (n) => notes.push(n) });
  assert.deepEqual(updated.status().accounts.map((a) => a.email), ['a@x.com']);
  assert.ok(notes.some((n) => /moved to the Nimbus key/.test(n)));
  const sealed = Buffer.from(JSON.parse(fs.readFileSync(path.join(d, 'google-accounts.json'), 'utf8')).sealed, 'base64');
  assert.ok(isKeySealed(sealed));
  // The next update's safeStorage cannot open anything, and does not need to
  const next = new GoogleAccounts({ dataDir: d, roots: roots(d), sealer: layeredSealer(keySealer(dataKey(store)!), buildKey('1.19.19')) });
  assert.deepEqual(next.status().accounts.map((a) => a.email), ['a@x.com']);
  assert.equal(next.status().locked, undefined);
});

test('accounts the keychain will not open are said to be locked, never shown as none, and can start over', async () => {
  const d = dir();
  fs.writeFileSync(path.join(d, 'google-accounts.json'), JSON.stringify({ version: 2, sealed: buildKey('old').encrypt('{"accounts":[]}').toString('base64') }));
  const acc = new GoogleAccounts({ dataDir: d, roots: roots(d), sealer: layeredSealer(keySealer(dataKey(memoryStore())!), buildKey('new')), openBrowser: () => {} });
  assert.equal(acc.status().locked, true);
  assert.deepEqual(await acc.signIn(['gmail']), { ok: false, error: GOOGLE_LOCKED });
  assert.deepEqual(await acc.run({ app: 'gmail', args: ['readonly', 'search'] } as never), { ok: false, error: GOOGLE_LOCKED });
  assert.equal(acc.startOver(), true);
  assert.equal(acc.status().locked, undefined);
  assert.ok(fs.readdirSync(d).some((f) => /^google-accounts\.locked-.+\.json$/.test(f)), 'set aside, not deleted');
  assert.equal(acc.startOver(), false, 'nothing to do when it opens');
});

test('the vault moves to the Nimbus key the same way', async () => {
  const d = dir();
  const before = new Vault({ dataDir: d, sealer: buildKey('old') });
  const store = memoryStore();
  const after = new Vault({ dataDir: d, sealer: layeredSealer(keySealer(dataKey(store)!), buildKey('old')) });
  const later = new Vault({ dataDir: d, sealer: layeredSealer(keySealer(dataKey(store)!), buildKey('newer')) });
  const anyVault = before as unknown as { save(items: unknown[]): void; load(): unknown[] };
  anyVault.save([{ id: '1', kind: 'contact', name: 'Mai' }]);
  assert.equal((after as unknown as { load(): unknown[] }).load().length, 1);
  assert.equal((later as unknown as { load(): unknown[] }).load().length, 1, 'opens after the next update too');
});

test('a locked keychain never replaces the key: saved accounts stay readable', () => {
  let written = 0;
  const locked = macKeyStore((_cmd, args) => {
    if (args[0] === '-i') written++;
    return { status: args[0] === '-i' ? 0 : 36, stdout: '' };
  });
  assert.throws(() => dataKey(locked));
  assert.throws(() => dataKey(macKeyStore(() => ({ status: null, stdout: '' }))), 'nor one that did not answer in time');
  assert.equal(written, 0);
});
