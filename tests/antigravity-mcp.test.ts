import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  agyHubId,
  allowedPluginArchiveUrl,
  antigravityHubSpecs,
  discoverAntigravityMcpOptions,
  extractPluginArchive,
  mcpOptionId,
  pluginIsEnabled,
  setAntigravityMcpConnected,
  unsafeArchivePath,
  type AntigravityMcpRoots,
} from '../backend/antigravity-mcp.ts';

const execFileAsync = promisify(execFile);

async function fixture(): Promise<{ root: string; roots: AntigravityMcpRoots }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-agy-mcp-'));
  const roots = {
    configDir: path.join(root, 'config'),
    marketplaceDir: path.join(root, 'marketplaces'),
  };
  await fs.mkdir(path.join(roots.configDir, 'plugins'), { recursive: true });
  await fs.mkdir(roots.marketplaceDir, { recursive: true });
  return { root, roots };
}

async function writePlugin(
  roots: AntigravityMcpRoots,
  id: string,
  manifest: Record<string, unknown>,
  servers: Record<string, unknown>,
): Promise<void> {
  const dir = path.join(roots.configDir, 'plugins', id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(dir, 'mcp_config.json'), JSON.stringify({ mcpServers: servers }));
}

test('enablement follows config.json, then the plugin disabled flag, then on', () => {
  assert.equal(pluginIsEnabled(undefined, null), true);
  assert.equal(pluginIsEnabled(undefined, { disabled: true }), false);
  assert.equal(pluginIsEnabled({ enabled: true }, { disabled: true }), true);
  assert.equal(pluginIsEnabled({ enabled: false }, null), false);
});

test('archive paths reject traversal and absolute names', () => {
  assert.equal(unsafeArchivePath('../etc/passwd'), true);
  assert.equal(unsafeArchivePath('foo/../../bar'), true);
  assert.equal(unsafeArchivePath('/etc/passwd'), true);
  assert.equal(unsafeArchivePath('..\\evil'), true);
  assert.equal(unsafeArchivePath('mcp_config.json'), false);
  assert.equal(unsafeArchivePath('.antigravity-plugin/mcp_config.json'), false);
});

test('plugin archives are only accepted from Antigravity’s download host', () => {
  assert.equal(allowedPluginArchiveUrl('https://www.gstatic.com/antigravity/plugins-partners/linear/linear.zip'), true);
  assert.equal(allowedPluginArchiveUrl('https://gstatic.com/linear.zip'), true);
  assert.equal(allowedPluginArchiveUrl('http://www.gstatic.com/linear.zip'), false);
  assert.equal(allowedPluginArchiveUrl('https://evil.example/linear.zip'), false);
  assert.equal(allowedPluginArchiveUrl('https://gstatic.com.evil.com/linear.zip'), false);
});

