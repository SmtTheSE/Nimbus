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
