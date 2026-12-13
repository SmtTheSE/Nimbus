/**
 * Bots made from a template keep the template's text, which names the bot and its teammates by the
 * template's names ("You are Creative", "Start from Constraint's answer"). Once the user renames a bot
 * (Creative → Jenny), every bot should say Jenny: when it talks about itself, hands work over or
 * mentions a teammate. Folder paths such as ~/Documents/Nimbus/Creative stay as they are.
 */
import { botTemplate } from './bot-templates.ts';

export interface Rename {
  from: string;
  to: string;
}

/** The template names the user has replaced, for the bots they have now. */
export function renamedBots(projects: ReadonlyArray<{ name?: string; templateId?: string }>): Rename[] {
  const names = new Set(projects.map((p) => (p.name || '').trim()).filter(Boolean));
  const out: Rename[] = [];
  for (const p of projects) {
    const from = p.templateId ? botTemplate(p.templateId)?.name : undefined;
    const to = (p.name || '').trim();
    // Another bot still called by the template name keeps it
    if (!from || !to || from === to || names.has(from)) continue;
    out.push({ from, to });
  }
  return out;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text with each template name swapped for the name the user gave that bot. */
export function withOwnNames(text: string, renames: readonly Rename[]): string {
  let out = text;
  for (const { from, to } of renames) {
    // A whole word, not part of a path or another word
    out = out.replace(new RegExp(`(?<![\\w/~.-])${escapeRe(from)}(?![\\w/-])`, 'g'), to);
  }
  return out;
}
