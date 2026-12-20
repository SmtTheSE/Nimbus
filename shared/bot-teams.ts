/**
 * Bot teams: layered a whole job in one click. A lead bot (Chief of Staff, or Tech Lead for software) takes requests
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
  /** Two sentences for its card and page: what it does together, and what reaches you. */
  about: string;
  /** How a job moves through the team, in order. */
  steps: { name: string; what: string }[];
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
    about: 'Finds the one thing holding the business back, then points content, sales and reputation at it. You talk to one bot and approve from one short list.',
    steps: [
      { name: 'Find what is in the way', what: 'Constraint reads your numbers and mail, and names the one place where work waits or money leaks.' },
      { name: 'Point everyone at it', what: 'Chief of Staff turns it into one job each: Creative writes, Deal follows up, Brand builds trust.' },
      { name: 'Work side by side', what: 'They share what they learn as they go, and nobody does the same piece twice.' },
      { name: 'Bring back one list', what: 'Chief of Staff checks it all, and you get what is done and what needs your OK.' },
    ],
    forWho: 'Owners who want growth handled: find what holds the business back, win customers with content, close deals, and build demand.',
    lead: 'chief-of-staff',
    members: ['constraint-finder', 'creative-strategist', 'deal-manager', 'brand-builder'],
    firstRun: 'Run my business week: ask Constraint for the one thing holding us back, then have Creative, Deal and Brand each say what they will do about it, and give me one short list of what needs my OK.',
  },
  {
    id: 'back-office',
    name: 'Back office',
    tagline: 'A Chief of Staff with Finance, Support and Inbox, so the money and the customers are never left waiting.',
    about: 'Keeps invoices, customers and mail moving while you do the real work. Nothing is paid or sent without you, and nothing waits unseen.',
    steps: [
      { name: 'Read what came in', what: 'Inbox sorts the mail, and sends invoices to Finance and questions to Support.' },
      { name: 'Do the routine part', what: 'Finance updates the money sheet, and Support drafts answers from your own docs.' },
      { name: 'Raise what is off', what: 'Overdue, charged twice, or an upset customer: it goes to the top.' },
      { name: 'Bring back one list', what: 'Chief of Staff puts it together: what to pay, what to send, and what can wait.' },
    ],
    forWho: 'Small businesses that lose hours to invoices, customer emails and a full inbox.',
    lead: 'chief-of-staff',
    members: ['finance-reports', 'customer-support', 'inbox-manager'],
    firstRun: 'Check my money and my customers: list unpaid invoices, draft replies to customer emails, and give me one short list of what needs my OK.',
  },
  {
    id: 'product-loop',
    name: 'Product feedback loop',
    tagline: 'Feedback collects what customers say, Bug Repro tries every bug, Support answers them, led by your Chief of Staff.',
    about: 'Turns what customers say into work your team can pick up. Every complaint is counted, every bug is tried, and every customer gets a drafted answer.',
    steps: [
      { name: 'Collect', what: 'Feedback reads mail and channels, and merges the same thing said ten ways.' },
      { name: 'Try it', what: 'Bug Repro follows the steps itself and keeps the proof, so nobody chases a ghost.' },
      { name: 'Answer', what: 'Support drafts a reply to the people who wrote, with what is known so far.' },
      { name: 'Hand over', what: 'Chief of Staff gives you one brief per problem: who should own it, and when it is done.' },
    ],
    forWho: 'Teams shipping a product who want every complaint heard, every bug tried, and nothing lost in Slack.',
    lead: 'chief-of-staff',
    members: ['feedback-scout', 'bug-reproducer', 'customer-support'],
    firstRun: 'Run my feedback loop: have Feedback collect this week\'s complaints and ideas, have Bug Repro try the bugs, and give me one short list of briefs and what needs my OK.',
  },
  {
    id: 'founder-office',
    name: "Founder's office",
    tagline: 'A Chief of Staff with Inbox, Meetings, Research and Docs, so your day runs itself.',
    about: 'Gets your day ready before you do: mail sorted, meetings briefed, questions looked up and documents drafted. You start with one short list.',
    steps: [
      { name: 'Clear the mail', what: 'Inbox finds what needs you, and drafts the replies.' },
      { name: 'Prepare the meetings', what: 'Meetings briefs each one, and asks Research about anyone new.' },
      { name: 'Write it down', what: 'Docs turns notes and decisions into a document people can read.' },
      { name: 'Start the day', what: 'Chief of Staff puts it in order and says what matters most today.' },
    ],
    forWho: 'Busy owners and managers who live in email, meetings and documents.',
    lead: 'chief-of-staff',
    members: ['inbox-manager', 'meeting-prep', 'research-analyst', 'docs-writer'],
    firstRun: 'Plan my day: sort my inbox, brief me on today\'s meetings, and give me one short list of what needs me.',
  },
  {
    id: 'software-team',
    name: 'Software team',
    tagline: 'A Tech Lead with Frontend, Backend, Reviewer and QA, who build side by side and check each other.',
    about: 'Builds a feature the way a good team does: planned, split, written side by side, reviewed and tested. You get a branch that works, and you decide what is merged.',
    steps: [
      { name: 'Agree the plan', what: 'Tech Lead reads your code, splits the job, and settles which files each piece owns and what passes between them.' },
      { name: 'Build side by side', what: 'Frontend and Backend work at the same time, each on its own branch in its own folder, away from yours.' },
      { name: 'Check each other', what: 'Reviewer looks for bugs, and QA runs it and tries to break it. Problems go back with the steps to see them.' },
      { name: 'Bring it together', what: 'Tech Lead joins the branches, runs every check again, and shows you what it does and what is still open.' },
    ],
    forWho: 'Developers and small product teams who want features and fixes built, reviewed and tested while they do something else.',
    lead: 'tech-lead',
    members: ['frontend-engineer', 'backend-engineer', 'code-reviewer', 'test-engineer'],
    firstRun: 'Look at my project, then pick one small improvement that needs both the screen and the logic. Show me the plan with who does what. Once I say yes, have the team build, review and test it on a branch. Ask me for the folder if you don\'t know it.',
  },
  {
    id: 'ship-team',
    name: 'Ship and maintain',
    tagline: 'A Tech Lead with Security, Bug Repro, Reviewer and DevOps, who keep what you shipped healthy.',
    about: 'Looks after the software you already have: bugs tried and fixed, builds green, holes closed, releases prepared. Nothing is pushed or released without your yes.',
    steps: [
      { name: 'See what is wrong', what: 'Bug Repro tries new reports, DevOps reads failing builds, and Security checks what changed.' },
      { name: 'Put it in order', what: 'Tech Lead ranks it by who it hurts, and gives each fix one owner and a branch.' },
      { name: 'Fix and review', what: 'Each fix comes with a test that failed before it. Reviewer checks the cause is gone, not only the sign.' },
      { name: 'Get it ready', what: 'DevOps writes the notes and the way back, and Tech Lead brings you one release to say yes to.' },
    ],
    forWho: 'Anyone with software people already use, who wants fewer surprises and calmer releases.',
    lead: 'tech-lead',
    members: ['security-reviewer', 'bug-reproducer', 'code-reviewer', 'release-engineer'],
    firstRun: 'Give my project a health check: failing builds, open bugs, security holes and what is waiting for review. Give me one list, worst first, with who should fix each. Change nothing yet. Ask me for the folder if you don\'t know it.',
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
