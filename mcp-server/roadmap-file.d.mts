import type { Roadmap } from '../shared/tasks.ts';
export const ROADMAP_DIR: string;
export const ROADMAP_LIMIT: number;
export function hashText(text: string): string;
export function resolveTasksModule(fromDir?: string): string;
export function safeProjectId(id: string): string;
export function roadmapFile(dataDir: string, projectId: string): string;
export function roadmapKind(dataDir: string, filePath: string): boolean;
export function parseRoadmap(raw: unknown, now?: string): Roadmap;
export function stringifyRoadmap(roadmap: Roadmap): string;
export function emptyRoadmap(now: string): Roadmap;
export function readRoadmapFile(dataDir: string, projectId: string): Promise<{ file: string; hash: string; roadmap: Roadmap }>;
export function writeRoadmapFile(
  dataDir: string,
  projectId: string,
  roadmap: unknown,
  expectedHash: string,
): Promise<
  | { ok: true; hash: string; roadmap: Roadmap; file: string }
  | { ok: false; conflict: true; text: string; hash: string; roadmap: Roadmap }
>;
