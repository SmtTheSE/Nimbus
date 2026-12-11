/**
 * The Vault: logins, cards and contact details the user keeps for their bots. This file is the part
 * both sides share: shapes, site matching, checks and reading a password manager's CSV export.
 * Secrets live in backend/vault.ts; what is called a view here never holds one.
 */

export type VaultKind = 'login' | 'card' | 'contact';

export interface VaultLogin {
  kind: 'login';
  id: string;
  /** Host without "www.": the login works there and on its subdomains, nowhere else. */
  site: string;
  /** The page to sign in on. */
  url: string;
  username: string;
  password: string;
  /** Authenticator key (base32): Nimbus makes the 6-digit codes itself. */
  totp?: string;
}
export interface VaultCard {
  kind: 'card';
  id: string;
  name: string;
  number: string;
  /** MM/YY */
  expiry: string;
  cvc: string;
  postal?: string;
}
export interface VaultContact {
  kind: 'contact';
  id: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
}
interface Common {
  /** When to use it, in the user's words. Bots read it. */
  note?: string;
  /** Ask before each use (cards always do). */
  ask?: boolean;
  /** Bots that may use it; unset means every bot. */
  bots?: string[];
  updatedAt: string;
  usedAt?: string;
  usedBy?: string;
}
export type VaultItem = (VaultLogin | VaultCard | VaultContact) & Common;

/** What Settings and bots see. */
export type VaultView = Common & { id: string; kind: VaultKind; title: string; detail: string } & Partial<{
  site: string; url: string; username: string; hasTotp: boolean;
  brand: string; last4: string; name: string; expiry: string; postal: string;
  email: string; phone: string; address: string;
}>;

/** A form as Settings sends it. A blank secret on an existing item keeps the saved one. */
export type VaultDraft = { id?: string; kind: VaultKind } & Partial<Record<'site' | 'username' | 'password' | 'totp' | 'name' | 'number' | 'expiry' | 'cvc' | 'postal' | 'email' | 'phone' | 'address' | 'note', string>> & { ask?: boolean; bots?: string[] | null };

export type VaultResult = { ok: true; items: VaultView[] } | { ok: false; error: string };

/** Names where every subdomain is somebody else's site: a login there must name its own. */
const SHARED_HOSTS = /^(?:(?:co|com|org|net|gov|edu|ac)\.[a-z]{2}|github\.io|gitlab\.io|vercel\.app|netlify\.app|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|herokuapp\.com|onrender\.com|fly\.dev|blogspot\.com|wordpress\.com|myshopify\.com|azurewebsites\.net|cloudfront\.net|amazonaws\.com|appspot\.com|ngrok\.io|ngrok-free\.app|notion\.site|webflow\.io|framer\.app|replit\.app|lovable\.app|surge\.sh|glitch\.me)$/;
const LOCAL = /^(localhost|127\.0\.0\.1)$/;

/** "Facebook.com/login" → its host and https page; null when it is not a website. */
export function parseSite(raw: unknown): { site: string; url: string } | null {
  let text = String(raw ?? '').trim();
  if (!text || text.length > 2000) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  const site = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const local = LOCAL.test(site);
  if (u.username || u.password || (u.protocol !== 'https:' && u.protocol !== 'http:')) return null;
  if (!local && (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) || /^[\d.]+$/.test(site) || !/[a-z]/.test(site.split('.').at(-1)!) || SHARED_HOSTS.test(site))) return null;
  // Passwords only ever go to a secure page
  if (!local) {
    u.protocol = 'https:';
    u.port = u.port === '80' ? '' : u.port;
  }
  u.hash = '';
  return { site, url: u.toString() };
}

