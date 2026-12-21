/**
 * How to connect each web app, in steps a person can follow: whether its browser sign-in works, where
 * its token page is, what to tick there and what the token looks like. Used by the connect panel
 * (src/components/ConnectGuide.tsx); apps not listed get the general guide.
 */
export interface ConnectGuide {
  /** What bots can do once it is connected, in a few words. */
  gives: string;
  /** Browser sign-in works: the first choice. False when the app refuses Nimbus's sign-in. */
  browser: boolean;
  /** Why the browser sign-in is not offered, said once above the steps. */
  why?: string;
  /** A token the person makes on the app's site, when the app takes one. */
  token?: {
    page: string;
    /** The steps on that page, after "Open …". */
    steps: string[];
    /** What tokens from this app start with, to spot a wrong paste. */
    prefix?: string;
    /** What the app calls it. */
    noun: string;
  };
  /** Another way in that needs no token (Figma's desktop app). */
  alt?: { label: string; hint: string };
}

const GUIDES: Array<[RegExp, ConnectGuide]> = [
  [
    /(^|\.)figma\.com$/,
    {
      gives: 'Read your designs, frames and comments, and leave comments.',
      browser: false,
      why: "Figma only lets apps on its own list sign in, so Nimbus uses a personal token. It takes a minute.",
      token: {
        page: 'https://www.figma.com/settings',
        steps: ['Open the Security tab and click Generate new token.', 'Name it Nimbus. Under File content choose Read-only, and under Comments choose Read and write.', 'Click Generate token and copy it.'],
        prefix: 'figd_',
        noun: 'personal access token',
      },
      alt: { label: 'Use the Figma app instead', hint: 'In the Figma desktop app, open a design file, turn on Dev Mode and click Enable desktop MCP server. Then click Try again here.' },
    },
  ],
  [
    /(^|\.)supabase\.com$/,
    {
      gives: 'See your projects, run queries and read logs.',
      browser: true,
      token: { page: 'https://supabase.com/dashboard/account/tokens', steps: ['Click Generate new token and name it Nimbus.', 'Copy the token. Supabase shows it only once.'], prefix: 'sbp_', noun: 'access token' },
    },
  ],
  [
    /(^|\.)postman\.com$/,
    {
      gives: 'Read and run your collections, APIs and environments.',
      browser: true,
      token: { page: 'https://go.postman.co/settings/me/api-keys', steps: ['Click Generate API Key and name it Nimbus.', 'Copy the key.'], prefix: 'PMAK-', noun: 'API key' },
    },
  ],
  [
    /(^|\.)linear\.app$/,
    {
      gives: 'Read and update issues, projects and cycles.',
      browser: true,
      token: { page: 'https://linear.app/settings/account/security', steps: ['Under Personal API keys, click New API key and name it Nimbus.', 'Copy the key.'], prefix: 'lin_api_', noun: 'API key' },
    },
  ],
  [/(^|\.)notion\.com$/, { gives: 'Search, read and write your pages and databases.', browser: true }],
  [/(^|\.)atlassian\.com$/, { gives: 'Read and update Jira issues and Confluence pages.', browser: true }],
  [/(^|\.)sentry\.dev$/, { gives: 'Read issues, errors and releases.', browser: true }],
];

const GENERAL: ConnectGuide = {
  gives: 'Let your bots use it.',
  browser: true,
  token: { page: '', steps: ["Make an API key or access token in the app's settings, then copy it."], noun: 'API key or token' },
};

/** The guide for a server address. */
export function connectGuide(url: string | undefined): ConnectGuide {
  let host = '';
  try {
    host = new URL(String(url)).hostname.toLowerCase();
  } catch {
    return GENERAL;
  }
  return GUIDES.find(([re]) => re.test(host))?.[1] ?? GENERAL;
}

/** A word about the pasted text before it is checked: empty when it looks right. */
export function tokenHint(guide: ConnectGuide, value: string, appName: string): string {
  const v = value.trim().replace(/^(bearer|token)\s+/i, '');
  if (!v) return '';
  if (/\s/.test(v)) return 'That has spaces in it. Copy just the token.';
  if (/^https?:\/\//i.test(v)) return 'That is a link. Copy the token itself.';
  const prefix = guide.token?.prefix;
  if (prefix && !v.startsWith(prefix)) return `${appName} ${guide.token?.noun ?? 'tokens'}s usually start with ${prefix}. Check you copied the whole thing.`;
  return '';
}
