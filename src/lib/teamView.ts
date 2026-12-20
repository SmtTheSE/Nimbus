import { finished, waitsForUser, type TeamChat, type TeamNote } from '../../shared/team-chat.ts';
import type { Thread, ThreadMessage } from '../types.ts';

export const teamLive = (team?: TeamChat): boolean => team?.status === 'active' || team?.status === 'wrapping';

/** Who is doing what right now, one entry per bot at work. */
export function teamNow(team: TeamChat): { botId: string; text: string }[] {
  if (team.status === 'wrapping') return [{ botId: team.leadId, text: 'is putting the answer together' }];
  if (team.status !== 'active') return [];
  return team.jobs.filter((j) => !j.waitingOn || j.waitingOn === 'background').map((j) => {
    const title = team.pieces.find((p) => p.id === j.pieceId)?.title;
    const text = {
      name: 'is naming the group',
      talk: 'is reading the plan',
      work: title ? `is working on ${title}` : 'is working',
      review: title ? `is checking ${title}` : 'is checking',
      answer: 'is answering',
      decide: 'is deciding how to go on',
      whole: 'is checking that it all fits together',
    }[j.kind];
    return { botId: j.botId, text };
  });
}

/** One short line about a group: for its row in the list and the top of its chat. */
export function teamLine(team: TeamChat): string {
  const total = team.pieces.filter((p) => p.status !== 'dropped').length;
  const done = team.pieces.filter((p) => p.status === 'done').length;
  if (waitsForUser(team)) return 'Waiting for you';
  if (team.status === 'wrapping') return 'Writing the answer';
  if (team.status === 'active') return `${done} of ${total} done`;
  if (team.status === 'stopped') return 'Stopped';
  if (team.status === 'failed') return 'Not finished';
  const left = team.pieces.length - team.pieces.filter(finished).length;
  return left ? `${done} of ${total} done` : 'Done';
}

/** Groups for the list: the ones at work first, then the latest. */
export function groupThreads(threads: Thread[], teams: TeamChat[] = []): { thread: Thread; team?: TeamChat }[] {
  return threads
    .filter((t) => t.team?.role === 'group')
    .map((thread) => ({ thread, team: teams.find((t) => t.id === thread.team!.id) }))
    .sort((a, b) => Number(teamLive(b.team)) - Number(teamLive(a.team)) || (b.thread.updatedAt > a.thread.updatedAt ? 1 : -1));
}

/** The words of the link under a message that leads to another chat. */
export function teamLinkLabel(note: TeamNote): string {
  if (note.event === 'question') return 'Open to answer';
  if (note.event === 'result') return 'See the work';
  return 'Open the group';
}

/** A bot that writes again right away needs no second name above it. */
export function sameSpeaker(prev: ThreadMessage | undefined, msg: ThreadMessage): boolean {
  return Boolean(prev && msg.by && prev.by === msg.by && prev.team?.event !== 'event' && Date.parse(msg.createdAt) - Date.parse(prev.createdAt) < 5 * 60_000);
}
