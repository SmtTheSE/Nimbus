/**
 * Secure forms: when a job needs a login, a new account, a code or a private detail, the bot never asks
 * for it in the chat. It ends its reply with a block naming the site and what is needed,
 *   <sign-in>
 *   form: code            (login, signup, code or details; login when left out)
 *   site: Facebook
 *   url: https://www.facebook.com/login
 *   fields: Passport number | Date of birth       (details only)
 *   why: To post the Reel from Meta Business Suite
 *   </sign-in>
 * which Nimbus takes out of the answer and shows as a small card with an Open button. What the person
 * types goes from Nimbus into the site (backend/vault.ts) or the Vault, never into the chat or to a
 * bot; they can also use the page itself. While the card waits, no bot may see or control the screen
 * (mcp-server/sign-in-pause.mjs), so nothing it captures can include what the person types.
 *
 * Pure and deterministic: see tests/sign-in.test.ts.
 */

export type SecureForm = 'login' | 'signup' | 'code' | 'details';

export interface SignInRequest {
  /** Left out for a login. */
  form?: Exclude<SecureForm, 'login'>;
  /** What a details form asks for, as the page labels it. */
  fields?: string[];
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
export const MAX_FIELDS = 8;

/** The rule bots are given, so every bot asks the same way and never handles a password. */
export const SIGN_IN_RULE = [
  '- Logins: when a site needs one and the Vault lists it, call os_vault_sign_in once and carry on in the tab it opens.',
  '- Otherwise you never ask for, look up, read, repeat or type a password, a login code, a recovery code or a security answer, and you never search chats, notes, files, mail or password managers for one. Ask with a secure form instead: never just say you cannot sign in, and never send the user off to set it up. Do what you can first (open the page in Chrome), then write one or two warm, specific sentences (where you got to, what you need, what you will do next) and end with a sign-in block on its own lines: <sign-in>, then `form: <login, signup, code or details>`, `site: <name>`, `url: <the https page you have open>`, `why: <one short line>`, then </sign-in>. Nimbus shows it as a form that never reaches you. Say you will sign in yourself once they fill it in; never send them to a link or their browser to sign in.',
  '- form: login when the user has an account the Vault does not list; once they send it their message says the login is ready: call os_vault_sign_in for that site at once, then do what they asked. form: signup when they want a new account and the Vault has none: once they send it, the email is in the Vault, so fill in the sign-up page, call os_vault_new_login for the password, and ask before agreeing to terms. form: code when the site sent the user a code. form: details, with `fields: <page label> | <page label>`, for an ID, bank or other private detail the page asks for. Unsure if they have an account? Ask first.',
  '- When the user says a form is done, carry on in that same browser from where you stopped, in the same chatty one-step-at-a-time way. If the site refused what they entered, say what it said and show the form again. If they skip it, carry on with the rest of the job and list what you skipped at the end.',
  '- Never work around a login: if the account owner declines a device approval, or a site asks for a face scan or a code sent to someone else, stop and tell the user. Do not try another method, another account or another device.',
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

/** Which form, and its fields; a details form with nothing to ask for is not one. */
function formOf(form: unknown, fields: unknown): Pick<SignInRequest, 'form' | 'fields'> | null {
  const kind = String(form ?? 'login').trim().toLowerCase().replace(/[\s_-]/g, '');
  if (kind === 'signup' || kind === 'code') return { form: kind };
  if (kind !== 'details') return {};
  const all = (Array.isArray(fields) ? fields : String(fields ?? '').split('|')).map((f) => oneLine(f, MAX_SITE_CHARS)).filter(Boolean);
  const unique = [...new Set(all)].slice(0, MAX_FIELDS);
  return unique.length ? { form: 'details', fields: unique } : null;
}

function parseBlock(body: string): SignInRequest | null {
  const fields: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const m = /^\s*(?:[-*]\s*)?(site|url|why|form|fields)\s*:\s*(.+?)\s*$/i.exec(line);
    if (m && !fields[m[1].toLowerCase()]) fields[m[1].toLowerCase()] = m[2];
  }
  const page = signInUrl(fields.url);
  const form = formOf(fields.form, fields.fields);
  if (!page || !form) return null;
  const site = oneLine(fields.site, MAX_SITE_CHARS) || page.host;
  return { site, url: page.url, host: page.host, why: oneLine(fields.why, MAX_WHY_CHARS), ...form };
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
  const form = formOf(raw.form, raw.fields);
  if (!page || !form) return null;
  return { site: oneLine(raw.site, MAX_SITE_CHARS) || page.host, url: page.url, host: page.host, why: oneLine(raw.why, MAX_WHY_CHARS), ...form };
}

/** What the card sends as the person's next message. */
export function signInAnswer(site: string, outcome: 'done' | 'sent' | 'skip', form: SecureForm = 'login'): string {
  const name = oneLine(site, MAX_SITE_CHARS) || 'the site';
  if (outcome === 'skip') return `Skip ${name} for now and carry on with the rest.`;
  if (outcome === 'sent') return `My ${name} login is ready for you. Sign in with it and carry on.`;
  if (form === 'signup') return `My details for a new ${name} account are in the Vault. Go ahead and sign up.`;
  if (form === 'code') return `I entered the ${name} code. Carry on from where you stopped.`;
  if (form === 'details') return `I filled in the details for ${name}. Carry on from where you stopped.`;
  return `I'm signed in to ${name}. Carry on from where you stopped.`;
}

/** How a message answered a card, or null when it is something else the person wrote. */
export function signInOutcome(request: SignInRequest, message: string | undefined): 'done' | 'skip' | null {
  if (message === signInAnswer(request.site, 'skip')) return 'skip';
  return message === signInAnswer(request.site, 'done', request.form) || message === signInAnswer(request.site, 'sent') ? 'done' : null;
}

export function secureFormTitle(r: SignInRequest): string {
  if (r.form === 'signup') return `Create your ${r.site} account`;
  if (r.form === 'code') return `${r.site} code`;
  if (r.form === 'details') return r.fields?.length === 1 ? `${r.fields[0]} for ${r.site}` : `Your details for ${r.site}`;
  return `Sign in to ${r.site}`;
}
