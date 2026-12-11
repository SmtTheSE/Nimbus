/**
 * Fills in logins and cards in the user's own Chrome, the one bots work in, without any bot seeing
 * them. Nimbus connects to Chrome itself (the remote debugging the user turned on for bots), opens its
 * own tab, and writes each value straight into the field from a world page scripts cannot reach.
 *
 * Before every write the page itself says where it is: https, and the site the login was saved for.
 * A password is submitted at once and cleared if the page stays, so none is left lying in a field.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inPage, type Look, type PageJob } from '../mcp-server/fill-page.mjs';
import { siteMatches, signsInAt } from '../shared/vault.ts';

export type SignInStatus = 'signed_in' | 'no_form' | 'needs_code' | 'needs_user' | 'refused' | 'other_site' | 'no_browser';
export interface BrowserFill {
  signIn(input: { url: string; site: string; username: string; password: string; code?: () => string }): Promise<{ status: SignInStatus; filled: boolean; /** Why Chrome could not be reached. */ error?: string }>;
  /** Fills fields on a page of that site that is already open. */
  fillOpen(input: { site: string; /** The page meant, when several of the site are open. */ url?: string; values?: Record<string, string>; code?: string; fields?: [string, string][] }): Promise<{ filled: number; missing?: string[]; error?: string }>;
}

/** Card forms usually sit in a frame of the company that takes the payment. */
const PAYMENT_FRAMES = ['stripe.com', 'stripe.network', 'braintreegateway.com', 'adyen.com', 'checkout.com', 'paypal.com', 'squarecdn.com', 'squareup.com', 'shopifycs.com', 'shopify.com', 'mollie.com', 'recurly.com', 'chargebee.com'];
const NO_CHROME = 'Nimbus cannot reach Chrome. The user can let bots use Chrome at chrome://inspect/#remote-debugging.';

const NO_ACCESS = 'This computer is not letting Nimbus reach Chrome. Tell the user to allow Nimbus in the privacy settings, then say when it is done; the login is kept, so do not show the form again.';

