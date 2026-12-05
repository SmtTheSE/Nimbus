/**
 * Sources: the web pages a bot really used for an answer, shown under it so you can check them.
 * They come from the bot's own tool calls and their results (a web search's numbered sources, a page
 * the browser opened), never from links the model writes in its reply, so a source can't be made up.
 * Pure and deterministic: see tests/sources.test.ts.
 */

export interface WebSource {
  url: string;
  /** The site, as people know it: "nytimes.com". */
  site: string;
}

/** Links Nimbus hands to the system browser: web pages and mail only, never files or other apps. */
export function isWebLink(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 4096) return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') ? Boolean(u.hostname) : u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/** More than this is a crawl, not a list a person reads. */
export const MAX_SOURCES = 8;

const URL_OK = /^https?:\/\/[^\s<>"'`]+$/i;
const DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

/** "www.bbc.co.uk" reads as "bbc.co.uk". Null for anything that is not a public web address. */
export function siteOf(url: string): string | null {
  if (!URL_OK.test(url)) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!DOMAIN.test(host) || /(^|\.)(localhost|local|internal|lan)$/.test(host)) return null;
  return host.replace(/^www\d?\./, '');
}

/**
 * Sources in one tool result. A web search lists them at the end, one per line:
 *   [3] [example.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/...)
 * The label is the site; the link opens the page (through Google's redirect).
 */
export function sourcesInToolOutput(output: string): WebSource[] {
  if (!/^The search for /m.test(output)) return [];
  const found: WebSource[] = [];
  for (const m of output.matchAll(/^\s*\[\d+\]\s*\[([^\]\n]{1,100})\]\((https?:\/\/[^)\s]+)\)/gm)) {
    const label = m[1].trim().toLowerCase().replace(/^www\d?\./, '');
    const site = DOMAIN.test(label) ? label : siteOf(m[2]);
    if (site && URL_OK.test(m[2])) found.push({ url: m[2], site });
  }
  return found;
}

/** Pages a tool call opened: the browser's page.goto('https://...'), or a url argument of a web tool. */
export function sourcesInToolCall(name: string, args: Record<string, unknown>): WebSource[] {
  const found: WebSource[] = [];
  const add = (url: unknown) => {
    if (typeof url !== 'string') return;
    const clean = url.trim().replace(/^["']+|["']+$/g, '');
    const site = siteOf(clean);
    if (site) found.push({ url: clean, site });
  };
  if (name === 'webview_browser' && typeof args.script === 'string') {
    for (const m of args.script.matchAll(/\bgoto\(\s*(?:\\?["'`])(https?:\/\/[^"'`\\\s]+)/g)) add(m[1]);
  }
  if (/^(read_url_content|read_url|open_url|fetch_url|browser_open_url|os_open_url)$/.test(name)) add(args.url ?? args.Url ?? args.URL);
  return found;
}

/** One list for an answer: first seen first, no page twice, at most MAX_SOURCES. */
export function mergeSources(lists: readonly WebSource[][]): WebSource[] {
  const out: WebSource[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const s of list) {
      const key = s.url.replace(/#.*$/, '').replace(/\/$/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
      if (out.length >= MAX_SOURCES) return out;
    }
  }
  return out;
}

/** Sources stored on a message (its run trace), checked again because the store is read back from disk. */
export function sourcesOf(orchestration: unknown): WebSource[] {
  const list = (orchestration as { antigravity?: { sources?: unknown } } | null)?.antigravity?.sources;
  if (!Array.isArray(list)) return [];
  const clean: WebSource[] = [];
  for (const s of list) {
    const url = (s as WebSource | null)?.url;
    const site = typeof url === 'string' ? siteOf(url) : null;
    const label = String((s as WebSource | null)?.site || '').toLowerCase();
    if (site) clean.push({ url: url as string, site: DOMAIN.test(label) ? label : site });
  }
  return mergeSources([clean]);
}
