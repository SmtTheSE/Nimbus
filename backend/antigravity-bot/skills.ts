import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { Dirent } from 'node:fs';
import type { SkillRunLogEntry, SkillVersionEntry, TeachSkillMeta } from '../../shared/teach-types.ts';
import { renameRetrying } from '../durable-file.ts';

/**
 * Bot skills: workflows the user taught the bot (watch → correct → save as skill → routine).
 *
 * Skills are stored where Antigravity itself discovers global skills
 * (~/.gemini/config/skills/<name>/SKILL.md), so every Antigravity conversation can use them
 * on demand without Nimbus pasting them into prompts. Nimbus only manages the ones it owns,
 * which are prefixed `nimbus-`.
 */
export const SKILL_PREFIX = 'nimbus-';
const MAX_BODY = 20000;
const MAX_VERSIONS = 20;
const MAX_RUNS = 100;
const SAFE_BASENAME_RE = /^[a-z0-9][a-z0-9._-]{0,96}$/i;

function assertSafeFilename(name: string): string {
  const clean = String(name || '').trim();
  if (!SAFE_BASENAME_RE.test(clean) || clean.includes('..') || clean.includes('/') || clean.includes('\\')) {
    throw new Error(`Invalid filename: ${name}`);
  }
  return clean;
}

/** A skill as written in SKILL.md: frontmatter name + description, then the steps. */
export interface SkillDraft {
  name: string;
  description: string;
  body: string;
}

export function skillRevision({ name, description, body, meta }: SkillDraft & { meta?: TeachSkillMeta | null }): string {
  return crypto.createHash('sha256').update(JSON.stringify([name, description, body, meta ?? null])).digest('hex');
}

/** A skill saved on disk (name is the `nimbus-` slug). */
export interface Skill extends SkillDraft {
  path: string;
  updatedAt: string;
}

export interface DetailedSkill extends Skill {
  meta: TeachSkillMeta | null;
  versionCount: number;
  recentRuns: SkillRunLogEntry[];
  failureCount: number;
}

/** Input to SkillStore.save: loose because it comes from the UI or a model reply. */
export interface SkillInput {
  name?: unknown;
  description?: unknown;
  body?: unknown;
}

export interface SaveSkillOptions {
  note?: string;
  meta?: TeachSkillMeta | null;
}

export function skillsRoot(): string {
  return process.env.NIMBUS_SKILLS_DIR || path.join(os.homedir(), '.gemini', 'config', 'skills');
}

