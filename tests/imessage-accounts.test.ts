import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MessagesApp, NeedsPermission, type Run } from '../backend/remote/imessage-db.ts';

const root = path.join(import.meta.dirname, '..');
const app = (stdout: string, stderr = '') => new MessagesApp((async () => ({ code: stderr ? 1 : 0, stdout, stderr })) as Run);

test("each Mac offers only its own signed-in iMessage account, whatever kind it is", async () => {
  assert.deepEqual(await app('E:Someone@iCloud.com\n').accounts(), ['someone@icloud.com']);
  assert.deepEqual(await app('P:+84 90 555 0100\n').accounts(), ['+84905550100']);
  assert.deepEqual(await app('E:one@example.com\nE:two@example.com\nE:one@example.com\n').accounts(), ['one@example.com', 'two@example.com']);
  assert.deepEqual(await app('missing value\n\niMessage\n').accounts(), [], 'nothing usable: Nimbus says where to find it, never guesses');
  assert.deepEqual(await app('').accounts(), []);
});

test('a refused permission is named in any macOS language; other trouble does not stop pairing', async () => {
  await assert.rejects(app('', 'erreur : Non autorisé à envoyer des événements Apple. (-1743)').accounts(), NeedsPermission);
  assert.deepEqual(await app('', 'execution error (-600)').accounts(), []);
});

test("no person's address is built into the app", () => {
  for (const f of ['backend/remote/imessage.ts', 'backend/remote/imessage-db.ts', 'src/components/PhoneRemotePanel.tsx']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /[\w.+-]+@(?:icloud|me|mac|gmail)\.com/i, f);
  }
});
