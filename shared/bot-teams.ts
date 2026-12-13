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
    tagline: 'Five bots that run a business: Constraint, Creative, Deal and Brand, driven by your Chief of Staff.',
    forWho: 'Owners who want growth handled: find what holds the business back, win customers with content, close deals, and build demand.',
    lead: 'chief-of-staff',
    members: ['constraint-finder', 'creative-strategist', 'deal-manager', 'brand-builder'],
    firstRun: 'Run my business week: ask Constraint for the one thing holding us back, then have Creative, Deal and Brand each say what they will do about it, and give me one short list of what needs my OK.',
  },
  {
    id: 'back-office',
    name: 'Back office',
    tagline: 'A Chief of Staff with Finance, Support and Inbox, so the money and the customers are never left waiting.',
    forWho: 'Small businesses that lose hours to invoices, customer emails and a full inbox.',
    lead: 'chief-of-staff',
    members: ['finance-reports', 'customer-support', 'inbox-manager'],
    firstRun: 'Check my money and my customers: list unpaid invoices, draft replies to customer emails, and give me one short list of what needs my OK.',
  },
  {
    id: 'product-loop',
    name: 'Product feedback loop',
    tagline: 'Feedback collects what customers say, Bug Repro tries every bug, Support answers them, led by your Chief of Staff.',
    forWho: 'Teams shipping a product who want every complaint heard, every bug tried, and nothing lost in Slack.',
    lead: 'chief-of-staff',
    members: ['feedback-scout', 'bug-reproducer', 'customer-support'],
    firstRun: 'Run my feedback loop: have Feedback collect this week\'s complaints and ideas, have Bug Repro try the bugs, and give me one short list of briefs and what needs my OK.',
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
