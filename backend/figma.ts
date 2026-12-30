/**
 * Figma's online MCP server only lets apps on Figma's own list sign in: any other app is refused when it
 * registers (HTTP 403, "Forbidden"), and personal tokens are not accepted there. Nimbus reaches Figma
 * another way: Figma's desktop server when the Figma app has it on, otherwise a personal access token
 * used by Nimbus's own Figma server (mcp-server/figma-token-mcp.mjs).
 */
import path from 'node:path';
import { projectRoot } from '../shared/paths.ts';

export const FIGMA_TOKEN_MCP_PATH = path.join(projectRoot(), 'mcp-server', 'figma-token-mcp.mjs');
/** Figma's desktop app serves MCP here once Dev Mode's "Enable desktop MCP server" is on. */
export const FIGMA_DESKTOP_URL = 'http://127.0.0.1:3845/mcp';
export const FIGMA_TOKEN_PAGE = 'https://www.figma.com/settings';
export const FIGMA_TOKEN_STEPS =
  'Figma only lets apps on its own list sign in to its online server, so Nimbus uses a personal token instead. Figma\'s settings opened in your browser: open Security, click "Generate new token", give it read access to files (and comments, to post them), copy it and paste it here.';

export function isFigmaMcpUrl(url: string | undefined): boolean {
  try {
    return new URL(String(url)).hostname === 'mcp.figma.com';
  } catch {
    return false;
  }
}

/** True when the Figma app's desktop server answers (any HTTP reply counts). */
export async function figmaDesktopUp(fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    await fetchFn(FIGMA_DESKTOP_URL, { method: 'GET', signal: AbortSignal.timeout(800) });
    return true;
  } catch {
    return false;
  }
}

/** Whose Figma token this is; a wrong or expired token is never saved. */
export async function figmaLoginOf(token: string, fetchFn: typeof fetch = fetch): Promise<{ ok: true; handle: string } | { ok: false; error: string }> {
  try {
    const res = await fetchFn('https://api.figma.com/v1/me', { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 403 || res.status === 401) return { ok: false, error: 'Figma did not accept that token. Copy it again from Figma > Settings > Security, or make a new one.' };
    if (!res.ok) return { ok: false, error: `Figma could not check the token (HTTP ${res.status}). Try again in a minute.` };
    const me = (await res.json()) as { handle?: string; email?: string };
    return { ok: true, handle: me.handle || me.email || 'Figma' };
  } catch {
    return { ok: false, error: 'Figma could not be reached to check the token. Check your internet connection, then try again.' };
  }
}

/**
 * A sign-in the server's own sign-in service refused before the browser opened: it does not register
 * apps it has not approved. Said in words, with what to do, instead of the raw reply.
 */
export function registrationRefused(message: string, serverName = 'This server'): string | null {
  // No way for a new app to introduce itself: only a key works
  if (/does not support dynamic client registration/i.test(message)) return `${serverName} doesn't offer browser sign-in to apps like Nimbus yet. If it gives you an API key or access token, paste it here.`;
  if (!/HTTP 40[13]\b/.test(message) || !/Invalid OAuth error response|Forbidden|not allowed|unauthorized_client|invalid_client_metadata/i.test(message)) return null;
  return `${serverName} only lets apps on its own list sign in, and it refused Nimbus. If ${serverName} offers an API key or token, paste it here instead.`;
}
