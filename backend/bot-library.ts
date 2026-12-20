/**
 * Adds a bot from the library (shared/bot-templates.ts): the bot with its role and scope, the
 * integrations its job needs switched on (the rest off for this bot), and its suggested routines,
 * created switched off so nothing runs until the user turns it on.
 */
import { botTemplate, currentInstructions, currentScope, integrationWanted } from '../shared/bot-templates.ts';
import type { BotTemplate } from '../shared/bot-templates.ts';
import { botTeam, teamTemplates } from '../shared/bot-teams.ts';
import { parseBotCard } from '../shared/bot-card.ts';
import type { Project, Routine, Thread } from './store.ts';
import type { Schedule } from '../shared/schedule.ts';

export interface LibraryStore {
  createProject(input: { name: string; emoji: string; accent: string; description: string; instructions: string }): { project: Project; thread: Thread };
  updateProject(projectId: string, patch: Partial<Project>): Project | null;
  getState(): { projects: (Project & { templateId?: string })[] };
}

export interface LibraryRoutines {
  create(input: { name: string; prompt: string; projectId: string; schedule: Schedule; enabled: boolean }): Routine;
}

export interface AddedBot {
  project: Project;
  thread: Thread;
  routines: Routine[];
  template: BotTemplate;
}

/** A name not taken yet: "Inbox", then "Inbox 2", ... */
function freeName(base: string, taken: string[]): string {
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!lower.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

export function addBotFromTemplate(
  templateId: string,
  { store, routines, integrations = [] }: { store: LibraryStore; routines: LibraryRoutines; integrations?: { id: string; name?: string; category?: string }[] }
): AddedBot {
  const template = botTemplate(templateId);
  if (!template) throw new Error(`No bot called "${templateId}" in the library.`);
  const name = freeName(template.name, store.getState().projects.map((p) => p.name));
  const { project, thread } = store.createProject({
    name,
    emoji: template.emoji,
    accent: template.accent,
    description: template.tagline,
    instructions: template.instructions,
  });
  const disabledIntegrationIds = integrations.filter((i) => !integrationWanted(template, i)).map((i) => i.id);
  const updated = store.updateProject(project.id, { templateId: template.id, scope: [...template.scope], disabledIntegrationIds }) || project;
  const made = template.routines.map((r) =>
    routines.create({ name: r.name, prompt: r.prompt, projectId: project.id, schedule: r.schedule, enabled: false })
  );
  return { project: updated, thread, routines: made, template };
}

/** Gives library bots added by an earlier version their playbooks and what their job covers now. What the person edited is left alone. */
export function giveBotsTheirPlaybooks(store: Pick<LibraryStore, 'getState' | 'updateProject'>): string[] {
  const done: string[] = [];
  for (const bot of store.getState().projects) {
    const instructions = currentInstructions(bot.templateId, bot.instructions);
    const scope = currentScope(bot.templateId, bot.scope);
    if (!instructions && !scope) continue;
    store.updateProject(bot.id, { ...(instructions ? { instructions } : {}), ...(scope ? { scope } : {}) });
    done.push(bot.name);
  }
  return done;
}

export interface AddedTeam {
  /** The lead the person talks to. */
  lead: AddedBot | { project: Project; thread: Thread | null; routines: Routine[]; template: BotTemplate };
  /** Bot names added now, and bot names that were already there and joined the team. */
  added: string[];
  reused: string[];
  firstRun: string;
}

/**
 * Adds a whole team: the lead and each specialist. A bot the person already added from the same
 * template joins the team as it is (no "Sales 2"), so the lead's hand-offs by name reach it.
 */
export function addTeamFromTemplate(
  teamId: string,
  deps: { store: LibraryStore; routines: LibraryRoutines; integrations?: { id: string; name?: string; category?: string }[] }
): AddedTeam {
  const team = botTeam(teamId);
  if (!team) throw new Error(`No team called "${teamId}" in the library.`);
  const added: string[] = [];
  const reused: string[] = [];
  let lead: AddedTeam['lead'] | null = null;
  for (const template of teamTemplates(team)) {
    const existing = deps.store.getState().projects.find((p) => p.templateId === template.id);
    if (existing) {
      reused.push(existing.name);
      if (template.id === team.lead) lead = { project: existing, thread: null, routines: [], template };
      continue;
    }
    const bot = addBotFromTemplate(template.id, deps);
    added.push(bot.project.name);
    if (template.id === team.lead) lead = bot;
  }
  return { lead: lead!, added, reused, firstRun: team.firstRun };
}

export interface AddedFromCard {
  project: Project;
  thread: Thread;
  routines: Routine[];
}

/**
 * Adds a bot someone shared as a link (shared/bot-card.ts). The card is checked again here, so the
 * renderer can't slip anything past it. The bot is marked as coming from a link, and its routines
 * are created switched off: nothing a stranger wrote runs until the person turns it on.
 */
export function addBotFromCard(raw: unknown, { store, routines }: { store: LibraryStore; routines: LibraryRoutines }): AddedFromCard {
  const card = parseBotCard(raw);
  const name = freeName(card.name, store.getState().projects.map((p) => p.name));
  const { project, thread } = store.createProject({
    name,
    emoji: card.emoji,
    accent: card.accent,
    description: card.tagline,
    instructions: card.instructions,
  });
  const updated = store.updateProject(project.id, { templateId: 'shared-link', scope: [...card.scope] }) || project;
  const made = card.routines.map((r) => routines.create({ name: r.name, prompt: r.prompt, projectId: project.id, schedule: r.schedule, enabled: false }));
  return { project: updated, thread, routines: made };
}
