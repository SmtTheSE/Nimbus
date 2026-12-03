/** Types for memory-file.mjs (compare-and-swap memory writes). */
export const ABOUT_ME_FILE: string;
export const MEMORY_DIR: string;
export const MEMORY_LIMITS: Readonly<{ 'about-me': number; bot: number }>;
export const STALE_LOCK_MS: number;
export type MemoryKind = 'about-me' | 'bot';
export type MemoryWrite = { ok: true; hash: string } | { ok: false; conflict: true; text: string; hash: string };
export function hashText(text: string): string;
export function memoryKind(dataDir: string, filePath: string): MemoryKind | null;
export function readMemoryFile(filePath: string): Promise<{ text: string; hash: string }>;
export function checkMemoryText(text: unknown, limit: number): asserts text is string;
export function writeMemoryFile(
  filePath: string,
  text: string,
  opts: { expectedHash: string; limit: number; lockTimeoutMs?: number },
): Promise<MemoryWrite>;
