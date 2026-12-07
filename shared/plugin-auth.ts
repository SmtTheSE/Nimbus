/**
 * Antigravity plugin sign-in, as Nimbus sees it.
 *
 * Catalog plugins such as Google Slides or Gmail sign in through Antigravity's engine (an OAuth page the
 * user completes in their own browser), not through MCP. The engine lists each plugin's sign-in providers
 * (ListPluginAuthProviders); these pure rules read that list. The engine also writes a
 * `<plugin-card catalog-id="gslides"></plugin-card>` tag into replies when a plugin needs connecting or
 * signing in; Nimbus shows that as a card instead of raw markup.
 *
 * Nimbus never handles a password, code or API key here: OAuth happens on the provider's page, and API key
 * providers are left to Antigravity's own settings.
 */

export interface PluginAuthProvider {
  plugin: string;
  provider: string;
  type: string;
  connected: boolean;
  optional: boolean;
  /** The signed-in account, shown so the user can see which one a bot uses. */
  identity: string;
}

export const PLUGIN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,80}$/;

/** The providers from a ListPluginAuthProviders answer; anything malformed is left out. */
export function parsePluginAuth(raw: unknown): PluginAuthProvider[] {
  const list = (raw as { providers?: unknown })?.providers;
  if (!Array.isArray(list)) return [];
  const out: PluginAuthProvider[] = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const { plugin, provider, type, connected, optional, identity } = p as Record<string, unknown>;
    if (typeof plugin !== 'string' || !PLUGIN_ID_RE.test(plugin)) continue;
    if (typeof provider !== 'string' || !NAME_RE.test(provider)) continue;
    out.push({
      plugin, provider,
      type: typeof type === 'string' ? type : '',
      connected: connected === true,
      optional: optional === true,
      identity: typeof identity === 'string' ? identity.slice(0, 200) : '',
    });
  }
  return out;
}

export type PluginAuthState = 'signed-in' | 'needs-sign-in' | 'no-sign-in';

/** Whether a plugin can be used: every provider it needs (not the optional ones) is signed in. */
export function pluginAuthState(providers: PluginAuthProvider[], plugin: string): PluginAuthState {
  const needed = providers.filter((p) => p.plugin === plugin && !p.optional);
  if (!needed.length) return 'no-sign-in';
  return needed.every((p) => p.connected) ? 'signed-in' : 'needs-sign-in';
}

/**
 * The provider Nimbus can start a sign-in for: the first required OAuth provider not yet signed in.
 * API key providers return null (the user adds keys in Antigravity; Nimbus never takes one).
 */
export function signInTarget(providers: PluginAuthProvider[], plugin: string): { plugin: string; provider: string } | null {
  const p = providers.find((x) => x.plugin === plugin && !x.optional && !x.connected && x.type === 'oauth2');
  return p ? { plugin: p.plugin, provider: p.provider } : null;
}

/** The engine's sign-in page, only if it is a plain https address (no user:password@, at most 4000 characters). */
export function pluginAuthUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

const CARD_RE = /<plugin-card\b([^>]*)>(?:\s*<\/plugin-card>)?|<\/plugin-card>/gi;
const ID_ATTR_RE = /\bcatalog-id\s*=\s*["']([^"']+)["']/i;

/** The reply without `<plugin-card>` tags, and the plugin ids they named (in order, once each). */
export function splitPluginCards(text: string): { text: string; plugins: string[] } {
  if (!text || !/<\/?plugin-card\b/i.test(text)) return { text: text || '', plugins: [] };
  const plugins: string[] = [];
  const out = text.replace(CARD_RE, (_m, attrs: string | undefined) => {
    const id = attrs ? ID_ATTR_RE.exec(attrs)?.[1] : undefined;
    if (id && PLUGIN_ID_RE.test(id) && !plugins.includes(id) && plugins.length < 6) plugins.push(id);
    return '';
  });
  return { text: out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), plugins };
}

export function stripPluginCards(text: string): string {
  return splitPluginCards(text).text;
}

/** Plugins by sign-in state, for the bot's instructions: ready to use, and waiting on the user to sign in. */
export function pluginSummary(providers: PluginAuthProvider[]): { ready: string[]; signedOut: string[] } {
  const ids = [...new Set(providers.map((p) => p.plugin))].sort();
  return {
    ready: ids.filter((id) => pluginAuthState(providers, id) !== 'needs-sign-in'),
    signedOut: ids.filter((id) => pluginAuthState(providers, id) === 'needs-sign-in'),
  };
}

/** What the bot is told about its plugins' sign-in (empty when nothing is known). */
export function pluginAuthNote(summary: { ready: string[]; signedOut: string[] } | null): string {
  if (!summary || (!summary.ready.length && !summary.signedOut.length)) return '';
  return [
    summary.ready.length
      ? `Antigravity plugins signed in and ready: ${summary.ready.join(', ')}. Use them directly; they are already signed in, so never ask the user to sign in to them.`
      : '',
    summary.signedOut.length
      ? `Connected but not signed in yet: ${summary.signedOut.join(', ')}. If the job needs one, say in one line which one; Nimbus shows the user a Sign in button. Never ask for a password or code.`
      : '',
  ].filter(Boolean).join('\n');
}
