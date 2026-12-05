import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { classifyMcpCall, classifyPath, decide, DEFAULT_MODES } from '../mcp-server/permissions.mjs';
import { pathToFileURL } from 'node:url';
import { readRoadmapFile, writeRoadmapFile, roadmapKind, roadmapFile, safeProjectId } from '../mcp-server/roadmap-file.mjs';

test('roadmap id is a safe basename and the file sits under dataDir/roadmap', () => {
  const dir = '/tmp/nimbus-data';
  assert.equal(roadmapFile(dir, 'proj_1'), path.join(dir, 'roadmap', 'proj_1.json'));
  assert.equal(roadmapKind(dir, path.join(dir, 'roadmap', 'proj_1.json')), true);
  assert.equal(roadmapKind(dir, path.join(dir, 'about-me.md')), false);
  assert.equal(roadmapKind(dir, path.join(dir, 'roadmap', '../about-me.md')), false);
  assert.throws(() => safeProjectId('../etc'), /short letters/);
  assert.throws(() => safeProjectId('a/b'), /short letters/);
});

test('read of a missing file is an empty roadmap; compare-and-swap write and conflict', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'roadmap-'));
  const first = await readRoadmapFile(dir, 'lead1');
  assert.equal(first.roadmap.goal, '');
  assert.equal(first.roadmap.tasks.length, 0);
  const written = await writeRoadmapFile(dir, 'lead1', { goal: 'Run the week', tasks: [{ title: 'Inbox', status: 'queued' }] }, first.hash);
  assert.equal(written.ok, true);
  if (!written.ok) return;
  const clash = await writeRoadmapFile(dir, 'lead1', { goal: 'stale' }, first.hash);
  assert.equal(clash.ok, false);
  if (clash.ok) return;
  assert.equal(clash.roadmap.goal, 'Run the week');
  const again = await writeRoadmapFile(dir, 'lead1', { ...clash.roadmap, goal: 'Run the week, tightly' }, clash.hash);
  assert.equal(again.ok, true);
  const latest = await readRoadmapFile(dir, 'lead1');
  assert.equal(latest.roadmap.goal, 'Run the week, tightly');
  await fs.rm(dir, { recursive: true, force: true });
});

test('plain writes to a roadmap file are locked; the roadmap tools are the way through', () => {
  const dataDir = path.join(os.tmpdir(), 'nimbus-roadmap-lock');
  const file = path.join(dataDir, 'roadmap', 'lead1.json');
  const ctx = { dataDir, home: os.tmpdir(), cwd: os.tmpdir() };
  const raw = decide(classifyPath(file, 'change', ctx), DEFAULT_MODES);
  assert.equal(raw.code, 'locked:roadmap');
  assert.match(raw.agentReason, /os_roadmap_write/);
  const viaTool = decide(classifyMcpCall('nimbus-os-control', 'os_roadmap_write', { projectId: 'lead1', content: '{}', expectedHash: '0' }, ctx), DEFAULT_MODES);
  assert.equal(viaTool.decision, 'allow');
  const denied = decide(
    classifyMcpCall('nimbus-os-control', 'os_roadmap_write', { projectId: 'lead1', content: '{}', expectedHash: '0' }, ctx),
    { ...DEFAULT_MODES, 'files.change': 'never' },
  );
  assert.equal(denied.code, 'never');
});

test('packaged app layout loads compiled tasks from dist-node/shared, not a missing app-root shared/', async () => {
  const { resolveTasksModule } = await import('../mcp-server/roadmap-file.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'roadmap-packaged-'));
  const mcpDir = path.join(dir, 'mcp-server');
  const compiled = path.join(dir, 'dist-node', 'shared', 'tasks.js');
  await fs.mkdir(mcpDir);
  await fs.mkdir(path.dirname(compiled), { recursive: true });
  await fs.writeFile(compiled, 'export {}\n');
  assert.equal(resolveTasksModule(mcpDir), compiled);
  await fs.rm(dir, { recursive: true, force: true });
});

test('emptyRoadmap can be imported without a temporal-dead-zone error (Electron main-process load)', async () => {
  const mod = await import('../mcp-server/roadmap-file.mjs');
  assert.equal(typeof mod.emptyRoadmap, 'function');
  const empty = mod.emptyRoadmap('2026-12-05T00:00:00.000Z');
  assert.equal(empty.goal, '');
  assert.equal(empty.tasks.length, 0);
  // Computed path so typecheck does not require a gitignored dist-node tree
  // (CI runs tsc before build:node). test:bot runs after build:node.
  const distCopy = path.join(import.meta.dirname, '..', 'dist-node', 'mcp-server', 'roadmap-file.mjs');
  await fs.access(distCopy);
  const fromDist = await import(pathToFileURL(distCopy).href);
  assert.equal(typeof fromDist.emptyRoadmap, 'function');
  assert.equal(fromDist.emptyRoadmap('2026-12-05T00:00:00.000Z').goal, '');
  const shared = await import('../shared/tasks.ts');
  assert.equal(mod.ROADMAP_LIMIT, shared.ROADMAP_LIMIT);
  assert.equal(fromDist.ROADMAP_LIMIT, shared.ROADMAP_LIMIT);
});
