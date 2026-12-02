import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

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

export function skillsRoot() {
  return process.env.NIMBUS_SKILLS_DIR || path.join(os.homedir(), '.gemini', 'config', 'skills');
}

export function skillSlug(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(/^nimbus-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return base ? `${SKILL_PREFIX}${base}` : '';
}

/** Parses SKILL.md text: YAML-ish frontmatter (name, description, single or folded line) + body. */
export function parseSkillMarkdown(text = '') {
  const m = /^\s*---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const meta = {};
  let key = null;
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
export function extractSkillFromReply(reply = '') {
  const fences = [...reply.matchAll(/```(?:markdown|md|skill)?\s*\n([\s\S]*?)\n```/g)].map((f) => f[1]);
  for (const candidate of [...fences, reply]) {
    const parsed = parseSkillMarkdown(candidate);
    if (parsed) return parsed;
  }
  return null;
}

function render({ name, description, body }) {
  const desc = description.replace(/\s+/g, ' ').trim();
  return `---\nname: ${name}\ndescription: >-\n  ${desc}\n---\n\n${body.trim()}\n`;
}

export class SkillStore {
  constructor(root = skillsRoot()) {
    this.root = root;
  }

  dir(name) {
    return path.join(this.root, name);
  }

  async list() {
    let entries = [];
    try {
      entries = await fs.readdir(this.root, { withFileTypes: true });
    } catch {
      return [];
    }
    const out = [];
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

  async get(name) {
    return (await this.list()).find((s) => s.name === skillSlug(name)) || null;
  }

  /** Validates and writes a skill atomically. Returns the saved skill. */
  async save({ name, description, body }) {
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
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, render({ name: slug, description: desc.slice(0, 1000), body: text }), 'utf8');
    await fs.rename(tmp, file);
    return { name: slug, description: desc, body: text, path: file, updatedAt: new Date().toISOString() };
  }

  async remove(name) {
    const slug = skillSlug(name);
    if (!slug) return false;
    await fs.rm(this.dir(slug), { recursive: true, force: true });
    return true;
  }
}

/** Message asking the bot, in the thread where it learned the workflow, to write it down as a skill. */
export function buildSkillCaptureMessage({ hint = '' } = {}) {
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
