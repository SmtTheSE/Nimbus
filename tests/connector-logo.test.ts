/** Connector logos: local files stay inside the plugin folder, remote ones are cached. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readPluginLogo, resolveConnectorLogo, MAX_LOGO_BYTES } from '../backend/connector-logo.ts';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>';

async function tmp(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-logo-'));
}

const noFetch = (async () => {
  throw new Error('should not fetch');
}) as unknown as typeof fetch;

test('a relative logo path inside the plugin folder resolves', async () => {
  const root = await tmp();
  const plugin = path.join(root, 'i-have-adhd');
  await fs.mkdir(plugin);
  await fs.writeFile(path.join(plugin, 'logo.png'), PNG);
  await fs.writeFile(path.join(plugin, 'plugin.json'), JSON.stringify({ logo: './logo.png' }));
  const logo = await readPluginLogo(plugin, { cacheDir: path.join(root, 'cache'), fetchImpl: noFetch });
  assert.ok(logo?.startsWith('data:image/png;base64,'));
});

test('a logo nested in .codex-plugin/plugin.json is found', async () => {
  const root = await tmp();
  await fs.mkdir(path.join(root, '.codex-plugin'));
  await fs.writeFile(path.join(root, 'logo.png'), PNG);
  await fs.writeFile(path.join(root, 'plugin.json'), JSON.stringify({ name: 'x' }));
  await fs.writeFile(path.join(root, '.codex-plugin', 'plugin.json'), JSON.stringify({ interface: { logo: './logo.png' } }));
  const logo = await readPluginLogo(root, { cacheDir: path.join(root, 'cache'), fetchImpl: noFetch });
  assert.ok(logo?.startsWith('data:image/png;base64,'));
});

test('path escapes are rejected', async () => {
  const root = await tmp();
  const plugin = path.join(root, 'p');
  await fs.mkdir(plugin);
  await fs.writeFile(path.join(root, 'outside.png'), PNG);
  const opts = { cacheDir: path.join(root, 'cache'), fetchImpl: noFetch };
  assert.equal(await resolveConnectorLogo('../outside.png', plugin, opts), null);
  assert.equal(await resolveConnectorLogo(path.join(root, 'outside.png'), plugin, opts), null);
  assert.equal(await resolveConnectorLogo('C:\\Windows\\x.png', plugin, opts), null);
  assert.equal(await resolveConnectorLogo('file:///etc/x.png', plugin, opts), null);
  try {
    await fs.symlink(path.join(root, 'outside.png'), path.join(plugin, 'link.png'));
    assert.equal(await resolveConnectorLogo('link.png', plugin, opts), null);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EPERM') throw err; // no symlink rights on Windows
  }
});

test('oversize and non-image files are rejected', async () => {
  const root = await tmp();
  const opts = { cacheDir: path.join(root, 'cache'), fetchImpl: noFetch };
  await fs.writeFile(path.join(root, 'big.png'), Buffer.concat([PNG, Buffer.alloc(MAX_LOGO_BYTES)]));
  await fs.writeFile(path.join(root, 'notes.txt'), 'hello');
  await fs.writeFile(path.join(root, 'fake.png'), 'not really a png');
  assert.equal(await resolveConnectorLogo('big.png', root, opts), null);
  assert.equal(await resolveConnectorLogo('notes.txt', root, opts), null);
  assert.equal(await resolveConnectorLogo('fake.png', root, opts), null);
});

test('https logos are fetched once and then cached', async () => {
  const root = await tmp();
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    return new Response(SVG, { status: 200, headers: { 'content-type': 'image/svg+xml' } });
  }) as unknown as typeof fetch;
  const opts = { cacheDir: path.join(root, 'cache'), fetchImpl };
  const url = 'https://www.gstatic.com/images/branding/product/1x/gmail_48dp.svg';
  const a = await resolveConnectorLogo(url, root, opts);
  const b = await resolveConnectorLogo(url, root, opts);
  assert.ok(a?.startsWith('data:image/svg+xml;base64,'));
  assert.equal(a, b);
  assert.equal(calls, 1);
  assert.equal(await resolveConnectorLogo('http://example.com/x.svg', root, opts), null);
});

test('a failed or non-image fetch gives no logo', async () => {
  const root = await tmp();
  const cacheDir = path.join(root, 'cache');
  const failing = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  const html = (async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
  const notFound = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
  assert.equal(await resolveConnectorLogo('https://a.test/x.png', root, { cacheDir, fetchImpl: failing }), null);
  assert.equal(await resolveConnectorLogo('https://a.test/y.png', root, { cacheDir, fetchImpl: html }), null);
  assert.equal(await resolveConnectorLogo('https://a.test/z.png', root, { cacheDir, fetchImpl: notFound }), null);
});
