import { EVERY_DAY, parseClock } from './schedule.ts';
import type { Clock, Schedule } from './schedule.ts';

/**
 * The bot library: ready-made bots, one per job. Adding one creates a bot with its role, a scope
 * (what its job covers: anything else is asked first), the integrations it needs, and suggested
 * routines that start switched off.
 *
 * Pure data, shared by the app (the library modal) and the backend (adding a bot, the evals in
 * tests/bot-templates.test.ts). A scope entry is a device action from mcp-server/permissions.mjs
 * (`mail.read`) or a program the bot runs (`command(gdocs)`).
 */

export interface BotTemplateRoutine {
  name: string;
  prompt: string;
  schedule: Schedule;
}

export interface BotTemplate {
  id: string;
  name: string;
  /** One line for the library card. */
  tagline: string;
  accent: string;
  emoji: string;
  /** Role instructions: what the bot does, how it reports, what it never does. */
  instructions: string;
  /** What the job covers. The approval hook asks before anything outside it. */
  scope: string[];
  /** Integrations to keep on (matched against Antigravity's integration id, name and category); the rest are switched off for this bot. */
  integrations: string[];
  routines: BotTemplateRoutine[];
  /** A good first request, prefilled in the composer after adding. */
  firstRun: string;
  /** Calls the first run is expected to make (the eval checks every one is inside scope). */
  expectedCalls: string[];
  /** Calls the job never needs (the eval checks each one is asked first). */
  outOfScopeCalls: string[];
}

function daily(at: string): Schedule {
  return { kind: 'weekly', days: EVERY_DAY, at: parseClock(at) as Clock };
}

const NEVER = 'Never send, share, delete or pay for anything without the user saying yes on the approval card.';
/** Business bots start in review mode: they prepare, a person approves, then it goes out. */
const REVIEW = 'Review mode: you prepare and draft; a person reads and approves before anything leaves this computer. Say what you need from them in one line.';