function chromeDirs(): string[] {
  const home = os.homedir();
  if (process.platform === 'darwin') return [path.join(home, 'Library', 'Application Support', 'Google', 'Chrome')];
  if (process.platform === 'win32') return [path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data')];
  return [path.join(home, '.config', 'google-chrome')];
}

/** Where Chrome listens, from the file it writes when remote debugging is on. */
export function chromeEndpoint(dirs = process.env.NIMBUS_CHROME_DIR ? [process.env.NIMBUS_CHROME_DIR] : chromeDirs()): string | null {
  for (const dir of dirs) {
    try {
      const [port, route] = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').trim().split('\n');
      if (/^\d{2,5}$/.test(port) && /^\/devtools\/browser\/[\w-]+$/.test(route ?? '')) return `ws://127.0.0.1:${port}${route}`;
    } catch (err) {
      if (['EPERM', 'EACCES'].includes((err as NodeJS.ErrnoException).code ?? '')) throw new Error(NO_ACCESS);
    }
  }
  return null;
}

class Cdp {
  private id = 0;
  private readonly waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  closed = false;
  private readonly ws: WebSocket;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data));
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      clearTimeout(w.timer);
      if (m.error) w.reject(new Error(m.error.message));
      else w.resolve(m.result);
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const w of this.waiting.values()) {
        clearTimeout(w.timer);
        w.reject(new Error('Chrome closed the connection.'));
      }
      this.waiting.clear();
    });
  }

  /** Chrome asks the user to allow each new connection, so this can take a while. */
  static open(url: string, ms = 60_000): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { ws.close(); reject(new Error(NO_CHROME)); }, ms);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(new Cdp(ws)); });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error(NO_CHROME)); });
    });
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    if (this.closed) return Promise.reject(new Error('Chrome closed the connection.'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      // Never the parameters in an error: they can hold a password
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(`Chrome did not answer ${method}.`)); }, 15_000);
      this.waiting.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  close(): void {
    this.ws.close();
  }
}


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ChromeFill implements BrowserFill {
  private cdp: Cdp | null = null;
  /** The tab Nimbus last signed in on. */
  private lastTab = '';
  private idle: NodeJS.Timeout | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  /** True while values are being filled in: bots are kept out of the browser meanwhile. */
  busy = false;
  private readonly endpoint: () => string | null;
  private readonly waits: { step: number; settle: number; total: number };

  constructor(opts: { endpoint?: () => string | null; waits?: Partial<ChromeFill['waits']> } = {}) {
    this.endpoint = opts.endpoint ?? (() => chromeEndpoint());
    this.waits = { step: 400, settle: 2500, total: 45_000, ...opts.waits };
  }

  /** One at a time, so two bots never mix up each other's pages. */
  private alone<T>(work: (cdp: Cdp) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      clearTimeout(this.idle);
      if (!this.cdp || this.cdp.closed) {
        const url = this.endpoint();
        if (!url) throw new Error(NO_CHROME);
        this.cdp = await Cdp.open(url);
      }
      this.busy = true;
      try {
        return await work(this.cdp);
      } finally {
        this.busy = false;
        // Kept a while: Chrome asks the user again for every new connection
        this.idle = setTimeout(() => this.close(), 30 * 60_000);
        this.idle.unref?.();
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  close(): void {
    clearTimeout(this.idle);
    this.cdp?.close();
    this.cdp = null;
  }

  private async run(cdp: Cdp, session: string, job: PageJob, frameId?: string): Promise<Look | null> {
    try {
      const frame = frameId ?? (await cdp.send('Page.getFrameTree', {}, session)).frameTree.frame.id;
      const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frame, worldName: 'nimbus' }, session);
      const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', { functionDeclaration: inPage.toString(), executionContextId, arguments: [{ value: job }], returnByValue: true }, session);
      return exceptionDetails ? null : result.value;
    } catch {
      return null; // the page is on its way somewhere else
    }
  }

  async signIn(input: Parameters<BrowserFill['signIn']>[0]): ReturnType<BrowserFill['signIn']> {
    try {
      return await this.alone((cdp) => this.signInTab(cdp, input));
    } catch (err) {
      return { status: 'no_browser', filled: false, ...((err as Error).message === NO_ACCESS ? { error: NO_ACCESS } : {}) };
    }
  }

  /** An open tab of that site already showing its login. */
  private async openLogin(cdp: Cdp, site: string): Promise<string | null> {
    const { targetInfos } = await cdp.send('Target.getTargets');
    for (const t of targetInfos as { targetId: string; type: string; url: string }[]) {
      if (t.type !== 'page' || !signsInAt(site, t.url)) continue;
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      const at = await this.run(cdp, sessionId, { do: 'look', host: '' });
      await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      if (at && !at.signUp && (at.pass || (at.user && /log-?[io]n|sign-?in|auth|account/i.test(t.url)))) return t.targetId;
    }
    return null;
  }

  private async signInTab(cdp: Cdp, { url, site, username, password, code }: Parameters<BrowserFill['signIn']>[0]): ReturnType<BrowserFill['signIn']> {
    // The login page the bot has open, else a new tab, behind whatever the user is looking at
    const targetId = (await this.openLogin(cdp, site)) ?? (await cdp.send('Target.createTarget', { url, background: true })).targetId;
    this.lastTab = targetId;
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const start = Date.now();
    let filled = false;
    let userAt = 0;
    let passAt = 0;
    let codeAt = 0;
    let quietAt = 0;
    const end = async (status: SignInStatus) => {
      const now = await this.run(cdp, sessionId, { do: 'look', host: '' });
      if (now?.pass && signsInAt(site, now.url)) await this.run(cdp, sessionId, { do: 'clear', host: now.host });
      await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      return { status, filled };
    };
    try {
      while (Date.now() - start < this.waits.total) {
        await sleep(this.waits.step);
        const at = await this.run(cdp, sessionId, { do: 'look', host: '' });
        if (!at || at.ready === 'loading' || !/^https?:/.test(at.url)) {
          quietAt = 0;
          continue;
        }
        const now = Date.now();
        const here = signsInAt(site, at.url);
        if (at.human && (passAt || userAt)) return await end('needs_user');
        if (here && at.code && !at.pass) {
          if (!code || (codeAt && now - codeAt > this.waits.settle * 2)) return await end('needs_code');
          if (!codeAt) {
            await this.run(cdp, sessionId, { do: 'login', host: at.host, values: { code: code() } });
            codeAt = now;
          }
          quietAt = 0;
          continue;
        }
        if (here && at.pass) {
          quietAt = 0;
          // Tried once only: a wrong password again and again locks accounts
          if (passAt && now - passAt > this.waits.settle * 2) return await end('refused');
          if (!passAt) {
            const did = await this.run(cdp, sessionId, { do: 'login', host: at.host, values: { username, password } });
            if (did?.filled) {
              passAt = now;
              filled = true;
            }
          }
          continue;
        }
        if (here && at.user && !passAt) {
          quietAt = 0;
          if (userAt && now - userAt > this.waits.settle * 3) return await end('no_form');
          if (!userAt) {
            const did = await this.run(cdp, sessionId, { do: 'login', host: at.host, values: { username } });
            if (did?.filled) userAt = now;
          }
          continue;
        }
        // Nothing to fill in: settled, or still moving
        quietAt ||= now;
        if (now - quietAt < this.waits.settle) continue;
        if (passAt) return await end('signed_in');
        return await end(here ? (userAt ? 'needs_user' : 'no_form') : 'other_site');
      }
      return await end(passAt ? 'needs_user' : 'no_form');
    } catch (err) {
      await end('no_form').catch(() => {});
      throw err;
    }
  }

  async fillOpen({ site, url, values = {}, code, fields }: Parameters<BrowserFill['fillOpen']>[0]): ReturnType<BrowserFill['fillOpen']> {
    try {
      return await this.alone(async (cdp) => {
        const { targetInfos } = await cdp.send('Target.getTargets');
        const pages = (targetInfos as { targetId: string; type: string; url: string; parentFrameId?: string }[]).filter((t) => t.type === 'page' && signsInAt(site, t.url));
        const page = (u: string) => u.replace(/[?#].*$/, '').replace(/\/$/, '');
        const rank = (t: { targetId: string; url: string }) => (url && page(t.url) === page(url) ? 2 : 0) + (t.targetId === this.lastTab ? 1 : 0);
        pages.sort((a, b) => rank(b) - rank(a));
        for (const page of pages) {
          const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
          try {
            const { frameTree } = await cdp.send('Page.getFrameTree', {}, sessionId);
            if (code || fields) {
              const host = new URL(page.url).hostname;
              if (code && !(await this.run(cdp, sessionId, { do: 'look', host: '' }, frameTree.frame.id))?.code) continue;
              const did = await this.run(cdp, sessionId, code ? { do: 'login', host, values: { code } } : { do: 'values', host, fields }, frameTree.frame.id);
              if (did?.filled) return { filled: did.filled, missing: did.missing };
              continue;
            }
            // A new password goes on the sign-up page, never in a login left open in another tab
            if (values.password && pages.length > 1 && !(await this.run(cdp, sessionId, { do: 'look', host: '' }, frameTree.frame.id))?.signUp) continue;
            let filled = (await this.run(cdp, sessionId, { do: 'values', host: new URL(page.url).hostname, values }, frameTree.frame.id))?.filled ?? 0;
            if (values.number) {
              const allowed = (url: string) => siteMatches(site, url) || PAYMENT_FRAMES.some((h) => siteMatches(h, url));
              const ids = new Set<string>([frameTree.frame.id]);
              const inner = async (tree: any): Promise<void> => {
                for (const child of tree.childFrames ?? []) {
                  ids.add(child.frame.id);
                  if (allowed(child.frame.url)) filled += (await this.run(cdp, sessionId, { do: 'values', host: new URL(child.frame.url).hostname, values }, child.frame.id))?.filled ?? 0;
                  await inner(child);
                }
              };
              await inner(frameTree);
              // Frames Chrome runs apart from the page, but only ones inside this very page
              for (const f of targetInfos as { targetId: string; type: string; url: string; parentFrameId?: string }[]) {
                if (f.type !== 'iframe' || !allowed(f.url) || !f.parentFrameId || !ids.has(f.parentFrameId)) continue;
                const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId: f.targetId, flatten: true });
                filled += (await this.run(cdp, s, { do: 'values', host: new URL(f.url).hostname, values }))?.filled ?? 0;
                await cdp.send('Target.detachFromTarget', { sessionId: s }).catch(() => {});
              }
            }
            if (filled) return { filled };
          } finally {
            await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
          }
        }
        return { filled: 0 };
      });
    } catch (err) {
      return { filled: 0, error: (err as Error).message };
    }
  }
}
