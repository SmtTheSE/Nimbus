import { useState } from 'react';
import type { WebSource } from '../../shared/sources.ts';

/** A steady colour per site, so the same site always looks the same. */
function hueOf(site: string): number {
  let h = 0;
  for (const ch of site) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export function SiteMark({ site, size = 18 }: { site: string; size?: number }) {
  const hue = hueOf(site);
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase"
      style={{ width: size, height: size, fontSize: size * 0.5, background: `hsl(${hue} 70% 45% / .16)`, color: `hsl(${hue} 60% 42%)` }}
    >
      {site.charAt(0)}
    </span>
  );
}

/**
 * The web pages a bot really used for an answer (from its tool calls, never from its own words).
 * Collapsed it is one quiet line with each site's mark; open, each page is a card that opens in
 * your browser. No icons are fetched from the web: nothing leaves this computer to draw it.
 */
export function SourceList({ sources }: { sources: WebSource[] }) {
  const [open, setOpen] = useState(false);
  if (!sources.length) return null;
  const sites = [...new Set(sources.map((s) => s.site))];
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-hairline bg-surface py-1 pl-1.5 pr-3 text-[12.5px] text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <span className="flex -space-x-1.5">
          {sites.slice(0, 4).map((site) => (
            <span key={site} className="rounded-full ring-2 ring-[var(--surface,transparent)]">
              <SiteMark site={site} />
            </span>
          ))}
        </span>
        <span>
          {sources.length === 1 ? '1 source' : `${sources.length} sources`}
        </span>
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 animate-nimbus-msg-in">
          {sources.map((s, i) => (
            <button
              key={s.url}
              type="button"
              title={s.url}
              onClick={() => void window.nimbus?.openExternal(s.url)}
              className="flex min-w-0 items-center gap-2.5 rounded-xl border border-hairline bg-surface px-2.5 py-2 text-left transition hover:bg-hover hover:border-fg-faint/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.99] cursor-pointer"
            >
              <SiteMark site={s.site} size={22} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-fg">{s.site}</span>
                <span className="block truncate text-[11.5px] text-fg-faint">{i + 1}. {pathOf(s.url)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** What part of the site it is ("/news/2026/12/..."), or "Search result" for Google's redirect links. */
function pathOf(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === 'vertexaisearch.cloud.google.com') return 'Search result';
    const p = decodeURIComponent(u.pathname).replace(/\/$/, '');
    return p && p !== '/' ? p : u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