export function skillSlug(name: unknown): string {
  const base = String(name || '')
    .toLowerCase()
    .replace(/^nimbus-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return base ? `${SKILL_PREFIX}${base}` : '';
}

/** Parses SKILL.md text: YAML-ish frontmatter (name, description, single or folded line) + body. */
export function parseSkillMarkdown(text: string = ''): SkillDraft | null {
  const m = /^\s*---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const meta: Record<string, string> = {};
  let key: string | null = null;
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (kv) {
      key = kv[1];
      meta[key] = kv[2].replace(/^>-?\s*$|^\|-?\s*$/, '').replace(/^["']|["']$/g, '');
    } else if (key && /^\s+\S/.test(line)) {
      meta[key] = `${meta[key] ? `${meta[key]} ` : ''}${line.trim()}`;
    }
  }
  if (!meta.name || !meta.description) return null;
  return { name: meta.name.trim(), description: meta.description.trim(), body: m[2].trim() };
}

/** Pulls a SKILL.md out of a bot reply (a fenced block, or the bare document). */
export function extractSkillFromReply(reply: string = ''): SkillDraft | null {
  const fences = [...reply.matchAll(/```(?:markdown|md|skill)?\s*\n([\s\S]*?)\n```/g)].map((f) => f[1]);
  for (const candidate of [...fences, reply]) {
    const parsed = parseSkillMarkdown(candidate);
    if (parsed) return parsed;
  }
  return null;
}

function render({ name, description, body }: SkillDraft): string {
  const desc = description.replace(/\s+/g, ' ').trim();
  return `---\nname: ${name}\ndescription: >-\n  ${desc}\n---\n\n${body.trim()}\n`;
}

async function atomicWrite(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  await fs.writeFile(tmp, content, 'utf8');
  await renameRetrying(tmp, file);
}

export class SkillStore {
  root: string;

  constructor(root: string = skillsRoot()) {
    this.root = root;
  }

  dir(name: string): string {
    return path.join(this.root, name);
  }

  async list(): Promise<Skill[]> {
    let entries: Dirent[] = [];
    try {
      entries = await fs.readdir(this.root, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: Skill[] = [];
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith(SKILL_PREFIX)) continue;
      const file = path.join(this.dir(e.name), 'SKILL.md');
      try {
        const [text, st] = await Promise.all([fs.readFile(file, 'utf8'), fs.stat(file)]);
        const parsed = parseSkillMarkdown(text);
        if (parsed) out.push({ ...parsed, name: e.name, path: file, updatedAt: st.mtime.toISOString() });
      } catch {
        // half-written or removed: skip
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(name: string): Promise<Skill | null> {
    return (await this.list()).find((s) => s.name === skillSlug(name)) || null;
  }

  /** Pin the instructions and metadata currently used by a replay, including older skills without versions. */
  async snapshot(name: string): Promise<SkillVersionEntry | null> {
    const skill = await this.get(name);
    if (!skill) return null;
    const [meta, versions] = await Promise.all([this.getMeta(skill.name), this.listVersions(skill.name)]);
    const revision = skillRevision({ ...skill, meta });
    return versions.find((version) => skillRevision(version) === revision) ?? {
      id: `saved-${revision}`, version: 0, name: skill.name, description: skill.description, body: skill.body,
      meta, createdAt: skill.updatedAt, note: 'Snapshot of the saved skill',
    };
  }

  async getMeta(name: string): Promise<TeachSkillMeta | null> {
    const slug = skillSlug(name);
    if (!slug) return null;
    try {
      const raw = await fs.readFile(path.join(this.dir(slug), 'teach.json'), 'utf8');
      return JSON.parse(raw) as TeachSkillMeta;
    } catch {
      return null;
    }
  }

  async listDetailed(): Promise<DetailedSkill[]> {
    const skills = await this.list();
    return Promise.all(
      skills.map(async (skill) => {
        const [meta, versions, runs] = await Promise.all([
          this.getMeta(skill.name),
          this.listVersions(skill.name),
          this.listRuns(skill.name, 10),
        ]);
        return {
          ...skill,
          meta,
          versionCount: versions.length,
          recentRuns: runs,
          failureCount: runs.filter((r) => r.status === 'failed' || r.status === 'stopped').length,
        };
      }),
    );
  }

  /** Validates and writes a skill atomically (plus optional metadata and version snapshot). Returns the saved skill. */
  async save({ name, description, body }: SkillInput, opts: SaveSkillOptions = {}): Promise<Skill> {
    const slug = skillSlug(name);
    if (!slug) throw new Error('A skill needs a name.');
    const desc = String(description || '').trim();
    if (desc.length < 10) throw new Error('A skill needs a description that says when to use it.');
    const text = String(body || '').trim();
    if (!text) throw new Error('A skill needs steps.');
    if (text.length > MAX_BODY) throw new Error(`Skill is too long (${text.length} chars, max ${MAX_BODY}).`);
    if (/(api[_-]?key|password|secret|token)\s*[:=]\s*\S{8,}/i.test(text)) {
      throw new Error('The skill looks like it contains a secret. Remove it and save again.');
    }

    const dir = this.dir(slug);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'SKILL.md');
    await atomicWrite(file, render({ name: slug, description: desc.slice(0, 1000), body: text }));

    const existingVersions = await this.listVersions(slug).catch(() => []);
    const nextVersion = existingVersions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
    const now = new Date().toISOString();

    let nextMeta: TeachSkillMeta | null = opts.meta ? { ...opts.meta, version: nextVersion, updatedAt: now } : null;
    if (nextMeta) {
      await atomicWrite(path.join(dir, 'teach.json'), JSON.stringify(nextMeta, null, 2));
    } else {
      nextMeta = await this.getMeta(slug);
    }

    // Archive snapshot in versions/
    const verId = `v${String(nextVersion).padStart(3, '0')}-${Date.now()}`;
    const verEntry: SkillVersionEntry = {
      id: verId,
      version: nextVersion,
      createdAt: now,
      note: opts.note || (nextVersion === 1 ? 'Initial version' : 'Updated skill'),
      name: slug,
      description: desc.slice(0, 1000),
      body: text,
      ...(nextMeta ? { meta: nextMeta } : {}),
    };
    const verDir = path.join(dir, 'versions');
    await atomicWrite(path.join(verDir, `${verId}.json`), JSON.stringify(verEntry, null, 2));
    await this._pruneVersions(verDir);

    return { name: slug, description: desc, body: text, path: file, updatedAt: now };
  }

  private async _pruneVersions(verDir: string): Promise<void> {
    try {
      const entries = (await fs.readdir(verDir)).filter((f) => f.endsWith('.json')).sort();
      if (entries.length <= MAX_VERSIONS) return;
      const toRemove = entries.slice(0, entries.length - MAX_VERSIONS);
      await Promise.all(toRemove.map((f) => fs.rm(path.join(verDir, f), { force: true })));
    } catch {
      /* ignore */
    }
  }

  async listVersions(name: string): Promise<SkillVersionEntry[]> {
    const slug = skillSlug(name);
    if (!slug) return [];
    const verDir = path.join(this.dir(slug), 'versions');
    let files: string[] = [];
    try {
      files = await fs.readdir(verDir);
    } catch {
      return [];
    }
    const items: SkillVersionEntry[] = [];
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(verDir, f), 'utf8');
        const parsed = JSON.parse(raw) as SkillVersionEntry;
        if (parsed && typeof parsed.version === 'number') items.push(parsed);
      } catch {
        /* ignore corrupt version file */
      }
    }
    return items.sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt));
  }

  async rollback(name: string, versionId: string): Promise<Skill> {
    const slug = skillSlug(name);
    if (!slug) throw new Error('A skill needs a name.');
    const safeId = assertSafeFilename(versionId);
    const versions = await this.listVersions(slug);
    const target = versions.find((v) => v.id === safeId);
    if (!target) throw new Error('That skill version was not found.');
    return this.save(
      { name: slug, description: target.description, body: target.body },
      { note: `Rolled back to v${target.version}`, meta: target.meta ?? null },
    );
  }

  async logRun(name: string, entry: Omit<SkillRunLogEntry, 'id' | 'skillName'>): Promise<SkillRunLogEntry> {
    const slug = skillSlug(name);
    if (!slug) throw new Error('A skill needs a name.');
    const runsFile = path.join(this.dir(slug), 'runs.jsonl');
    const full: SkillRunLogEntry = {
      id: `run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      skillName: slug,
      ...entry,
    };
    const existing = await this.listRuns(slug, MAX_RUNS - 1).catch(() => []);
    const ordered = [...existing.reverse(), full];
    await atomicWrite(runsFile, ordered.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return full;
  }

  async listRuns(name: string, limit = 20): Promise<SkillRunLogEntry[]> {
    const slug = skillSlug(name);
    if (!slug) return [];
    const runsFile = path.join(this.dir(slug), 'runs.jsonl');
    let raw = '';
    try {
      raw = await fs.readFile(runsFile, 'utf8');
    } catch {
      return [];
    }
    const items: SkillRunLogEntry[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        items.push(JSON.parse(trimmed) as SkillRunLogEntry);
      } catch {
        /* ignore malformed line */
      }
    }
    return items.reverse().slice(0, limit);
  }

  async saveKeyframes(name: string, sources: Array<{ filename: string; srcPath: string }>): Promise<string[]> {
    const slug = skillSlug(name);
    if (!slug) throw new Error('A skill needs a name.');
    const kfDir = path.join(this.dir(slug), 'keyframes');
    await fs.mkdir(kfDir, { recursive: true });
    const kept: string[] = [];
    for (const src of sources) {
      const safe = assertSafeFilename(src.filename);
      const dest = path.join(kfDir, safe);
      if (path.resolve(src.srcPath) !== path.resolve(dest)) {
        try {
          await fs.copyFile(src.srcPath, dest);
          kept.push(safe);
        } catch {
          /* skip missing source frame */
        }
      } else {
        kept.push(safe);
      }
    }
    // Clean up unreferenced old keyframes
    try {
      const keptSet = new Set(kept);
      const existing = await fs.readdir(kfDir);
      await Promise.all(
        existing.filter((f) => !keptSet.has(f)).map((f) => fs.rm(path.join(kfDir, f), { force: true })),
      );
    } catch {
      /* ignore */
    }
    return kept;
  }

  async getKeyframeDataUrl(name: string, filename: string): Promise<string | null> {
    const slug = skillSlug(name);
    if (!slug) return null;
    const safe = assertSafeFilename(filename);
    const file = path.join(this.dir(slug), 'keyframes', safe);
    try {
      const buf = await fs.readFile(file);
      const ext = path.extname(safe).toLowerCase();
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async remove(name: string): Promise<boolean> {
    const slug = skillSlug(name);
    if (!slug) return false;
    await fs.rm(this.dir(slug), { recursive: true, force: true });
    return true;
  }
}

/** Message asking the bot, in the thread where it learned the workflow, to write it down as a skill. */
export function buildSkillCaptureMessage({ hint = '' }: { hint?: string } = {}): string {
  return [
    'Save the workflow from this conversation as a reusable skill, so you can do it the same way next time without me explaining it again.',
    hint ? `What the skill is for: ${hint}` : '',
    '',
    'Write it as a SKILL.md document and reply with ONLY that document inside one ```markdown block. Do not create any files yourself.',
    'Format:',
    '```markdown',
    '---',
    'name: short-lowercase-hyphenated-name',
    'description: >-',
    '  Third person: what this skill does and exactly when to use it.',
    '---',
    '# Title',
    '## Steps',
    '1. ...',
    '## Check before finishing',
    '- How to verify each result is right (a command to run, a file to look at, a number to compare).',
    '## Ask first',
    '- Anything outward-facing or irreversible that needs my OK.',
    '```',
    '',
    'Rules: include every correction I made in this conversation as an explicit step or check. Use the exact tools, commands, accounts and file paths that worked. No passwords, tokens or personal data. Keep it short.',
  ]
    .filter((l) => l !== null)
    .join('\n');
}
