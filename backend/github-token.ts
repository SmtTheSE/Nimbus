/**
 * GitHub's MCP server (api.githubcopilot.com/mcp) takes the same token the GitHub CLI uses. Nimbus asks
 * `gh auth token` when it connects, so someone signed in with `gh auth login` needs nothing else.
 * The token is never saved by Nimbus: it is read again on every connect and kept only in memory.
 */
import { execFileSync } from 'node:child_process';
import { findCommand, toolPath } from './command-path.ts';

export const GITHUB_MCP_URL = 'https://api.githubcopilot.com/mcp/';

/**
 * GitHub's MCP server for an address someone typed for GitHub. A github.com page (a profile, a repo)
 * or api.github.com is not an MCP server: posting to it returns GitHub's "Oh no" web page.
 */
export function githubMcpUrlFor(url: string): string {
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    if (host === 'github.com' || host === 'www.github.com' || host === 'api.github.com') return GITHUB_MCP_URL;
  } catch {
    // not a URL: left as typed
  }
  return url;
}

/**
 * The GitHub tools bots get: on top of GitHub's default set (repos, issues, pull requests, users),
 * Actions runs and logs, notifications, discussions, labels, gists, security alerts and Projects.
 */
export const GITHUB_TOOLSETS = 'default,actions,notifications,discussions,labels,gists,code_security,dependabot,secret_protection,projects';

/** Headers for GitHub's MCP server: the tool sets above, unless the person chose their own. */
export function withGithubToolsets(url: string, headers: Record<string, string>): Record<string, string> {
  if (!isGithubMcpUrl(url) || Object.keys(headers).some((k) => k.toLowerCase() === 'x-mcp-toolsets')) return headers;
  return { ...headers, 'X-MCP-Toolsets': GITHUB_TOOLSETS };
}

/**
 * GitHub's MCP server takes no browser sign-in from apps it does not know (no dynamic client
 * registration), so "Sign in" opens GitHub's own token page, filled in for Nimbus: anyone, on any
 * account, makes a token there and pastes it into Nimbus.
 */
export const GITHUB_TOKEN_PAGE =
  'https://github.com/settings/tokens/new?description=Nimbus&scopes=repo,workflow,read:org,notifications,gist,project,security_events';
export const GITHUB_TOKEN_STEPS = 'GitHub opened in your browser. Click "Generate token" at the bottom, copy the token, and paste it here.';

/**
 * Nimbus's GitHub OAuth app (public; device sign-in needs no secret). With it, "Sign in" is one click
 * like other apps: GitHub opens, the person clicks Authorize, and Nimbus has a token for that account.
 * Empty: the token page above instead. NIMBUS_GITHUB_CLIENT_ID overrides it.
 */
export const GITHUB_OAUTH_CLIENT_ID = 'Ov23liUOrA3CSvG5dtrV';
export const GITHUB_SCOPES = 'repo workflow read:org notifications gist project security_events';

export function githubClientId(): string {
  return (process.env.NIMBUS_GITHUB_CLIENT_ID || GITHUB_OAUTH_CLIENT_ID).trim();
}

export type DeviceSignIn = { ok: true; token: string } | { ok: false; error: string };

/**
 * GitHub's device sign-in: Nimbus gets a short code, opens github.com/login/device (the code is shown
 * to the person and put on the clipboard by the caller), then waits for them to click Authorize.
 */
export async function githubDeviceSignIn({
  clientId,
  openBrowser,
  onCode,
  doFetch = fetch,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  timeoutMs = 10 * 60_000,
}: {
  clientId: string;
  openBrowser: (url: URL) => void | Promise<void>;
  onCode?: (code: string, url: string) => void;
  doFetch?: typeof fetch;
  sleep?: (ms: number) => Promise<unknown>;
  timeoutMs?: number;
}): Promise<DeviceSignIn> {
  const post = async (url: string, body: Record<string, string>) => {
    const res = await doFetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Nimbus' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(20_000),
    });
    return (await res.json().catch(() => ({}))) as Record<string, unknown>;
  };
  try {
    const start = await post('https://github.com/login/device/code', { client_id: clientId, scope: GITHUB_SCOPES });
    const deviceCode = String(start.device_code || '');
    const userCode = String(start.user_code || '');
    const verify = String(start.verification_uri || 'https://github.com/login/device');
    if (!deviceCode || !userCode) return { ok: false, error: `GitHub did not start the sign-in${start.error_description ? `: ${start.error_description}` : '.'}` };
    onCode?.(userCode, verify);
    await openBrowser(new URL(verify));
    let wait = Math.max(5, Number(start.interval) || 5) * 1000;
    const until = Date.now() + Math.min(timeoutMs, (Number(start.expires_in) || 900) * 1000);
    while (Date.now() < until) {
      await sleep(wait);
      const reply = await post('https://github.com/login/oauth/access_token', {
        client_id: clientId,
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }).catch(() => ({ error: 'authorization_pending' }) as Record<string, unknown>);
      if (typeof reply.access_token === 'string' && reply.access_token) return { ok: true, token: reply.access_token };
      if (reply.error === 'authorization_pending') continue;
      if (reply.error === 'slow_down') { wait += 5000; continue; }
      if (reply.error === 'access_denied') return { ok: false, error: 'GitHub sign-in was cancelled.' };
      if (reply.error === 'expired_token') break;
      return { ok: false, error: `GitHub sign-in did not finish${reply.error_description ? `: ${reply.error_description}` : '.'}` };
    }
    return { ok: false, error: 'The GitHub code ran out. Click Sign in to get a new one.' };
  } catch {
    return { ok: false, error: 'GitHub could not be reached. Check your internet connection, then try again.' };
  }
}

/** The GitHub account a token belongs to, or why GitHub refused it. Never throws. */
export async function githubLoginOf(token: string, doFetch: typeof fetch = fetch): Promise<{ ok: true; login: string } | { ok: false; error: string }> {
  const t = token.trim().replace(/^(bearer|token)\s+/i, '');
  if (!/^[\w-]{20,}$/.test(t)) return { ok: false, error: 'That is not a GitHub token. It starts with ghp_ or github_pat_.' };
  try {
    const res = await doFetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'User-Agent': 'Nimbus' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) return { ok: false, error: 'GitHub did not accept that token. It may be mistyped, expired or revoked.' };
    if (!res.ok) return { ok: false, error: `GitHub answered ${res.status}. Try again in a minute.` };
    const login = String(((await res.json()) as { login?: unknown }).login || '');
    return login ? { ok: true, login } : { ok: false, error: 'GitHub did not say whose token that is.' };
  } catch {
    return { ok: false, error: 'GitHub could not be reached. Check your internet connection, then try again.' };
  }
}

export function isGithubMcpUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase() === 'api.githubcopilot.com';
  } catch {
    return false;
  }
}

/** The GitHub CLI's token, or '' when gh is missing or signed out. Never throws. */
export function ghCliToken(): string {
  try {
    const gh = findCommand('gh', toolPath());
    if (!gh) return '';
    const out = execFileSync(gh, ['auth', 'token', '--hostname', 'github.com'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const token = out.trim();
    return /^[\w-]{20,}$/.test(token) ? token : '';
  } catch {
    return '';
  }
}
