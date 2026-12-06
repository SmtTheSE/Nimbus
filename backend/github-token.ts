/**
 * GitHub's MCP server (api.githubcopilot.com/mcp) takes the same token the GitHub CLI uses. Nimbus asks
 * `gh auth token` when it connects, so someone signed in with `gh auth login` needs nothing else.
 * The token is never saved by Nimbus: it is read again on every connect and kept only in memory.
 */
import { execFileSync } from 'node:child_process';
import { findCommand, toolPath } from './command-path.ts';

export const GITHUB_MCP_URL = 'https://api.githubcopilot.com/mcp/';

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
