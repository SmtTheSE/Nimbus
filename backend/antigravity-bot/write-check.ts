/**
 * Flags replies that claim a write the disk does not back up. Antigravity's own write tools are
 * checked from the transcript (file exists, content matches when it was given); sentences like
 * "I saved it to ~/Documents/a.md" are checked against the real path.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyFileContent } from '../../mcp-server/write-verify.mjs';

export interface WriteCall {
  name: string;
  args: Record<string, unknown>;
}

const WRITE_TOOLS = new Set(['write_to_file', 'os_fs_write', 'nimbus-os-control.os_fs_write']);
const EDIT_TOOLS = new Set(['replace_file_content', 'multi_replace_file_content']);
const PATH_KEYS = ['TargetFile', 'filePath', 'path', 'file_path'];
const CONTENT_KEYS = ['CodeContent', 'content', 'file_text'];
const CLAIM = /\b(created|saved|wrote|written|updated|exported|generated|added|renamed|moved|edited)\b/i;
const PATH_TOKEN = /(?:~[\\/]|\/|[A-Za-z]:\\)[^\s"'`<>|*?()\[\]{}]*[^\s"'`<>|*?()\[\]{}.,;:!]/g;

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const pick = (args: Record<string, unknown>, keys: string[]): string | null => {
  for (const k of keys) {
    const v = str(args[k]);
    if (v) return v;
  }
  return null;
};

function resolveHome(p: string, home: string): string {
  return p.startsWith('~/') || p.startsWith('~\\') ? path.join(home, p.slice(2)) : p;
}

/** Problems found with the writes a turn made or claimed. Empty means nothing to flag. */
export function findUnverifiedWrites(reply: string, calls: WriteCall[], home = os.homedir()): string[] {
  const problems: string[] = [];
  const checked = new Set<string>();
  for (const c of calls) {
    const isWrite = WRITE_TOOLS.has(c.name);
    if (!isWrite && !EDIT_TOOLS.has(c.name)) continue;
    const target = pick(c.args, PATH_KEYS);
    if (!target) continue;
    const p = resolveHome(target, home);
    if (!path.isAbsolute(p)) continue;
    checked.add(p);
    const content = pick(c.args, CONTENT_KEYS);
    if (isWrite && content !== null && c.name !== 'write_to_file') {
      const r = verifyFileContent(p, content);
      if (!r.ok) problems.push(r.reason ?? `${p} did not check out`);
    } else if (!fs.existsSync(p)) {
      problems.push(`${p} does not exist after the write`);
    }
  }
  for (const sentence of reply.split(/(?<=[.!?\n])\s+/)) {
    if (!CLAIM.test(sentence)) continue;
    for (const raw of sentence.match(PATH_TOKEN) ?? []) {
      const p = resolveHome(raw, home);
      if (!path.isAbsolute(p) || checked.has(p)) continue;
      checked.add(p);
      if (!fs.existsSync(p)) problems.push(`${p} does not exist, though the reply says it was written`);
    }
  }
  return problems;
}

/** Appends a plain warning to the reply when a claimed write fails its check. */
export function flagUnverifiedWrites(reply: string, calls: WriteCall[], home?: string): string {
  if (!reply) return reply;
  const problems = findUnverifiedWrites(reply, calls, home);
  if (!problems.length) return reply;
  const lines = problems.slice(0, 5).map((p) => `- ${p}`).join('\n');
  return `${reply}\n\n⚠️ Not verified: I checked the disk and something doesn't match.\n${lines}\nTreat that work as not done until it is checked again.`;
}
