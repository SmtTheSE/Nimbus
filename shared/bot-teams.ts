/**
 * Bot teams: layered business automation in one click. A lead bot (Chief of Staff) takes requests
 * from the person, splits the work, and hands each part to a specialist bot below it; specialists
 * prepare in review mode and the person approves anything that leaves the computer.
 *
 * Pure data over shared/bot-templates.ts. Adding a team adds the lead and each specialist as normal
 * bots (reusing one the person already added from the same template), so hand-offs by name work.
 */
import { botTemplate } from './bot-templates.ts';

export interface BotTeam {
  id: string;
  name: string;
  /** One line for the library card. */
  tagline: string;
  /** Who it is for, in plain words. */
  forWho: string;
  /** Template id of the lead the person talks to. */
  lead: string;
  /** Template ids of the specialists the lead hands work to. */
  members: string[];
  /** A good first request for the lead, prefilled after adding. */
  firstRun: string;
}

export const BOT_TEAMS: readonly BotTeam[] = Object.freeze([
  {
    id: 'business-team',
    name: 'Business team',
    tagline: 'A Chief of Staff who runs Sales, Marketing, Finance, Support and Operations for you.',
    forWho: 'Small businesses and solo founders who want the busywork handled, with a person approving what goes out.',
    lead: 'chief-of-staff',
    members: ['sales-follow-up', 'marketing-content', 'finance-reports', 'customer-support', 'ops-bottlenecks'],
    firstRun: 'Run my business day: check sales follow-ups, customer emails and money, hand each job to the right bot, and give me one short list of what needs my OK.',
  },
  {
    id: 'founder-office',
    name: "Founder's office",
    tagline: 'A Chief of Staff with Inbox, Meetings, Research and Docs, so your day runs itself.',
    forWho: 'Busy owners and managers who live in email, meetings and documents.',
    lead: 'chief-of-staff',
    members: ['inbox-manager', 'meeting-prep', 'research-analyst', 'docs-writer'],
    firstRun: 'Plan my day: sort my inbox, brief me on today\'s meetings, and give me one short list of what needs me.',
  },
]);

export function botTeam(id: string): BotTeam | undefined {
  return BOT_TEAMS.find((t) => t.id === id);
}

/** Every bot in a team, lead first, as templates. Throws on an unknown template id (caught by tests). */
export function teamTemplates(team: BotTeam) {
  return [team.lead, ...team.members].map((id) => {
    const t = botTemplate(id);
    if (!t) throw new Error(`Team ${team.id} uses unknown bot ${id}.`);
    return t;
  });
}
