/**
 * "Sign in once": when a job reaches a site that needs a login, the bot never asks for, looks up or
 * types a password or code. It ends its reply with a block naming the site and its sign-in page,
 *   <sign-in>
 *   site: Facebook
 *   url: https://www.facebook.com/login
 *   why: To post the Reel from Meta Business Suite
 *   </sign-in>
 * which Nimbus takes out of the answer and shows as a card: Open sign-in page, I'm signed in, Skip.
 * The person types the password and any code in their own browser; the sign-in stays there, so the
 * bot carries on in that browser later. While the card waits, no bot may see or control the screen
 * (mcp-server/sign-in-pause.mjs), so nothing it captures can include what the person types.
 *
 * Pure and deterministic: see tests/sign-in.test.ts.
 */

export interface SignInRequest {
  /** What the person calls the site ("Facebook", "Meta Business Suite"). */
  site: string;
  /** The sign-in page: https, a public host, no user name or password in it. */
  url: string;
  /** Host shown on the card, without "www.". */
  host: string;
  /** One short line: what the bot needs the sign-in for. */
  why: string;
}

export const MAX_SITE_CHARS = 40;
export const MAX_WHY_CHARS = 140;
export const MAX_URL_CHARS = 500;

/** The rule bots are given, so every bot asks the same way and never handles a password. */
export const SIGN_IN_RULE = [
  '- Logins: you never ask for, look up, read, repeat or type a password, a login code, a recovery code or a security answer, and you never search chats, notes, files, mail or vaults for one. When a site needs a login you do not have, stop that part and end your reply with a sign-in block on its own lines: <sign-in>, then `site: <name>`, `url: <the https sign-in page>`, `why: <one short line>`, then </sign-in>. Say in one line before it what you will do once they are in. The user signs in themselves in their own browser.',
  '- When the user says they are signed in, carry on in that same browser from where you stopped. If they skip it, carry on with the rest of the job and list what you skipped at the end.',
  '- Never work around a login: if the account owner declines a device approval, or a site asks for a face scan, an ID or a code sent to someone else, stop and tell the user. Do not try another method, another account or another device.',
].join('\n');

const BLOCK_RE = /<sign-in>([\s\S]*?)<\/sign-in>/gi;
/** A block the bot started but never closed (a cut-off reply) is dropped from the answer too. */
const OPEN_RE = /<sign-in>[\s\S]*$/i;

function oneLine(raw: unknown, max: number): string {
  const s = String(raw ?? '')
    .replace(/[*_`#<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function privateHost(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^\[.*\]$/.test(host) || /^[\d.]+$/.test(host)) return true; // IP literals: a sign-in page has a name
  return !host.includes('.');
}

/** The sign-in page as Nimbus will open it, or null when it is not a public https page. */
export function signInUrl(raw: unknown): { url: string; host: string } | null {
  const text = String(raw ?? '').trim();
  if (!text || text.length > MAX_URL_CHARS) return null;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (privateHost(host)) return null;
  u.hash = '';
  return { url: u.toString(), host: host.replace(/^www\./, '') };
}

function parseBlock(body: string): SignInRequest | null {
  const fields: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const m = /^\s*(?:[-*]\s*)?(site|url|why)\s*:\s*(.+?)\s*$/i.exec(line);
    if (m && !fields[m[1].toLowerCase()]) fields[m[1].toLowerCase()] = m[2];
  }
  const page = signInUrl(fields.url);
  if (!page) return null;
  const site = oneLine(fields.site, MAX_SITE_CHARS) || page.host;
  return { site, url: page.url, host: page.host, why: oneLine(fields.why, MAX_WHY_CHARS) };
}

/** Splits a reply into the answer (without sign-in blocks) and the first valid sign-in request. */
export function splitSignIn(text: string): { text: string; signIn: SignInRequest | null } {
  let signIn: SignInRequest | null = null;
  let answer = text.replace(BLOCK_RE, (_, body: string) => {
    if (!signIn) signIn = parseBlock(body);
    return '';
  });
  answer = answer.replace(OPEN_RE, '');
  return { text: answer.replace(/\n{3,}/g, '\n\n').trim(), signIn };
}

/** The answer alone, for every place a reply is shown (streamed, landed, final). */
export function stripSignIn(text: string): string {
  return /<sign-in>/i.test(text) ? splitSignIn(text).text : text;
}

/** A request stored on a message (its run trace), checked again because the store is read back from disk. */
export function signInOf(orchestration: unknown): SignInRequest | null {
  const raw = (orchestration as { antigravity?: { signIn?: unknown } } | null)?.antigravity?.signIn as Partial<SignInRequest> | undefined;
  if (!raw || typeof raw !== 'object') return null;
  const page = signInUrl(raw.url);
  if (!page) return null;
  return { site: oneLine(raw.site, MAX_SITE_CHARS) || page.host, url: page.url, host: page.host, why: oneLine(raw.why, MAX_WHY_CHARS) };
}

/** What the card's buttons send as the person's next message. */
export function signInAnswer(site: string, outcome: 'done' | 'skip'): string {
  const name = oneLine(site, MAX_SITE_CHARS) || 'the site';
  return outcome === 'done'
    ? `I'm signed in to ${name}. Carry on from where you stopped.`
    : `Skip ${name} for now and carry on with the rest.`;
}