test('a plugin with no config entry is connected, and enabled false is not', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'flutter', { displayName: 'Dart and Flutter', category: 'Developer' }, {
      'dart-mcp-server': { command: 'dart', args: ['mcp-server'] },
    });
    await writePlugin(roots, 'off', { displayName: 'Off Plugin' }, {
      tool: { command: 'echo' },
    });
    await writePlugin(roots, 'shipped-off', { displayName: 'Shipped Off', disabled: true }, {
      tool: { command: 'echo' },
    });
    await writePlugin(roots, 'forced-on', { displayName: 'Forced On', disabled: true }, {
      tool: { command: 'echo' },
    });
    await fs.writeFile(path.join(roots.configDir, 'config.json'), JSON.stringify({
      sidecars: { keep: true },
      plugins: {
        off: { enabled: false, installedFrom: { id: 'm/plugin/off', marketplace: 'm', version: '1' } },
        'forced-on': { enabled: true },
      },
    }));
    const options = await discoverAntigravityMcpOptions(roots);
    const byId = new Map(options.map((option) => [option.id, option]));
    assert.equal(byId.get(mcpOptionId('plugin', 'flutter', 'dart-mcp-server'))?.connected, true);
    assert.equal(byId.get(mcpOptionId('plugin', 'flutter', 'dart-mcp-server'))?.name, 'Dart and Flutter');
    assert.equal(byId.get(mcpOptionId('plugin', 'off', 'tool'))?.connected, false);
    assert.equal(byId.get(mcpOptionId('plugin', 'shipped-off', 'tool'))?.connected, false);
    assert.equal(byId.get(mcpOptionId('plugin', 'forced-on', 'tool'))?.connected, true);
    for (const option of options) {
      assert.equal('command' in option, false);
      assert.equal('url' in option, false);
      assert.equal('headers' in option, false);
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('several servers in one plugin keep their own names and share the plugin switch', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'scientific-literature', { displayName: 'Scientific Literature' }, {
      citations_viewer_mcp: { command: 'cite' },
      dataset_viewer: { command: 'data' },
    });
    const options = await discoverAntigravityMcpOptions(roots);
    const names = options.map((option) => option.name).sort();
    assert.deepEqual(names, ['Scientific Literature · citations_viewer_mcp', 'Scientific Literature · dataset_viewer']);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('the catalog lists a marketplace MCP that is not installed, and skips keyword-only plugins', async () => {
  const { root, roots } = await fixture();
  try {
    await fs.mkdir(path.join(roots.marketplaceDir, 'partners'), { recursive: true });
    await fs.writeFile(path.join(roots.marketplaceDir, 'partners', 'marketplace.json'), JSON.stringify({
      name: 'antigravity-plugins-partners',
      plugins: [
        { name: 'linear', displayName: 'Linear', version: '1.2.0', mcpServers: './mcp_config.json' },
        { name: 'stripe', displayName: 'Stripe', description: 'payments mcp' },
        { name: 'linear', displayName: 'Linear again', mcpServers: './mcp_config.json' },
      ],
    }));
    const options = await discoverAntigravityMcpOptions(roots);
    assert.equal(options.length, 1);
    assert.deepEqual(options[0], {
      id: 'plugin/linear',
      name: 'Linear',
      pluginId: 'linear',
      serverName: null,
      category: 'MCP',
      transport: null,
      connected: false,
      installed: false,
      manageable: true,
    });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('global servers are listed and the built-in OS server is not a hub spec', async () => {
  const { root, roots } = await fixture();
  try {
    await fs.writeFile(path.join(roots.configDir, 'mcp_config.json'), JSON.stringify({
      mcpServers: {
        'nimbus-os-control': { command: 'node', args: ['os.mjs'] },
        notes: { url: 'https://example.test/mcp', headers: { Authorization: 'secret' } },
      },
    }));
    await writePlugin(roots, 'supabase', { displayName: 'Supabase' }, {
      mcp: { serverUrl: 'https://mcp.supabase.com/mcp', headers: { Authorization: 'secret' }, env: { TOKEN: 'hide' } },
    });
    await writePlugin(roots, 'quiet', { displayName: 'Quiet', disabled: true }, {
      tool: { command: 'echo' },
    });
    const options = await discoverAntigravityMcpOptions(roots);
    const os = options.find((option) => option.id === 'global/nimbus-os-control');
    assert.equal(os?.connected, true);
    assert.equal(os?.manageable, false);
    assert.equal(os?.name, 'Nimbus Whole-OS Control');
    const specs = await antigravityHubSpecs(roots);
    assert.equal(specs.some((spec) => spec.id.includes('nimbus')), false);
    assert.equal(specs.some((spec) => spec.name === 'Quiet'), false);
    const notes = specs.find((spec) => spec.id === agyHubId('global', 'notes'));
    assert.equal(notes?.url, 'https://example.test/mcp');
    assert.equal(notes?.headers.Authorization, 'secret');
    const supabase = specs.find((spec) => spec.id === 'agy-supabase-mcp');
    assert.equal(supabase?.transport, 'http');
    assert.equal(supabase?.url, 'https://mcp.supabase.com/mcp');
    assert.equal(supabase?.headers.Authorization, 'secret');
    assert.equal(supabase?.env.TOKEN, 'hide');
    assert.equal(agyHubId('scientific-literature', 'citations_viewer_mcp'), 'agy-scientific-literature-citations-viewer-mcp');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('turning a plugin off writes only enabled and leaves the rest of config.json', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'flutter', { displayName: 'Dart and Flutter' }, {
      'dart-mcp-server': { command: 'dart' },
    });
    const original = {
      sidecars: { keep: true },
      userSettings: { theme: 'dark' },
      plugins: {
        flutter: { enabled: true, installedFrom: { id: 'official/plugin/flutter', marketplace: 'official', version: '2' }, extra: 1 },
        other: { enabled: true },
      },
    };
    await fs.writeFile(path.join(roots.configDir, 'config.json'), JSON.stringify(original, null, 2));
    const res = await setAntigravityMcpConnected('plugin/flutter/dart-mcp-server', false, roots);
    assert.deepEqual(res, { ok: true });
    const json = JSON.parse(await fs.readFile(path.join(roots.configDir, 'config.json'), 'utf8'));
    assert.equal(json.plugins.flutter.enabled, false);
    assert.deepEqual(json.plugins.flutter.installedFrom, original.plugins.flutter.installedFrom);
    assert.equal(json.plugins.flutter.extra, 1);
    assert.equal(json.plugins.other.enabled, true);
    assert.deepEqual(json.sidecars, { keep: true });
    assert.deepEqual(json.userSettings, { theme: 'dark' });
    const options = await discoverAntigravityMcpOptions(roots);
    assert.equal(options[0]?.connected, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a global server cannot be disconnected from the plugin switch', async () => {
  const { root, roots } = await fixture();
  try {
    const file = path.join(roots.configDir, 'mcp_config.json');
    const body = `${JSON.stringify({ mcpServers: { 'nimbus-os-control': { command: 'node' } } }, null, 2)}\n`;
    await fs.writeFile(file, body);
    const res = await setAntigravityMcpConnected('global/nimbus-os-control', false, roots);
    assert.equal(res.ok, false);
    assert.equal(await fs.readFile(file, 'utf8'), body);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('connecting an unknown plugin does not invent an install', async () => {
  const { root, roots } = await fixture();
  try {
    const res = await setAntigravityMcpConnected('plugin/missing', true, roots);
    assert.equal(res.ok, false);
    const plugins = await fs.readdir(path.join(roots.configDir, 'plugins'));
    assert.deepEqual(plugins, []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('extract writes a flat plugin and hoists a single nested directory', async () => {
  const { root } = await fixture();
  try {
    const flat = path.join(root, 'flat');
    await fs.mkdir(flat, { recursive: true });
    await fs.writeFile(path.join(flat, 'plugin.json'), '{"name":"linear"}\n');
    await fs.writeFile(path.join(flat, 'mcp_config.json'), '{"mcpServers":{"linear":{"command":"linear"}}}\n');
    const flatZip = path.join(root, 'flat.zip');
    await execFileAsync('tar', ['-a', '-cf', flatZip, '-C', flat, '.']);
    const flatDest = path.join(root, 'flat-out');
    await extractPluginArchive(flatZip, flatDest);
    assert.equal(JSON.parse(await fs.readFile(path.join(flatDest, 'plugin.json'), 'utf8')).name, 'linear');

    const nested = path.join(root, 'nested-src');
    await fs.mkdir(path.join(nested, 'Wrapper'), { recursive: true });
    await fs.writeFile(path.join(nested, 'Wrapper', 'plugin.json'), '{"name":"figma"}\n');
    await fs.writeFile(path.join(nested, 'Wrapper', 'mcp_config.json'), '{}\n');
    const nestedZip = path.join(root, 'nested.zip');
    await execFileAsync('tar', ['-a', '-cf', nestedZip, '-C', nested, 'Wrapper']);
    const nestedDest = path.join(root, 'nested-out');
    await extractPluginArchive(nestedZip, nestedDest);
    assert.equal(JSON.parse(await fs.readFile(path.join(nestedDest, 'plugin.json'), 'utf8')).name, 'figma');
    await assert.rejects(fs.access(path.join(nestedDest, 'Wrapper')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
