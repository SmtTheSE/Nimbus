/**
 * Adds a bot from the library (shared/bot-templates.ts): the bot with its role and scope, the
 * integrations its job needs switched on (the rest off for this bot), and its suggested routines,
 * created switched off so nothing runs until the user turns it on.
 */
import { botTemplate, integrationWanted } from '../shared/bot-templates.ts';
import type { BotTemplate } from '../shared/bot-templates.ts';
import type { Project, Routine, Thread } from './store.ts';

export interface LibraryStore {
  createProject(input: { name: string; emoji: string; accent: string; description: string; instructions: string }): { project: Project; thread: Thread };
  updateProject(projectId: string, patch: Partial<Project>): Project | null;
  getState(): { projects: Project[] };
}

export interface LibraryRoutines {
  create(input: { name: string; prompt: string; projectId: string; dailyAt?: string; intervalMinutes?: number; enabled: boolean }): Routine;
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
    routines.create({ name: r.name, prompt: r.prompt, projectId: project.id, dailyAt: r.dailyAt, intervalMinutes: r.intervalMinutes, enabled: false })
  );
  return { project: updated, thread, routines: made, template };
}