/** Whether a page is the saved site or a subdomain of it, over https. */
export function siteMatches(saved: string, pageUrl: string): boolean {
  let u: URL;
  try {
    u = new URL(pageUrl);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  if (LOCAL.test(saved)) return host === saved;
  return Boolean(saved) && u.protocol === 'https:' && (host === saved || host.endsWith(`.${saved}`));
}

/** The site a host belongs to: "shopify.com" for "admin.shopify.com". Null for shared hosting. */
export function siteFamily(host: string): string | null {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  for (let n = 2; n <= parts.length; n++) {
    const base = parts.slice(-n).join('.');
    if (SHARED_HOSTS.test(base)) continue;
    return n === 2 || SHARED_HOSTS.test(parts.slice(1 - n).join('.')) ? base : null;
  }
  return null;
}

const LOGIN_HOST = /^(accounts?|login|logon|signin|sign-in|auth|sso|id|identity|idp|passport)$/;

/** The saved site, or where that same site signs people in: admin.shopify.com → accounts.shopify.com. */
export function signsInAt(saved: string, pageUrl: string): boolean {
  if (siteMatches(saved, pageUrl)) return true;
  const base = siteFamily(saved);
  if (!base || LOCAL.test(saved) || !siteMatches(base, pageUrl)) return false;
  const under = new URL(pageUrl).hostname.toLowerCase().slice(0, -base.length - 1);
  return !under || under === 'www' || LOGIN_HOST.test(under);
}

export function cardBrand(number: string): string {
  if (/^4/.test(number)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(number)) return 'Mastercard';
  if (/^3[47]/.test(number)) return 'Amex';
  if (/^(6011|65|64[4-9])/.test(number)) return 'Discover';
  if (/^35/.test(number)) return 'JCB';
  return 'Card';
}

/** The check digit every card number ends with. */
export function validCardNumber(number: string): boolean {
  if (!/^\d{12,19}$/.test(number)) return false;
  const sum = [...number].reverse().reduce((total, d, i) => {
    const n = i % 2 ? Number(d) * 2 : Number(d);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}

/** An authenticator key as typed, or inside an otpauth:// link; null when it is neither. */
export function parseTotp(raw: unknown): string | null {
  let text = String(raw ?? '').trim();
  if (/^otpauth:\/\//i.test(text)) {
    try {
      const q = new URL(text).searchParams;
      // Other kinds of code would come out wrong
      if ((q.get('digits') ?? '6') !== '6' || (q.get('period') ?? '30') !== '30' || !/^sha-?1$/i.test(q.get('algorithm') ?? 'SHA1')) return null;
      text = q.get('secret') ?? '';
    } catch {
      return null;
    }
  }
  const key = text.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  return /^[A-Z2-7]{16,128}$/.test(key) ? key : null;
}

/** Rows of a CSV file: quotes, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') cell += src[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLUMNS: Record<'site' | 'username' | 'password' | 'totp', string[]> = {
  site: ['url', 'login_uri', 'website', 'web site', 'urls'],
  username: ['username', 'login_username', 'user name', 'login'],
  password: ['password', 'login_password'],
  totp: ['otpauth', 'login_totp', 'totp', 'one-time password'],
};

/** Logins in an export from Chrome, Edge, Safari, Firefox, 1Password, Bitwarden or LastPass. */
export function loginsFromCsv(text: string): { drafts: VaultDraft[]; skipped: number } {
  const [head = [], ...rows] = parseCsv(text);
  const names = head.map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, all]) => [k, all.map((n) => names.indexOf(n)).find((i) => i >= 0) ?? -1])) as Record<keyof typeof COLUMNS, number>;
  if (at.site < 0 || at.password < 0) return { drafts: [], skipped: rows.length };
  const drafts: VaultDraft[] = [];
  for (const r of rows) {
    const get = (k: keyof typeof COLUMNS) => (at[k] >= 0 ? (r[at[k]] ?? '') : '');
    const site = get('site').split(/[,\n]/)[0].trim();
    if (!get('password') || !parseSite(site) || /^http:/i.test(site)) continue;
    // Notes are left behind: they often hold recovery codes, and bots can read an item's note
    drafts.push({ kind: 'login', site, username: get('username').trim(), password: get('password'), totp: parseTotp(get('totp')) ?? '' });
  }
  return { drafts, skipped: rows.length - drafts.length };
}
