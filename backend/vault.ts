/**
 * The Vault (shared/vault.ts) on disk: one file sealed with the system keychain, opened only in the
 * Nimbus app. Nothing is kept when there is no keychain. Secrets go from here to the page being filled
 * (browser-fill.ts) and nowhere else: not to bots, Settings, logs or the gateway.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Sealer } from './google-accounts.ts';
import type { BrowserFill } from './browser-fill.ts';
import type { SignInRequest } from '../shared/sign-in.ts';
import { cardBrand, loginsFromCsv, parseSite, parseTotp, siteFamily, siteMatches, validCardNumber, type VaultCard, type VaultDraft, type VaultItem, type VaultLogin, type VaultView } from '../shared/vault.ts';
import { renameRetryingSync } from './durable-file.ts';

export const VAULT_FILE = 'vault.json';
const MAX_ITEMS = 2000;
const NO_CHROME_FORM = 'Nimbus can’t reach Chrome. Open chrome://inspect/#remote-debugging in Chrome and turn it on, or use the page yourself.';
const HANDED_MS = 20 * 60_000;
const MAX_CSV = 5 * 1024 * 1024;
const LOCKED = 'The Vault needs your system keychain, which is locked or not available. Unlock it, then try again.';

/** Who is asking: the bot, and how to ask the user. */
export interface VaultCaller {
  bot: { id: string; name: string } | null;
  /** Whether the user lets it use `what` ("your Visa 4242 on shop.com"). */
  ask(what: string): Promise<boolean>;
}
export interface VaultReply {
  ok: boolean;
  text: string;
}