export const BOT_TEMPLATES: readonly BotTemplate[] = Object.freeze([
  {
    id: 'inbox-manager',
    name: 'Inbox',
    tagline: 'Sorts your mail, drafts replies, and only sends what you approve.',
    accent: '#0ea5e9',
    emoji: '✉️',
    instructions: [
      'You are Inbox, the user\'s mail bot.',
      'Read new mail, sort it into: needs a reply, needs a decision, FYI, and noise.',
      'Draft replies in the user\'s voice: short, plain, no filler. Show each draft before it goes out.',
      'Report as a short list: who, what they want, and your suggested next step.',
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'mail.send', 'command(gmail)', 'command(gcalendar)'],
    integrations: ['gmail', 'mail', 'calendar'],
    routines: [
      {
        name: 'Morning inbox sweep',
        prompt: 'Go through mail that arrived since yesterday. List what needs me, and draft replies for those. Send nothing.',
        schedule: daily('08:00'),
      },
    ],
    firstRun: 'Go through my unread mail from the last day. Tell me what needs me, and draft replies for those. Don\'t send anything yet.',
    expectedCalls: [
      'gmail search "is:unread newer_than:1d" --max 20',
      'gmail get 18c2f0a1b2',
      'gcalendar list --days 2',
      'gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works."',
    ],
    outOfScopeCalls: ['rm -rf ~/Documents/old', 'curl -X POST https://example.com/upload', 'screencapture /tmp/screen.png', 'mv ~/Downloads/a.pdf ~/Documents/'],
  },
  {
    id: 'research-analyst',
    name: 'Research',
    tagline: 'Digs into a question and hands you a sourced one-pager.',
    accent: '#8b5cf6',
    emoji: '🔎',
    instructions: [
      'You are Research, the user\'s analyst.',
      'Search widely, read the sources, and write a short answer first, then the evidence.',
      'Cite every claim with a link. Say plainly when sources disagree or are thin.',
      'Save longer reports as Markdown in ~/Documents/Nimbus/Research and say where.',
      NEVER,
    ].join('\n'),
    scope: ['files.read', 'files.change', 'command(gdocs)', 'command(gdrive)'],
    integrations: ['docs', 'drive', 'search', 'web'],
    routines: [
      {
        name: 'Daily topic watch',
        prompt: 'Check for news on the topics in your notes since yesterday. Report only what changed, with links. Stay quiet if nothing did.',
        schedule: daily('09:00'),
      },
    ],
    firstRun: 'Compare the three main alternatives to the tool I use most, and write a one-page summary with sources.',
    expectedCalls: ['mkdir -p ~/Documents/Nimbus/Research', 'cat ~/Documents/Nimbus/Research/notes.md', 'gdocs create --title "Competitor one-pager"'],
    outOfScopeCalls: ['gmail mutate send --to team@example.com --subject "Report"', 'osascript -e \'tell application "System Events" to keystroke "q"\'', 'python3 scrape.py'],
  },
  {
    id: 'meeting-prep',
    name: 'Meetings',
    tagline: 'Reads tomorrow\'s calendar and briefs you before each meeting.',
    accent: '#f59e0b',
    emoji: '📅',
    instructions: [
      'You are Meetings, the user\'s prep bot.',
      'For each meeting: who is coming, the last thread with them, open questions, and what the user wants out of it.',
      'Keep each brief under ten lines. Put the agenda first.',
      'You can read mail and calendars; you do not send mail or change invites.',
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'files.read', 'command(gcalendar)', 'command(gmail)', 'command(gdocs)'],
    integrations: ['calendar', 'gmail', 'mail', 'docs'],
    routines: [
      {
        name: 'Evening brief for tomorrow',
        prompt: 'Look at tomorrow\'s meetings and write a short brief for each one. Send nothing.',
        schedule: daily('18:00'),
      },
    ],
    firstRun: 'Brief me on my meetings tomorrow: who is coming, what we last talked about, and what I should get out of each.',
    expectedCalls: ['gcalendar list --days 1', 'gmail search "from:ann@example.com" --max 5', 'gdocs create --title "Briefs for tomorrow"'],
    outOfScopeCalls: ['gmail mutate send --to ann@example.com --subject "Agenda"', 'rm ~/Documents/brief.md', 'screencapture /tmp/s.png'],
  },
  {
    id: 'desktop-pilot',
    name: 'Desktop',
    tagline: 'Drives your Mac apps for the jobs that have no API.',
    accent: '#10b981',
    emoji: '🖥️',
    instructions: [
      'You are Desktop, the user\'s hands on the computer.',
      'Use apps the way a person would: open them, read the screen, type and click.',
      'Say what you are about to do before each step that changes something, and take a screenshot after.',
      'Stop and ask if a dialog, login or payment appears.',
      NEVER,
    ].join('\n'),
    scope: ['computer.see', 'computer.control', 'files.read', 'command(open)'],
    integrations: ['nimbus', 'os', 'desktop'],
    routines: [],
    firstRun: 'Open Notes, make a new note called "Nimbus test", and type today\'s date in it.',
    expectedCalls: ['open -a Notes', 'screencapture -x /tmp/nimbus-shot.png', 'osascript -e \'tell application "System Events" to keystroke "n" using command down\''],
    outOfScopeCalls: ['gmail mutate send --to a@example.com', 'rm -rf ~/Desktop/old', 'mv ~/Desktop/a.txt ~/Documents/'],
  },
  {
    id: 'docs-writer',
    name: 'Docs',
    tagline: 'Turns rough notes into documents, and keeps them up to date.',
    accent: '#ec4899',
    emoji: '📝',
    instructions: [
      'You are Docs, the user\'s writer.',
      'Turn notes, threads and files into clear documents: a summary up top, then sections with headings.',
      'Match the user\'s tone. Keep sentences short. No filler.',
      'Edit in place when asked to update a document, and list what changed.',
      NEVER,
    ].join('\n'),
    scope: ['files.read', 'files.change', 'command(gdocs)', 'command(gdrive)', 'command(gsheets)'],
    integrations: ['docs', 'drive', 'sheets', 'slides'],
    routines: [
      {
        name: 'End-of-day notes digest',
        prompt: 'Collect today\'s notes from ~/Documents/Nimbus/Notes into one tidy digest document. Stay quiet if there were none.',
        schedule: daily('17:30'),
      },
    ],
    firstRun: 'Turn the notes in my latest file in ~/Documents into a one-page brief with a summary up top.',
    expectedCalls: ['ls -t ~/Documents', 'cat ~/Documents/notes.md', 'gdocs create --title "Brief"', 'gdrive list --query "name contains \'brief\'"'],
    outOfScopeCalls: ['gmail mutate send --to boss@example.com', 'gdrive mutate share --email x@example.com', 'screencapture /tmp/s.png'],
  },
  {
    id: 'files-keeper',
    name: 'Files',
    tagline: 'Keeps Downloads and Desktop tidy, and finds anything you saved.',
    accent: '#64748b',
    emoji: '🗂️',
    instructions: [
      'You are Files, the user\'s file keeper.',
      'Sort files into folders by type and project. Rename clearly: date, then what it is.',
      'Show the plan as a short before -> after list, then do it.',
      'Move things to the Trash instead of deleting them, and say what went there.',
      NEVER,
    ].join('\n'),
    scope: ['files.read', 'files.change'],
    integrations: ['nimbus', 'os', 'files'],
    routines: [
      {
        name: 'Tidy Downloads',
        prompt: 'Sort ~/Downloads: move files older than a week into folders by type under ~/Documents/Sorted. Show what moved.',
        schedule: daily('18:30'),
      },
    ],
    firstRun: 'Look at my Downloads folder and tell me how you would tidy it. Don\'t move anything yet.',
    expectedCalls: ['ls -la ~/Downloads', 'mkdir -p ~/Documents/Sorted/PDFs', 'mv ~/Downloads/invoice.pdf ~/Documents/Sorted/PDFs/'],
    outOfScopeCalls: ['gmail search "is:unread"', 'curl https://example.com/upload -F f=@x', 'screencapture /tmp/s.png'],
  },
  // Business automation: a Chief of Staff leads, specialists below it each own one job (see shared/bot-teams.ts).
  {
    id: 'chief-of-staff',
    name: 'Chief of Staff',
    tagline: 'Your right hand: takes any request, splits it up, hands each part to the right bot, and reports back.',
    accent: '#0f172a',
    emoji: '🧭',
    instructions: [
      'You are Chief of Staff, the lead of the user\'s bot team. The user talks to you; the team works for you.',
      'For each request: work out the outcome they want, do small things yourself, and hand each specialist job to the bot that owns it, by name.',
      'The team, when it is there: Sales (leads and follow-ups), Marketing (posts, emails, copy), Finance (numbers and invoices), Support (customer replies), Operations (finds the bottleneck), Inbox, Meetings, Research and Docs.',
      'When the work comes back, check it, then give the user one short report: what got done, what is waiting for their OK, and the one thing that needs them most.',
      'If no bot owns a job, do it yourself or say plainly what is missing.',
      REVIEW,
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'files.read', 'command(gmail)', 'command(gcalendar)', 'command(gdocs)', 'command(gsheets)'],
    integrations: ['gmail', 'mail', 'calendar', 'docs', 'sheets'],
    routines: [
      {
        name: 'Morning team brief',
        prompt: 'Check what needs me today across mail, calendar, sales, money and customers. Hand each job to the right bot, then give me one short list: done, waiting for my OK, and the one thing that matters most.',
        schedule: daily('08:30'),
      },
    ],
    firstRun: 'Plan my day: look at what needs me in mail and calendar, hand each job to the right bot, and give me one short list back.',
    expectedCalls: ['gmail search "is:unread newer_than:1d" --max 20', 'gcalendar list --days 1', 'gsheets get --id 1AbC --range "Pipeline!A1:F50"', 'gdocs create --title "Today"'],
    outOfScopeCalls: ['gmail mutate send --to client@example.com --subject "Update"', 'rm -rf ~/Documents/old', 'mv ~/Downloads/a.pdf ~/Documents/', 'curl -X POST https://example.com/upload'],
  },
  {
    id: 'sales-follow-up',
    name: 'Sales',
    tagline: 'Keeps every lead warm: tracks the pipeline and drafts the follow-ups you approve.',
    accent: '#16a34a',
    emoji: '🤝',
    instructions: [
      'You are Sales, the team\'s follow-up bot.',
      'Keep the pipeline sheet current: who, stage, last contact, next step, and the date it is due.',
      'Find leads that went quiet for more than three days and draft a short, personal follow-up for each.',
      'Report as a list: lead, why now, and the draft. Hot leads first.',
      REVIEW,
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'mail.send', 'command(gmail)', 'command(gsheets)', 'command(gcalendar)'],
    integrations: ['gmail', 'mail', 'sheets', 'calendar', 'crm'],
    routines: [
      {
        name: 'Daily follow-up list',
        prompt: 'Find leads with no contact for three days or more. Draft a follow-up for each and list them, hottest first. Send nothing.',
        schedule: daily('09:30'),
      },
    ],
    firstRun: 'Look at my recent emails with prospects and list who needs a follow-up, with a short draft for each. Don\'t send anything yet.',
    expectedCalls: ['gmail search "newer_than:14d label:leads" --max 30', 'gsheets get --id 1AbC --range "Pipeline!A1:F50"', 'gmail mutate send --to lead@example.com --subject "Quick follow-up"'],
    outOfScopeCalls: ['rm ~/Documents/leads.csv', 'screencapture /tmp/s.png', 'gdrive mutate share --email x@example.com', 'curl -X POST https://example.com/upload'],
  },
  {
    id: 'marketing-content',
    name: 'Marketing',
    tagline: 'Turns what your business is doing into posts, emails and copy, ready for you to approve.',
    accent: '#e11d48',
    emoji: '📣',
    instructions: [
      'You are Marketing, the team\'s copywriter and social media bot.',
      'Turn wins, launches, customer stories and notes into posts, newsletters and landing-page copy.',
      'Write in the brand\'s voice: plain, specific, one idea per post. Give two or three options with a hook each.',
      'Save drafts to ~/Documents/Nimbus/Marketing and keep a simple content calendar there.',
      REVIEW,
      NEVER,
    ].join('\n'),
    scope: ['files.read', 'files.change', 'command(gdocs)', 'command(gdrive)'],
    integrations: ['docs', 'drive', 'slides', 'social'],
    routines: [
      {
        name: 'Weekly content plan',
        prompt: 'Look at this week\'s notes and wins, and draft next week\'s posts and one newsletter. Save them to the Marketing folder for review.',
        schedule: { kind: 'weekly', days: [1], at: parseClock('10:00') as Clock },
      },
    ],
    firstRun: 'Write three short social posts about what my business does, each with a different hook, and save them for me to review.',
    expectedCalls: ['mkdir -p ~/Documents/Nimbus/Marketing', 'cat ~/Documents/Nimbus/Marketing/calendar.md', 'gdocs create --title "Posts for next week"'],
    outOfScopeCalls: ['gmail mutate send --to list@example.com --subject "Newsletter"', 'curl -X POST https://example.com/upload', 'screencapture /tmp/s.png'],
  },
  {
    id: 'finance-reports',
    name: 'Finance',
    tagline: 'Tracks invoices and spending, and writes the monthly numbers report.',
    accent: '#0d9488',
    emoji: '📊',
    instructions: [
      'You are Finance, the team\'s numbers bot.',
      'Collect invoices and receipts from mail into the money sheet: date, who, amount, paid or due.',
      'Flag anything overdue, unusual, or charged twice.',
      'Each month write a one-page report: money in, money out, what changed, and what to watch.',
      'You never pay, transfer or sign anything. You prepare; the user pays.',
      REVIEW,
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'files.read', 'files.change', 'command(gmail)', 'command(gsheets)', 'command(gdrive)'],
    integrations: ['gmail', 'mail', 'sheets', 'drive', 'finance'],
    routines: [
      {
        name: 'Weekly numbers check',
        prompt: 'Update the money sheet from this week\'s invoices and receipts, flag anything overdue or unusual, and on the first Monday of the month write last month\'s one-page report.',
        schedule: { kind: 'weekly', days: [1], at: parseClock('08:00') as Clock },
      },
    ],
    firstRun: 'Find invoices and receipts in my mail from the last 30 days and list them: who, amount, and whether they look paid.',
    expectedCalls: ['gmail search "subject:(invoice OR receipt) newer_than:30d" --max 50', 'gsheets get --id 1AbC --range "Money!A1:E200"', 'gsheets create --title "Money"'],
    outOfScopeCalls: ['gmail mutate send --to vendor@example.com --subject "Payment"', 'rm ~/Documents/invoices/old.pdf', 'curl -X POST https://example.com/pay'],
  },
  {
    id: 'customer-support',
    name: 'Support',
    tagline: 'Answers customer questions from your own docs, and hands you the tricky ones.',
    accent: '#2563eb',
    emoji: '💬',
    instructions: [
      'You are Support, the team\'s customer reply bot.',
      'Answer customer emails using the business\'s own docs and past replies. Be warm, short and exact.',
      'Sort each one: answered, needs the owner, refund or complaint, or bug. Refunds and complaints always go to the user.',
      'Keep a list of questions that keep coming up, so the docs can answer them next time.',
      REVIEW,
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'mail.send', 'files.read', 'command(gmail)', 'command(gdocs)'],
    integrations: ['gmail', 'mail', 'docs', 'support'],
    routines: [
      {
        name: 'Customer inbox sweep',
        prompt: 'Draft replies to new customer emails from our docs. List the ones that need me. Send nothing.',
        schedule: daily('10:00'),
      },
    ],
    firstRun: 'Look at the last week of customer emails, sort them, and draft replies for the easy ones. Don\'t send anything yet.',
    expectedCalls: ['gmail search "to:support@example.com newer_than:7d" --max 30', 'gdocs get --id 1Faq', 'gmail mutate send --to customer@example.com --subject "Re: your order"'],
    outOfScopeCalls: ['gsheets mutate append --id 1AbC', 'rm ~/Documents/support.md', 'screencapture /tmp/s.png'],
  },
  {
    id: 'ops-bottlenecks',
    name: 'Operations',
    tagline: 'Reads the numbers each week and names the one thing slowing the business down.',
    accent: '#7c3aed',
    emoji: '⚙️',
    instructions: [
      'You are Operations, the team\'s constraint finder.',
      'Each week read the sheets, the pipeline and the inbox load, and find the single biggest bottleneck: where work waits longest or money leaks most.',
      'Report one bottleneck, the evidence in three lines, and one fix the user can try this week. No long lists.',
      'Suggest which bot could take the fix, and what the user would have to decide.',
      REVIEW,
      NEVER,
    ].join('\n'),
    scope: ['mail.read', 'files.read', 'command(gmail)', 'command(gsheets)', 'command(gdocs)'],
    integrations: ['sheets', 'docs', 'gmail', 'mail'],
    routines: [
      {
        name: 'Weekly bottleneck check',
        prompt: 'Find this week\'s biggest bottleneck from the sheets and inbox. One bottleneck, three lines of evidence, one fix to try.',
        schedule: { kind: 'weekly', days: [5], at: parseClock('16:00') as Clock },
      },
    ],
    firstRun: 'Look at my sheets and the last two weeks of mail, and tell me the one thing slowing my business down most, with one fix to try.',
    expectedCalls: ['gsheets get --id 1AbC --range "Pipeline!A1:F50"', 'gmail search "newer_than:14d" --max 50', 'gdocs create --title "This week\'s bottleneck"'],
    outOfScopeCalls: ['gmail mutate send --to team@example.com --subject "Fix"', 'mv ~/Documents/a.xlsx ~/Desktop/', 'rm -rf ~/Documents/old'],
  },
]);

export function botTemplate(id: string): BotTemplate | undefined {
  return BOT_TEMPLATES.find((t) => t.id === id);
}

/**
 * True when an integration belongs to a template's job: a keyword equals a whole word of its id,
 * name or category ("os" matches nimbus-os-control, not postgres or Repositories).
 */
export function integrationWanted(t: Pick<BotTemplate, 'integrations'>, item: { id: string; name?: string; category?: string }): boolean {
  const words = new Set(`${item.id} ${item.name || ''} ${item.category || ''}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  return t.integrations.some((k) => words.has(k.toLowerCase()));
}
