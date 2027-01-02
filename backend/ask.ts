/**
 * Asking a bot a question whose answer Nimbus reads, not the user: mail checks and the Initiative
 * scan. Each asker gets its own Antigravity conversation (`threadKey`), separate from the user's
 * threads, on the fast model. The answer is untrusted text until a parser accepts it.
 */
import type { AntigravityBot } from './antigravity-bot/bot.ts';
import type { Project } from './store.ts';

export interface AskInput {
  projectId: string;
  /** Conversation for this kind of question, e.g. `initiative:<projectId>`. */
  threadKey: string;
  prompt: string;
}

export interface AskResult {
  text: string;
  /** Plan tokens the turn used (input + output). */
  tokens: number;
  /** The bot was still working when the turn ended: this is not its answer, which lands later. */
  pending?: boolean;
}

export type Ask = (input: AskInput) => Promise<AskResult>;

/** The first JSON object in a reply, also inside a ```json fence. Null when there is none. */
export function firstJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** The Ask the app and the background runner use: one fast-model turn in the bot's own role and scope. */
export function antigravityAsk(agBot: Pick<AntigravityBot, 'runTurn'>, getProjects: () => Project[]): Ask {
  return async ({ projectId, threadKey, prompt }) => {
    const project = getProjects().find((p) => p.id === projectId);
    const res = await agBot.runTurn({
      threadKey,
      prompt,
      botName: project?.name || 'Nimbus',
      instructions: project?.instructions || '',
      scope: project?.scope?.length ? project.scope : null,
      routing: 'fast',
      title: `Nimbus check · ${project?.name || 'Nimbus'}`,
    });
    return { text: res.text, tokens: (res.tokens?.input || 0) + (res.tokens?.output || 0), pending: Boolean(res.pending) };
  };
}