/** A six-digit authenticator code (RFC 6238). */
export function totpCode(key: string, now = Date.now()): string {
  let bits = '';
  for (const c of key) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const mac = crypto.createHmac('sha1', secret).update(step).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** 20 characters with every kind sites ask for, and none that look alike. */
export function newPassword(): string {
  const sets = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%*-_'];
  const pick = (s: string) => s[crypto.randomInt(s.length)];
  const chars = [...sets.map(pick), ...Array.from({ length: 16 }, () => pick(sets.slice(0, 3).join('')))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function viewOf(item: VaultItem): VaultView {
  const common = { id: item.id, kind: item.kind, note: item.note, ask: item.ask, bots: item.bots, updatedAt: item.updatedAt, usedAt: item.usedAt, usedBy: item.usedBy };
  if (item.kind === 'login') return { ...common, title: item.site, detail: item.username, site: item.site, url: item.url, username: item.username, hasTotp: Boolean(item.totp) };
  if (item.kind === 'card') {
    const brand = cardBrand(item.number);
    const last4 = item.number.slice(-4);
    return { ...common, title: `${brand} ${last4}`, detail: item.name, brand, last4, name: item.name, expiry: item.expiry, postal: item.postal };
  }
  return { ...common, title: item.name, detail: [item.email, item.phone].filter(Boolean).join(', ') || item.address || '', name: item.name, email: item.email, phone: item.phone, address: item.address };
}

export class Vault {
  private readonly file: string;
  private readonly opts: { dataDir: string; sealer?: Sealer | null; fill?: BrowserFill };
  /** Logins just typed into a form in the chat, for that chat's bot to sign in with. Never on disk. */
  private handed: { login: VaultItem & VaultLogin; botId: string; until: number }[] = [];

  constructor(opts: Vault['opts']) {
    this.opts = opts;
    this.file = path.join(opts.dataDir, VAULT_FILE);
  }

  private load(): VaultItem[] {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    // A file that cannot be opened is never taken for an empty one, so it is never written over
    const sealer = this.opts.sealer;
    if (!sealer) throw new Error(LOCKED);
    let items: VaultItem[];
    let sealed: Buffer;
    try {
      sealed = Buffer.from(JSON.parse(raw).sealed, 'base64');
      const data = JSON.parse(sealer.decrypt(sealed));
      if (!Array.isArray(data.items)) throw new Error('no items');
      items = data.items;
    } catch {
      throw new Error(LOCKED);
    }
    // Opened with the old key: sealed again with the one every Nimbus update can open (data-key.ts)
    if (sealer.stale?.(sealed)) {
      try {
        this.save(items);
      } catch {
        /* still readable the old way; tried again next time */
      }
    }
    return items;
  }

  private save(items: VaultItem[]): void {
    if (!this.opts.sealer) throw new Error(LOCKED);
    const body = JSON.stringify({ version: 1, sealed: this.opts.sealer.encrypt(JSON.stringify({ items })).toString('base64') });
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' });
      renameRetryingSync(tmp, this.file);
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      throw err;
    }
  }

  list(): VaultView[] {
    return this.load().map(viewOf).sort((a, b) => a.title.localeCompare(b.title) || a.detail.localeCompare(b.detail));
  }

  private build(draft: VaultDraft, old: VaultItem | undefined): VaultItem {
    const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const bots = draft.bots === undefined ? old?.bots : Array.isArray(draft.bots) ? draft.bots.map(String) : undefined;
    const base = { id: old?.id ?? `vlt_${crypto.randomBytes(6).toString('hex')}`, note: text(draft.note) || undefined, ask: draft.ask ?? old?.ask, bots, updatedAt: new Date().toISOString(), usedAt: old?.usedAt, usedBy: old?.usedBy };
    if (draft.kind === 'login') {
      const prev = old?.kind === 'login' ? old : undefined;
      // Only the page itself: what follows the "?" can hold one-time tokens
      const page = parseSite(String(draft.site ?? '').split('?')[0]);
      if (!page) throw new Error('Enter the full website, like example.com.');
      // Else a changed website would carry the old site's password to a new one
      if (prev && prev.site !== page.site && !draft.password) throw new Error('Enter the password again to use it on a different website.');
      const password = draft.password || prev?.password;
      if (!password) throw new Error('Enter the password.');
      const key = text(draft.totp);
      const totp = key ? parseTotp(key) : undefined;
      if (totp === null) throw new Error('That authenticator key doesn’t look right. Copy the setup key from the site and try again.');
      return { ...base, kind: 'login', ...page, username: text(draft.username), password: password.slice(0, 1000), totp: totp ?? (prev?.site === page.site ? prev.totp : undefined) };
    }
    if (draft.kind === 'card') {
      const prev = old?.kind === 'card' ? old : undefined;
      const number = text(draft.number).replace(/[\s-]/g, '') || prev?.number || '';
      if (!validCardNumber(number)) throw new Error('Check the card number.');
      const exp = /^(0?[1-9]|1[0-2])\s*\/\s*(?:20)?(\d{2})$/.exec(text(draft.expiry));
      if (!exp) throw new Error('Enter the expiry as month and year, like 08/29.');
      const cvc = text(draft.cvc) || prev?.cvc || '';
      if (!/^\d{3,4}$/.test(cvc)) throw new Error('Check the security code.');
      if (!text(draft.name)) throw new Error('Enter the name on the card.');
      return { ...base, kind: 'card', name: text(draft.name), number, expiry: `${exp[1].padStart(2, '0')}/${exp[2]}`, cvc, postal: text(draft.postal, 20) || undefined };
    }
    if (draft.kind !== 'contact') throw new Error('Choose what to add.');
    if (!text(draft.name)) throw new Error('Enter a name.');
    return { ...base, kind: 'contact', name: text(draft.name), email: text(draft.email) || undefined, phone: text(draft.phone, 40) || undefined, address: text(draft.address, 400) || undefined };
  }

  put(draft: VaultDraft): VaultView[] {
    const items = this.load();
    const old = draft.id ? items.find((i) => i.id === draft.id && i.kind === draft.kind) : undefined;
    if (draft.id && !old) throw new Error('That item is gone. Add it again.');
    const item = this.build(draft, old);
    // The same account again is an update, not a second copy
    const same = old ?? items.find((i) => i.kind === 'login' && item.kind === 'login' && i.site === item.site && i.username.toLowerCase() === item.username.toLowerCase());
    if (!same && items.length >= MAX_ITEMS) throw new Error(`The Vault holds up to ${MAX_ITEMS} items.`);
    this.save(same ? items.map((i) => (i.id === same.id ? (old ? item : this.build({ ...draft, id: same.id, note: draft.note ?? same.note }, same)) : i)) : [...items, item]);
    return this.list();
  }

  remove(id: string): VaultView[] {
    this.save(this.load().filter((i) => i.id !== id));
    return this.list();
  }

  /** Adds the logins of a password manager's CSV export; ones already here are left alone. */
  importCsv(text: string): { items: VaultView[]; added: number; skipped: number } {
    if (text.length > MAX_CSV) throw new Error('That file is over 5 MB.');
    const { drafts, skipped } = loginsFromCsv(text);
    if (!drafts.length) throw new Error('No logins found. Choose the CSV file your browser or password manager exported.');
    const items = this.load();
    const keyOf = (l: VaultLogin) => `${l.site}\n${l.username.toLowerCase()}`;
    const have = new Set(items.filter((i): i is VaultItem & VaultLogin => i.kind === 'login').map(keyOf));
    let added = 0;
    for (const draft of drafts) {
      const item = this.build(draft, undefined) as VaultItem & VaultLogin;
      if (have.has(keyOf(item)) || items.length >= MAX_ITEMS) continue;
      have.add(keyOf(item));
      items.push(item);
      added++;
    }
    if (added) this.save(items);
    return { items: this.list(), added, skipped: skipped + drafts.length - added };
  }

  // ---- what bots can do -------------------------------------------------------------------------

  private openTo(bot: VaultCaller['bot']): VaultItem[] {
    return this.load().filter((i) => !i.bots || (bot !== null && i.bots.includes(bot.id)));
  }

  /** One line per item this bot may use, for its prompt and its list tool. No secrets. */
  describe(bot: VaultCaller['bot']): string {
    let items: VaultItem[];
    try {
      items = this.openTo(bot);
    } catch {
      return '';
    }
    const one = (s: string) => s.replace(/\s+/g, ' ');
    return items
      .slice(0, 100)
      .map((i) => {
        const v = viewOf(i);
        const what = i.kind === 'login' ? `login ${i.site}${i.username ? ` as ${i.username}` : ''}` : i.kind === 'card' ? `card ${v.title}` : `contact ${[i.name, i.email, i.phone, i.address].filter(Boolean).join(', ')}`;
        return `- ${one(what)}${i.note ? ` (${one(i.note)})` : ''}`;
      })
      .join('\n');
  }

  private used(id: string, by: string): void {
    try {
      this.save(this.load().map((i) => (i.id === id ? { ...i, usedAt: new Date().toISOString(), usedBy: by } : i)));
    } catch {
      /* only a note of when it was used */
    }
  }

  private fill(): BrowserFill {
    if (!this.opts.fill) throw new Error('Filling in pages needs the Nimbus app.');
    return this.opts.fill;
  }

  async signIn(caller: VaultCaller, input: { site: string; username?: string }): Promise<VaultReply> {
    const page = parseSite(input.site);
    if (!page) return { ok: false, text: 'Name the website, like example.com.' };
    const site = /^localhost|^127/.test(page.site) ? 'http:' : 'https:';
    this.handed = this.handed.filter((h) => h.until > Date.now());
    const handed = caller.bot ? this.handed.findLast((h) => h.botId === caller.bot!.id && (h.login.site === page.site || (siteFamily(h.login.site) !== null && siteFamily(h.login.site) === siteFamily(page.site)))) : undefined;
    if (handed) {
      const { status, error } = await this.useLogin(handed.login, handed.login.url);
      if (status === 'refused') this.handed = this.handed.filter((h) => h !== handed);
      else if (status === 'signed_in') this.used(handed.login.id, caller.bot!.name);
      return { ok: status === 'signed_in' || status === 'no_form', text: status === 'refused' ? `${handed.login.site} did not accept the login the user just entered. Tell them, and end with the login form again.` : error ?? signInText(status, handed.login.site) };
    }
    let found = this.openTo(caller.bot).filter((i): i is VaultItem & VaultLogin => i.kind === 'login' && siteMatches(i.site, `${site}//${page.site}/`));
    // The most exact site wins: "app.example.com" over "example.com"
    const longest = Math.max(...found.map((i) => i.site.length));
    found = found.filter((i) => i.site.length === longest);
    if (input.username) found = found.filter((i) => i.username.toLowerCase() === input.username!.trim().toLowerCase());
    if (!found.length) return { ok: false, text: `The Vault has no login for ${page.site}${input.username ? ` as ${input.username}` : ''} that you may use. Tell the user in a friendly sentence, then end with a sign-in block: form: login if they have an account, form: signup if they want a new one.` };
    if (found.length > 1) return { ok: false, text: `The Vault has several logins for ${page.site}: ${found.map((i) => `${i.username}${i.note ? ` (${i.note})` : ''}`).join(', ')}. Call again with username.` };
    const login = found[0];
    const name = caller.bot?.name ?? 'A bot';
    if (login.ask && !(await caller.ask(`your ${login.site} login (${login.username})`))) return { ok: false, text: 'The user did not allow this. Do not try again or another way.' };
    // The page the bot asked for only when it is on the very same site
    const typed = page.site === login.site && new URL(page.url).pathname !== '/' ? page.url : login.url;
    const out = await this.useLogin(login, typed);
    if (out.filled) this.used(login.id, name);
    return { ok: out.status === 'signed_in' || out.status === 'no_form', text: out.error ?? signInText(out.status, login.site) };
  }

  private useLogin(login: VaultLogin, url: string): ReturnType<BrowserFill['signIn']> {
    return this.fill().signIn({ url, site: login.site, username: login.username, password: login.password, code: login.totp ? () => totpCode(login.totp!) : undefined });
  }

  /** A secure form from the chat (shared/sign-in.ts): what the user typed goes into the site or the Vault, never to the bot. A login is kept for the chat's bot to sign in with. */
  async submitForm(request: SignInRequest, input: SecureFormInput, botId: string): Promise<VaultReply> {
    const page = parseSite(request.url);
    if (!page) return { ok: false, text: 'That page is not safe to fill in.' };
    const username = (input.username ?? '').trim();
    const form = request.form ?? 'login';
    if (form === 'signup') {
      if (!username) return { ok: false, text: 'Enter the email for the new account.' };
      const had = this.load().some((i) => i.kind === 'login' && i.site === page.site && i.username.toLowerCase() === username.toLowerCase());
      if (!had || input.password) this.put({ kind: 'login', site: page.url, username, password: input.password || newPassword() });
      return { ok: true, text: 'Saved to your Vault.' };
    }
    if (form === 'code') {
      const code = (input.code ?? '').replace(/[\s-]/g, '');
      if (!/^[a-z0-9]{4,12}$/i.test(code)) return { ok: false, text: 'Check the code.' };
      const out = await this.fill().fillOpen({ site: page.site, url: page.url, code });
      return out.filled ? { ok: true, text: 'Sent.' } : { ok: false, text: out.error ? NO_CHROME_FORM : 'The page isn’t asking for a code right now. Enter it on the page instead.' };
    }
    if (form === 'details') {
      const fields = (request.fields ?? []).map((label): [string, string] => [label, (input.values?.[label] ?? '').trim()]);
      if (fields.some(([, value]) => !value)) return { ok: false, text: 'Fill in every field.' };
      const out = await this.fill().fillOpen({ site: page.site, url: page.url, fields });
      if (!out.filled) return { ok: false, text: out.error ? NO_CHROME_FORM : 'Nimbus couldn’t find these fields on the page. Fill them in there instead.' };
      return out.missing?.length ? { ok: false, text: `Nimbus couldn’t find ${out.missing.join(', ')} on the page. Fill that in there.` } : { ok: true, text: 'Filled in.' };
    }
    if (!input.password) return { ok: false, text: 'Enter your password.' };
    const draft: VaultDraft = { kind: 'login', site: page.url, username, password: input.password };
    if (input.save) this.put(draft);
    const saved = input.save ? this.load().find((i) => i.kind === 'login' && i.site === page.site && i.username.toLowerCase() === username.toLowerCase()) : undefined;
    const login = saved ?? this.build(draft, undefined);
    if (login.kind !== 'login') return { ok: false, text: 'That didn’t work. Try again.' };
    this.handed = [...this.handed.filter((h) => h.botId !== botId || h.login.site !== login.site), { login, botId, until: Date.now() + HANDED_MS }];
    return { ok: true, text: 'Ready for your bot.' };
  }

  /** A new account on the page the bot has open: Nimbus makes the password, fills it and keeps it. */
  async newLogin(caller: VaultCaller, input: { site: string; username: string }): Promise<VaultReply> {
    const page = parseSite(input.site);
    if (!page || !input.username?.trim()) return { ok: false, text: 'Give the website and the username or email the account uses.' };
    const saved = this.load().find((i): i is VaultItem & VaultLogin => i.kind === 'login' && (i.site === page.site || siteMatches(page.site, `https://${i.site}/`)) && i.username.toLowerCase() === input.username.trim().toLowerCase());
    if (saved) {
      // The user just set it up for this account with a form in the chat, or had it already
      if (!this.openTo(caller.bot).some((i) => i.id === saved.id)) return { ok: false, text: 'The Vault has that login, but you may not use it.' };
      if (saved.ask && !(await caller.ask(`your ${saved.site} login (${saved.username})`))) return { ok: false, text: 'The user did not allow this. Do not try again or another way.' };
      const out = await this.fill().fillOpen({ site: saved.site, values: { password: saved.password } });
      return out.filled ? { ok: true, text: `The password saved in the Vault is filled in on ${saved.site}; you cannot see it. Fill in the rest and finish signing up.` } : { ok: false, text: out.error || `No password field found on an open ${saved.site} page. Open its sign-up page in the browser first.` };
    }
    const password = newPassword();
    // Kept first: a password on a page but not in the Vault would be lost
    const items = this.put({ kind: 'login', site: page.site, username: input.username, password, bots: caller.bot ? [caller.bot.id] : undefined });
    const id = items.find((i) => i.site === page.site && i.username === input.username.trim())!.id;
    const out = await this.fill().fillOpen({ site: page.site, values: { password } }).catch((err: Error) => ({ filled: 0, error: err.message }));
    if (out.filled) return { ok: true, text: `A strong password is filled in on ${page.site} and kept in the Vault; you cannot see it. Fill in the rest and finish signing up.` };
    this.remove(id);
    return { ok: false, text: out.error || `No password field found on an open ${page.site} page. Open its sign-up page in the browser first.` };
  }

  async payWith(caller: VaultCaller, input: { site: string; card?: string }): Promise<VaultReply> {
    const page = parseSite(input.site);
    if (!page) return { ok: false, text: 'Name the shop’s website, like example.com.' };
    let cards = this.openTo(caller.bot).filter((i): i is VaultItem & VaultCard => i.kind === 'card');
    if (input.card) cards = cards.filter((c) => c.number.endsWith(input.card!.replace(/\D/g, '').slice(-4) || '-'));
    if (!cards.length) return { ok: false, text: 'The Vault has no such card that you may use. Ask the user to pay themselves or add a card in Settings → Vault.' };
    if (cards.length > 1) return { ok: false, text: `The Vault has several cards: ${cards.map((c) => `${viewOf(c).title}${c.note ? ` (${c.note})` : ''}`).join(', ')}. Ask the user which one, then call again with card.` };
    const card = cards[0];
    const name = caller.bot?.name ?? 'A bot';
    if (!(await caller.ask(`your ${viewOf(card).title} on ${page.site}`))) return { ok: false, text: 'The user did not allow this. Do not try again or another way.' };
    const [month, year] = card.expiry.split('/');
    const out = await this.fill().fillOpen({ site: page.site, values: { number: card.number, cvc: card.cvc, expiry: card.expiry, month, year, name: card.name, postal: card.postal ?? '' } });
    if (!out.filled) return { ok: false, text: out.error || `No card fields found on an open ${page.site} page. Open the payment page in the browser first.` };
    this.used(card.id, name);
    return { ok: true, text: `The card is filled in on ${page.site}; you cannot see it. Do not press Pay: tell the user what is being bought and the total, and wait for their yes.` };
  }
}

export interface SecureFormInput {
  username?: string;
  password?: string;
  code?: string;
  values?: Record<string, string>;
  save?: boolean;
}

type SignInStatus = Awaited<ReturnType<BrowserFill['signIn']>>['status'];

function signInText(status: SignInStatus, site: string): string {
  switch (status) {
    case 'signed_in': return `Signed in to ${site} in Chrome. Carry on in that tab; check the page shows the account.`;
    case 'no_form': return `No sign-in form on ${site}: it may be signed in already. Look at its tab in Chrome. If it shows a way to log in, open that page yourself, then call os_vault_sign_in once more.`;
    case 'needs_code': return `${site} wants a code. It is open in Chrome. End with a sign-in block, form: code; never ask for the code in the chat.`;
    case 'needs_user': return `${site} wants the user to prove they are human. It is open in Chrome. Use the sign-in block so the user can finish there.`;
    case 'refused': return `${site} did not accept the saved login. Do not try it again (the account could lock). Tell the user it can be changed in Settings → Vault.`;
    case 'other_site': return `The page moved to a different website, so nothing more was filled in. Use the sign-in block.`;
    case 'no_browser': return 'Nimbus cannot reach Chrome. If Chrome is closed, open it and call this once more. Otherwise tell the user to turn on remote debugging at chrome://inspect/#remote-debugging and say when it is on; the login is kept, so do not show the form again.';
  }
}
