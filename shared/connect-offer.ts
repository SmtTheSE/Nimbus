/**
 * "Send this email for me" before any app is connected: the bot offers the connection right in the chat,
 * and the user only clicks Connect (as GrokBot does). Works on every engine, Mac and Windows.
 *
 * Two layers, so it never fails silently:
 * 1. The bot is told which apps are not connected and writes `<nimbus-connect app="gmail"></nimbus-connect>`
 *    when a job needs one. Nimbus shows that as a card with a Connect button instead of raw markup.
 * 2. Nimbus itself reads the user's message: when it plainly needs an app no account in Nimbus covers and
 *    the bot did not use that app or offer it, the card is added anyway.
 */

/** Apps Nimbus can connect from a chat card: Google ones sign in through Nimbus's own Google accounts. */
export const CONNECT_APPS = ['gmail', 'gcalendar', 'gdrive', 'gdocs', 'gsheets', 'gslides'] as const;
export type ConnectApp = (typeof CONNECT_APPS)[number];

export const CONNECT_LABEL: Record<ConnectApp, string> = {
  gmail: 'Gmail',
  gcalendar: 'Google Calendar',
  gdrive: 'Google Drive',
  gdocs: 'Google Docs',
  gsheets: 'Google Sheets',
  gslides: 'Google Slides',
};

/** What each app lets a bot do, for the card's one line. */
export const CONNECT_WHY: Record<ConnectApp, string> = {
  gmail: 'read, sort and send your email',
  gcalendar: 'see your schedule and add events',
  gdrive: 'find and open your files',
  gdocs: 'read and write your documents',
  gsheets: 'read and update your spreadsheets',
  gslides: 'make and edit your slides',
};

export function isConnectApp(id: unknown): id is ConnectApp {
  return typeof id === 'string' && (CONNECT_APPS as readonly string[]).includes(id);
}

/** Words that mean an app, by app. Kept tight: an offer for the wrong app is worse than none. */
const NEEDS: [ConnectApp, RegExp][] = [
  ['gmail', /\b(e-?mails?|inbox|gmail|unread mail|mailbox|my mail|reply to (?:him|her|them)|send (?:a |the )?mail)\b/i],
  ['gcalendar', /\b(calendar|my schedule|my agenda|meetings?|appointments?|book (?:a |the )?(?:call|slot|time)|free (?:time|slot)|events? (?:today|tomorrow|this week|next week))\b/i],
  ['gsheets', /\b(google sheets?|spreadsheets?|my sheet)\b/i],
  ['gdocs', /\b(google docs?|my docs?|the doc)\b/i],
  ['gslides', /\b(google slides|slide deck|my slides|presentation)\b/i],
  ['gdrive', /\b(google drive|my drive|in drive|on drive|shared drive)\b/i],
];

/** Not asking for anything: "what is email marketing", "write me an email" (only a draft in the chat). */
const NOT_A_JOB = /^\s*(what(?:'s| is| are)|how (?:does|do|to)|why|explain|define|tell me about)\b/i;
const DRAFT_ONLY = /\b(draft|write|compose)\b[^.?!]*\b(e-?mail|message)\b(?![^.?!]*\b(send|to my|in my|from my)\b)/i;

/** The apps a message plainly needs, in order, at most three. */
export function connectNeeds(prompt: string): ConnectApp[] {
  const text = String(prompt || '').slice(0, 2000);
  if (!text.trim() || NOT_A_JOB.test(text)) return [];
  const out: ConnectApp[] = [];
  for (const [app, re] of NEEDS) {
    if (!re.test(text)) continue;
    if (app === 'gmail' && DRAFT_ONLY.test(text)) continue;
    out.push(app);
  }
  return out.slice(0, 3);
}

const CARD_RE = /<nimbus-connect\b([^>]*)>(?:\s*<\/nimbus-connect>)?|<\/nimbus-connect>/gi;
const APP_ATTR_RE = /\bapp\s*=\s*["']([^"']+)["']/i;

/** The reply without `<nimbus-connect>` tags, and the apps they named (known ones, once each, at most three). */
export function splitConnectCards(text: string): { text: string; apps: ConnectApp[] } {
  if (!text || !/<\/?nimbus-connect\b/i.test(text)) return { text: text || '', apps: [] };
  const apps: ConnectApp[] = [];
  const out = text.replace(CARD_RE, (_m, attrs: string | undefined) => {
    const id = attrs ? APP_ATTR_RE.exec(attrs)?.[1]?.trim().toLowerCase() : undefined;
    if (isConnectApp(id) && !apps.includes(id) && apps.length < 3) apps.push(id);
    return '';
  });
  return { text: out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), apps };
}

/** Tool names or commands that show the bot really used an app this turn. */
const USED: Record<ConnectApp, RegExp> = {
  gmail: /\bgmail\b/i,
  gcalendar: /\bgcalendar\b|\bcalendar\b/i,
  gdrive: /\bgdrive\b|\bdrive\b/i,
  gdocs: /\bgdocs\b/i,
  gsheets: /\bgsheets\b/i,
  gslides: /\bgslides\b/i,
};

/**
 * The cards to show under a reply. The bot's own offers come first; then any app the message needs that
 * no Google account in Nimbus covers, unless the bot really used it this turn (through Antigravity's own
 * sign-in, say). `steps` are the turn's tool steps: their names and arguments.
 */
export function connectOffer(input: {
  prompt: string;
  offered: ConnectApp[];
  connected: Iterable<string>;
  steps: { toolName: string; args?: unknown; failed?: boolean }[];
}): ConnectApp[] {
  const have = new Set(input.connected);
  const used = (app: ConnectApp) => input.steps.some((s) => !s.failed && USED[app].test(`${s.toolName} ${safeJson(s.args)}`));
  const out = input.offered.filter((a) => !have.has(a));
  for (const app of connectNeeds(input.prompt)) {
    if (out.length >= 3) break;
    if (!out.includes(app) && !have.has(app) && !used(app)) out.push(app);
  }
  return out;
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v ?? '').slice(0, 600);
  } catch {
    return '';
  }
}

/** What every bot is told about apps it can offer, given the apps no Google account in Nimbus covers yet. */
export function connectNote(missing: readonly ConnectApp[]): string {
  if (!missing.length) return '';
  const list = missing.map((a) => `${a} (${CONNECT_LABEL[a]})`).join(', ');
  return [
    `Not connected in Nimbus yet: ${list}.`,
    `When the user asks for something one of these does (send or check email, their calendar, their files), never just say you cannot, and never send them to Settings: do what you can without it, then say in one warm line what connecting it lets you do, and end your reply with <nimbus-connect app="gmail"></nimbus-connect> (that app's id) on its own line. Nimbus shows it as a Connect button; once they connect, they tell you to carry on.`,
  ].join(' ');
}
