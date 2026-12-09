/**
 * Slash-command skill invocation (`/skill-name [args]`) for Nimbus Composer and Orchestrator.
 * Pure: shared between Studio UI autocomplete and backend prompt resolution.
 */

export interface SlashSkillSummary {
  name: string;
  description: string;
}

export interface SlashSkillMatch {
  skill: SlashSkillSummary;
  command: string;
  args: string;
  expandedPrompt: string;
}

export interface SlashSuggestion {
  command: string;
  label: string;
  description: string;
  kind: 'skill' | 'command';
}

/** Built-in slash commands that must never be shadowed by a skill name. */
export const RESERVED_SLASH_COMMANDS = new Set([
  'fast',
  'quick',
  'deep',
  'think',
  'max',
  'auto',
  'smart',
  'strict',
  'mcp',
  'sys',
  'apps',
  'help',
  'fanout',
  'follow-ups',
  'watch-pr',
  'watch-pr-ready',
  'unwatch-pr',
  'pr-watches',
  'pr-brief',
]);

export function bareSkillCommand(name: string): string {
  return name.trim().toLowerCase().replace(/^nimbus-/, '');
}

/**
 * Resolves a leading `/skill-name [optional instructions]` against the user's saved skills.
 * Returns null if the prompt is not a slash command, uses a reserved command, or matches no skill.
 */
export function parseSlashSkill(prompt: string, skills: readonly SlashSkillSummary[]): SlashSkillMatch | null {
  const m = /^\/([a-z0-9][a-z0-9_-]{0,60})(?:\s+([\s\S]*))?$/i.exec(prompt.trim());
  if (!m) return null;
  const rawCmd = m[1].toLowerCase();
  const bareCmd = bareSkillCommand(rawCmd);
  if (RESERVED_SLASH_COMMANDS.has(rawCmd) || RESERVED_SLASH_COMMANDS.has(bareCmd)) return null;
  const args = (m[2] || '').trim();

  const exact = skills.find((s) => {
    const full = s.name.toLowerCase();
    const bare = bareSkillCommand(s.name);
    return full === rawCmd || bare === rawCmd || bare === bareCmd;
  });
  if (!exact) return null;

  const command = `/${bareSkillCommand(exact.name)}`;
  const expandedPrompt = args
    ? `Use your "${exact.name}" skill for this request:\n${args}`
    : `Use your "${exact.name}" skill now.`;

  return { skill: exact, command, args, expandedPrompt };
}

/**
 * Autocomplete suggestions when the user starts typing `/` in the composer (before any space).
 * Shows saved skills and built-in work commands.
 */
export function matchSlashSuggestions(input: string, skills: readonly SlashSkillSummary[]): SlashSuggestion[] {
  const m = /^\/([a-z0-9_-]*)$/i.exec(input);
  if (!m) return [];
  const q = m[1].toLowerCase();

  const items: SlashSuggestion[] = skills.filter((s) => !RESERVED_SLASH_COMMANDS.has(bareSkillCommand(s.name))).map((s) => {
    const bare = bareSkillCommand(s.name);
    return {
      command: `/${bare}`,
      label: bare,
      description: s.description,
      kind: 'skill',
    };
  });

  items.push({
    command: '/fanout',
    label: 'fanout',
    description: 'Run parallel read-only sub-tasks and synthesize findings',
    kind: 'command',
  });

  items.push(...[
    { label: 'follow-ups', description: 'See blocked and running work in this chat' },
    { label: 'watch-pr', description: 'Watch CI for a GitHub pull request' },
    { label: 'unwatch-pr', description: 'Stop following a GitHub pull request' },
    { label: 'pr-watches', description: 'List active PR watches in this chat' },
    { label: 'pr-brief', description: 'Get a copyable CI investigation brief' },
    { label: 'watch-pr-ready', description: 'Wait for CI, approval, and a clean merge state' },
  ].map(({ label, description }): SlashSuggestion => ({ label, description, kind: 'command', command: `/${label}` })));
  if (!q) return items.slice(0, 8);
  return items
    .filter((it) => it.label.includes(q) || it.description.toLowerCase().includes(q))
    .sort((a, b) => Number(b.label.startsWith(q)) - Number(a.label.startsWith(q)) || a.label.localeCompare(b.label))
    .slice(0, 8);
}
