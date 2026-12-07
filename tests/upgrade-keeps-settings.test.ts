import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore, createDefaultState } from '../backend/store.ts';

/**
 * An update replaces only the app. Everything people set lives in the data folder, and the new version
 * must read it back as it was: their choices kept, and only settings that are new in this version
 * filled in from the defaults.
 */
test('after an update every saved setting, bot, chat and routine is kept, and only new settings get defaults', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-upgrade-'));
  const defaults = createDefaultState();
  // What an older version saved: its own settings (some changed by the person), and none of the
  // settings this version added
  const older = {
    version: 1,
    settings: {
      provider: 'antigravity-pro',
      model: 'auto',
      apiKeys: { xai: '', anthropic: 'sk-ant-kept', openai: '' },
      ollamaBaseUrl: 'http://10.0.0.5:11434/v1',
      safetyMode: 'strict',
      sessionApprovedTools: ['os_fs_list'],
      mascotVisible: false,
      mascotPersona: 'Short and dry, like a good butler.',
      globalShortcut: 'CommandOrControl+Alt+N',
      studioShortcut: 'CommandOrControl+Alt+S',
      launchAtLogin: true,
      onboardingCompleted: true,
      grantedPermissions: { accessibility: true, screenRecording: true },
      githubMcpSeeded: true,
    },
    mcpServers: [
      defaults.mcpServers[0],
      { id: 'my-notion', name: 'My Notion', transport: 'http', url: 'https://mcp.example.com', enabled: true, headers: { Authorization: 'Bearer kept' }, env: {}, args: [] },
    ],
    projects: [{ ...defaults.projects[0], name: 'yem', instructions: 'You are yem. Keep it brief.', accent: '#ff3399' }],
    threads: [{ ...defaults.threads[0], projectId: defaults.projects[0].id, title: 'Trip to Hanoi', messages: [{ id: 'm1', role: 'user', content: 'plan my trip', createdAt: '2026-12-01T00:00:00.000Z' }] }],
    routines: [
      { id: 'r1', name: 'Morning check', prompt: 'check my mail', projectId: defaults.projects[0].id, schedule: { kind: 'every', minutes: 60 }, enabled: true, lastRunAt: null, lastStatus: null, runCount: 3, createdAt: '2026-12-01T00:00:00.000Z' },
    ],
    activeProjectId: defaults.projects[0].id,
    activeThreadId: defaults.threads[0].id,
  };
  fs.writeFileSync(path.join(dir, 'nimbus-state.json'), JSON.stringify(older));

  const store = new NimbusStore(dir);
  const s = await store.load();

  // The person's choices are kept exactly
  const kept = older.settings;
  for (const key of ['safetyMode', 'mascotVisible', 'mascotPersona', 'globalShortcut', 'studioShortcut', 'launchAtLogin', 'onboardingCompleted', 'ollamaBaseUrl'] as const) {
    assert.deepEqual((s.settings as unknown as Record<string, unknown>)[key], kept[key], `${key} is kept`);
  }
  assert.deepEqual(s.settings.sessionApprovedTools, ['os_fs_list']);
  assert.equal(s.settings.apiKeys.anthropic, 'sk-ant-kept');
  assert.deepEqual(s.settings.grantedPermissions, { accessibility: true, screenRecording: true }, 'macOS permissions granted before are remembered');

  // Settings this version added get their defaults
  assert.equal(s.settings.silentAntigravity, defaults.settings.silentAntigravity);
  assert.equal(s.settings.desktopNotifications, defaults.settings.desktopNotifications);

  // Bots, chats, routines and connected apps come back as they were
  assert.equal(s.projects.length, 1);
  assert.equal(s.projects[0].name, 'yem');
  assert.equal(s.projects[0].instructions, 'You are yem. Keep it brief.');
  assert.equal(s.projects[0].accent, '#ff3399');
  assert.equal(s.threads[0].title, 'Trip to Hanoi');
  assert.equal(s.threads[0].messages[0].content, 'plan my trip');
  assert.equal(s.routines.length, 1);
  assert.equal(s.routines[0].name, 'Morning check');
  assert.equal(s.routines[0].runCount, 3);
  assert.deepEqual(s.routines[0].schedule, { kind: 'every', minutes: 60 });
  const notion = s.mcpServers.find((m) => m.id === 'my-notion');
  assert.equal(notion?.headers?.Authorization, 'Bearer kept');
  assert.ok(s.mcpServers.some((m) => m.id === 'nimbus-os-control'), 'the built-in OS control is still there');
  assert.equal(s.activeThreadId, older.activeThreadId);

  // Saving and reading again changes nothing the person set
  await store.saveNow();
  const again = await new NimbusStore(dir).load();
  assert.deepEqual(again.settings, s.settings);
  assert.deepEqual(again.projects, s.projects);
  assert.deepEqual(again.routines, s.routines);
});
