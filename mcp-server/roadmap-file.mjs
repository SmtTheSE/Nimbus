/**
 * Persistent goal and roadmap for one bot (or a team, on the lead): JSON under <dataDir>/roadmap/<id>.json,
 * compared-and-swapped with the same lock as memory files so two writers cannot lose an update.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readMemoryFile, writeMemoryFile, hashText } from './memory-file.mjs';

const require = createRequire(import.meta.url);

/**
 * Load shared/tasks from the repo (TypeScript next to mcp-server/), from dist-node
 * (compiled JS next to a copied mcp-server/), or from a packaged app where
 * electron-builder puts mcp-server/ at the app root and compiled JS under dist-node/.
 */
export function resolveTasksModule(fromDir = path.dirname(fileURLToPath(import.meta.url))) {
  // Prefer compiled JS over TypeScript so a dist-node/ (or packaged) copy never
  // require()s a .ts file, and include dist-node/shared for app-root mcp-server/.
  const candidates = [
    path.join(fromDir, '../shared/tasks.js'),
    path.join(fromDir, '../shared/tasks.ts'),
    path.join(fromDir, '../dist-node/shared/tasks.js'),
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(`Cannot find shared/tasks (tried ${candidates.join(', ')})`);
  }
  return found;
}

// Load tasks lazily. A top-level require() plus `export const` / `export { emptyRoadmap }`
// hits "Cannot access ... before initialization" in Electron's ESM loader (TDZ / CJS interop).
function tasks() {
  return require(resolveTasksModule());
}
/** Must match shared/tasks.ts. A literal so this module can finish evaluating without require(). */
export const ROADMAP_LIMIT = 100_000;
export function parseRoadmap(raw, now) {
  return tasks().parseRoadmap(raw, now);
}
export function stringifyRoadmap(roadmap) {
  return tasks().stringifyRoadmap(roadmap);
}
export function emptyRoadmap(now) {
  return tasks().emptyRoadmap(now);
}
export { hashText };
export const ROADMAP_DIR = 'roadmap';

const PROJECT_ID = /^[a-z0-9_-]{1,80}$/i;

export function safeProjectId(id) {
  const s = String(id || '').trim();
  if (!PROJECT_ID.test(s)) throw new Error('Roadmap id must be a short letters-and-numbers project id.');
  return s;
}

export function roadmapFile(dataDir, projectId) {
  return path.join(dataDir, ROADMAP_DIR, `${safeProjectId(projectId)}.json`);
}

/** True when this path is a Nimbus roadmap file (the written form or its real target). */
export function roadmapKind(dataDir, filePath) {
  if (!dataDir || !filePath) return false;
  const root = path.resolve(dataDir, ROADMAP_DIR);
  const resolved = path.resolve(filePath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return false;
  return path.extname(resolved) === '.json';
}

export async function readRoadmapFile(dataDir, projectId) {
  const file = roadmapFile(dataDir, projectId);
  const { text, hash } = await readMemoryFile(file);
  return { file, hash, roadmap: parseRoadmap(text) };
}

export async function writeRoadmapFile(dataDir, projectId, roadmap, expectedHash) {
  const file = roadmapFile(dataDir, projectId);
  const now = new Date().toISOString();
  const next = { ...parseRoadmap(roadmap, now), updatedAt: now };
  const text = stringifyRoadmap(next);
  const res = await writeMemoryFile(file, text, { expectedHash, limit: ROADMAP_LIMIT });
  if (!res.ok) return { ok: false, conflict: true, text: res.text, hash: res.hash, roadmap: parseRoadmap(res.text) };
  return { ok: true, hash: res.hash, roadmap: next, file };
}
