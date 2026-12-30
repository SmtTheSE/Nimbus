import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  agyHubId,
  agyNodeCandidates,
  allowedPluginArchiveUrl,
  antigravityHubSpecs,
  discoverAntigravityMcpOptions,
  explainMcpConnectError,
  extractPluginArchive,
  httpAuthForConnect,
  expandPluginVars,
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
    await execFileAsync('tar', ['-a', '-cf', path.relative(flat, flatZip), '.'], { cwd: flat });
    const flatDest = path.join(root, 'flat-out');
    await extractPluginArchive(flatZip, flatDest);
    assert.equal(JSON.parse(await fs.readFile(path.join(flatDest, 'plugin.json'), 'utf8')).name, 'linear');

    const nested = path.join(root, 'nested-src');
    await fs.mkdir(path.join(nested, 'Wrapper'), { recursive: true });
    await fs.writeFile(path.join(nested, 'Wrapper', 'plugin.json'), '{"name":"figma"}\n');
    await fs.writeFile(path.join(nested, 'Wrapper', 'mcp_config.json'), '{}\n');
    const nestedZip = path.join(root, 'nested.zip');
    await execFileAsync('tar', ['-a', '-cf', path.relative(nested, nestedZip), 'Wrapper'], { cwd: nested });
    const nestedDest = path.join(root, 'nested-out');
    await extractPluginArchive(nestedZip, nestedDest);
    assert.equal(JSON.parse(await fs.readFile(path.join(nestedDest, 'plugin.json'), 'utf8')).name, 'figma');
    await assert.rejects(fs.access(path.join(nestedDest, 'Wrapper')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('agy-node candidates start at the installed Antigravity Helper', () => {
  const home = '/Users/me';
  const mac = agyNodeCandidates('darwin', home, {});
  assert.equal(mac[0], '/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper');
  assert.equal(mac[2], '/Users/me/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper');
  const win = agyNodeCandidates('win32', 'C:\\Users\\me', { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, () => []);
  assert.equal(win[0], 'C:\\Users\\me\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe');
});

test('a plugin stdio server launches in the plugin directory with PLUGIN_DATA', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'scientific-literature', { displayName: 'Scientific Literature' }, {
      citations_viewer_mcp: { command: 'node', args: ['sidecars/citations_viewer/dist/mcp_entry.cjs'] },
      dataset_viewer: { command: 'node', args: ['not-a-file.cjs', 'mcp-server'] },
    });
    const plugin = path.join(roots.configDir, 'plugins', 'scientific-literature');
    const entry = path.join(plugin, 'sidecars', 'citations_viewer', 'dist', 'mcp_entry.cjs');
    await fs.mkdir(path.dirname(entry), { recursive: true });
    await fs.writeFile(entry, 'process.stdin.resume();\n');
    const specs = await antigravityHubSpecs(roots);
    const cite = specs.find((spec) => spec.id === agyHubId('scientific-literature', 'citations_viewer_mcp'));
    const dataDir = path.join(root, 'plugin_data', 'scientific-literature');
    assert.equal(cite?.cwd, plugin);
    assert.equal(cite?.command, 'node');
    assert.equal(cite?.args[0], entry);
    assert.equal(cite?.env.PLUGIN_ROOT, plugin);
    assert.equal(cite?.env.PLUGIN_DATA, dataDir);
    assert.equal(await fs.stat(dataDir).then((stat) => stat.isDirectory()), true);
    const dataset = specs.find((spec) => spec.id === agyHubId('scientific-literature', 'dataset_viewer'));
    assert.deepEqual(dataset?.args, ['not-a-file.cjs', 'mcp-server']);
    assert.equal(dataset?.cwd, plugin);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('${PLUGIN_ROOT} in a plugin server config becomes the real folder (agy-fast writes it this way)', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'agy-fast', { displayName: 'agy-fast' }, {
      fast: { command: process.execPath, args: ['${PLUGIN_ROOT}/dist/mcp-server.mjs'], env: { ELECTRON_RUN_AS_NODE: '1', CACHE: '${PLUGIN_DATA}/cache' } },
    });
    const plugin = path.join(roots.configDir, 'plugins', 'agy-fast');
    const spec = (await antigravityHubSpecs(roots)).find((s) => s.id === agyHubId('agy-fast', 'fast'));
    assert.deepEqual(spec?.args, [path.join(plugin, 'dist', 'mcp-server.mjs')]);
    assert.equal(spec?.env.CACHE, path.join(root, 'plugin_data', 'agy-fast', 'cache'));
    assert.equal(spec?.env.ELECTRON_RUN_AS_NODE, '1');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('plugin placeholders: every spelling Antigravity accepts, unknown names left alone', () => {
  const vars = { PLUGIN_ROOT: path.join(path.sep, 'p'), PLUGIN_DATA: path.join(path.sep, 'd') };
  assert.equal(expandPluginVars('${PLUGIN_ROOT}/a.mjs', vars), path.join(path.sep, 'p', 'a.mjs'));
  assert.equal(expandPluginVars('$PLUGIN_DATA/x', vars), path.join(path.sep, 'd', 'x'));
  assert.equal(expandPluginVars('%PLUGIN_ROOT%\\a.mjs', vars).startsWith(path.join(path.sep, 'p')), true);
  assert.equal(expandPluginVars('${HOME}/a', vars), '${HOME}/a');
  assert.equal(expandPluginVars('mcp-server', vars), 'mcp-server');
});

test('agy-node becomes the Antigravity Helper and keeps ELECTRON_RUN_AS_NODE', async () => {
  const { root, roots } = await fixture();
  try {
    const helper = path.join(root, 'Antigravity Helper');
    await fs.writeFile(helper, '');
    await writePlugin(roots, 'structural-biology', { displayName: 'Structural Biology' }, {
      structure_viewer_mcp: { command: 'agy-node', args: ['sidecars/biomolecular_structure_viewer/dist/mcp_entry.cjs'], env: { AGENT_PLUGIN: 'agy' } },
    });
    const plugin = path.join(roots.configDir, 'plugins', 'structural-biology');
    const entry = path.join(plugin, 'sidecars', 'biomolecular_structure_viewer', 'dist', 'mcp_entry.cjs');
    await fs.mkdir(path.dirname(entry), { recursive: true });
    await fs.writeFile(entry, '');
    const specs = await antigravityHubSpecs({ ...roots, agyNodePath: helper });
    const spec = specs[0];
    assert.equal(spec?.command, helper);
    assert.equal(spec?.args[0], entry);
    assert.equal(spec?.cwd, plugin);
    assert.equal(spec?.env.ELECTRON_RUN_AS_NODE, '1');
    assert.equal(spec?.env.AGENT_PLUGIN, 'agy');
    assert.equal(spec?.env.PLUGIN_ROOT, plugin);
    const fallback = await antigravityHubSpecs({ ...roots, agyNodePath: null });
    assert.equal(fallback[0]?.command, 'node');
    assert.equal(fallback[0]?.env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(fallback[0]?.env.NIMBUS_RUNS_IT, '1', 'without the Antigravity app only Nimbus can start it');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('supabase and postman without a saved token ask for a sign-in and do not invent one', () => {
  const supabase = httpAuthForConnect('https://mcp.supabase.com/mcp', { 'X-Source-Name': 'antigravity-plugin' }, {});
  assert.equal(supabase.blocked?.includes('personal access token'), true);
  assert.equal(supabase.headers.Authorization, undefined);
  assert.equal(supabase.headers['X-Source-Name'], 'antigravity-plugin');
  const withToken = httpAuthForConnect('https://mcp.supabase.com/mcp', { 'X-Source-Name': 'antigravity-plugin' }, { SUPABASE_ACCESS_TOKEN: 'test-token' });
  assert.equal(withToken.blocked, null);
  assert.equal(withToken.headers.Authorization, 'Bearer test-token');
  const saved = httpAuthForConnect('https://mcp.supabase.com/mcp', { Authorization: 'Bearer saved' }, {});
  assert.equal(saved.blocked, null);
  assert.equal(saved.headers.Authorization, 'Bearer saved');
  const postman = httpAuthForConnect('https://mcp.postman.com/mcp', { 'X-Source': 'postman-antigravity-plugin' }, {});
  assert.equal(postman.blocked?.includes('API key'), true);
  assert.equal(postman.headers.Authorization, undefined);
  const publicServer = httpAuthForConnect('https://example.test/mcp', {}, {});
  assert.equal(publicServer.blocked, null);
  assert.equal(explainMcpConnectError('Streamable HTTP error: {"message":"No access token provided"}'), supabase.blocked);
  assert.equal(explainMcpConnectError('Invalid Request: API key required'), postman.blocked);
  assert.equal(explainMcpConnectError('spawn agy-node ENOENT'), 'spawn agy-node ENOENT');
});

test('an enabled supabase plugin with no token is marked needs a sign-in', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'supabase', { displayName: 'Supabase', category: 'Databases' }, {
      mcp: { serverUrl: 'https://mcp.supabase.com/mcp', headers: { 'X-Source-Name': 'antigravity-plugin' } },
    });
    const options = await discoverAntigravityMcpOptions(roots);
    assert.equal(options[0]?.needsSignIn, true);
    assert.equal(options[0]?.connected, true);
    const spec = (await antigravityHubSpecs(roots))[0];
    assert.equal(spec?.headers.Authorization, undefined);
    assert.equal(spec?.headers['X-Source-Name'], 'antigravity-plugin');
    assert.equal(spec?.cwd, '');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a plugin that keeps its server list in mcp.json is read like the others (Cobrief)', async () => {
  const { root, roots } = await fixture();
  try {
    await writePlugin(roots, 'cobrief', { displayName: 'Cobrief' }, {});
    const dir = path.join(roots.configDir, 'plugins', 'cobrief');
    await fs.rm(path.join(dir, 'mcp_config.json'), { force: true });
    await fs.writeFile(path.join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { cobrief: { type: 'streamable-http', url: 'https://mcp.cobrief.example/mcp' } } }));
    const spec = (await antigravityHubSpecs(roots)).find((s) => s.id === agyHubId('cobrief', 'cobrief'));
    assert.equal(spec?.transport, 'http');
    assert.equal(spec?.url, 'https://mcp.cobrief.example/mcp');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
