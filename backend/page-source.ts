/**
 * Reads a web page for a page watch (shared/page-watch.ts): plain HTTP, no cookies, no scripts run,
 * no model. Only public pages: the address, every redirect, and the address each name resolves to are
 * checked, so a page can't point Nimbus at this computer or the local network.
 */
import { lookup } from 'node:dns/promises';
import { isPrivateAddress, watchableUrl } from '../shared/page-watch.ts';

export interface PageFetch {
  ok: boolean;
  html: string;
  finalUrl: string;
  status: number;
  /** Why it failed, in words a person can act on. */
  error: string | null;
  /** True when trying again later will not help (the page is gone, not a web page, not allowed). */
  permanent: boolean;
}

export type PageFetcher = (url: string) => Promise<PageFetch>;

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 20_000;

const fail = (url: string, status: number, error: string, permanent: boolean): PageFetch => ({ ok: false, html: '', finalUrl: url, status, error, permanent });

/** True when the name resolves only to public addresses. */
async function resolvesPublic(host: string): Promise<boolean> {
  const bare = host.replace(/^\[|\]$/g, '');
  if (isPrivateAddress(bare)) return false;
  if (/^[\d.]+$/.test(bare) || bare.includes(':')) return true; // an address, already checked
  try {
    const all = await lookup(bare, { all: true });
    return all.length > 0 && all.every((a) => !isPrivateAddress(a.address));
  } catch {
    return false;
  }
}

export async function fetchPage(rawUrl: string, { fetchImpl = fetch, resolve = resolvesPublic }: { fetchImpl?: typeof fetch; resolve?: (host: string) => Promise<boolean> } = {}): Promise<PageFetch> {
  const start = watchableUrl(rawUrl);
  if (!start) return fail(rawUrl, 0, 'Only public web pages can be watched.', true);
  let url: string = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const host = new URL(url).hostname;
    if (!(await resolve(host))) return fail(url, 0, `${host} could not be found, or is not a public web site.`, false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          'Accept-Language': 'en,*;q=0.5',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location');
        const target: string | null = next ? watchableUrl(new URL(next, url).toString()) : null;
        if (!target) return fail(url, res.status, 'The page sends visitors somewhere that cannot be watched.', true);
        url = target;
        continue;
      }
      if (res.status === 404 || res.status === 410) return fail(url, res.status, 'The page is gone (not found).', true);
      if (res.status === 401 || res.status === 403) return fail(url, res.status, 'The site does not let Nimbus read this page (it may need a sign-in).', false);
      if (!res.ok) return fail(url, res.status, `The site answered with an error (${res.status}).`, false);
      const type = res.headers.get('content-type') || '';
      if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) return fail(url, res.status, `That is not a web page (${type.split(';')[0]}).`, true);
      // Read at most MAX_BYTES: a huge page or a stream must not fill memory
      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_BYTES) {
            await reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
        }
      }
      const html = new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
      return { ok: true, html, finalUrl: url, status: res.status, error: null, permanent: false };
    } catch (err) {
      const aborted = (err as Error).name === 'AbortError';
      return fail(url, 0, aborted ? 'The page took too long to load.' : `The page could not be loaded (${(err as Error).message}).`, false);
    } finally {
      clearTimeout(timer);
    }
  }
  return fail(url, 0, 'The page redirects too many times.', true);
}
