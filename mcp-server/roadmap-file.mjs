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
const tasksDir = path.dirname(fileURLToPath(import.meta.url));
const tasksTs = path.join(tasksDir, '../shared/tasks.ts');
const tasksJs = path.join(tasksDir, '../shared/tasks.js');
const { parseRoadmap, stringifyRoadmap, emptyRoadmap, ROADMAP_LIMIT } = require(fs.existsSync(tasksTs) ? tasksTs : tasksJs);

export { parseRoadmap, stringifyRoadmap, emptyRoadmap, ROADMAP_LIMIT, hashText };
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
