/**
 * Sign-ins for HTTP MCP servers, kept by Nimbus itself.
 *
 * A server gets credentials one of two ways:
 *  - a pasted token, sent as `Authorization: Bearer <token>`;
 *  - a browser sign-in (OAuth with dynamic client registration and PKCE), the
 *    way Claude Desktop and Antigravity sign in. The SDK refreshes the token.
 *
 * Credentials live in `<dataDir>/mcp-auth.json` (mode 0600), keyed by the
 * server URL, so the same server added twice shares one sign-in. Nothing here
 * logs a token.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientProvider, OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';

export const MCP_AUTH_FILE = 'mcp-auth.json';
/** How long the browser sign-in waits for the person before giving up. */
export const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;

export interface McpCredential {
  /** A token the person pasted. Wins over OAuth tokens. */
  bearer?: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  verifier?: string;
  redirectUrl?: string;
  discovery?: OAuthDiscoveryState;
  /** ISO time of the last successful sign-in or token save. */
  savedAt?: string;
}

interface VaultFile {
  version: 1;
  servers: Record<string, McpCredential>;
}

/** The key for one server: its URL without query, hash or trailing slash. Empty when the URL is not http(s). */
export function credentialKey(url: string): string {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

/** True when a header map already carries a credential the person set. */
export function hasAuthHeader(headers: Record<string, string> | undefined): boolean {
  return Object.entries(headers || {}).some(([key, value]) => /^(authorization|x-api-key|api-key)$/i.test(key) && String(value).trim().length > 0);
}

/** A pasted token as an Authorization value. Accepts "Bearer abc" or just "abc". */
export function bearerHeader(token: string): string {
  const t = token.trim();
  return /^bearer\s+/i.test(t) ? `Bearer ${t.replace(/^bearer\s+/i, '').trim()}` : `Bearer ${t}`;
}

export class McpCredentialVault {
  readonly file: string;
  private cache: VaultFile | null = null;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, MCP_AUTH_FILE);
  }

  private load(): VaultFile {
    if (this.cache) return this.cache;
    try {
      const json = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<VaultFile>;
      this.cache = { version: 1, servers: json && typeof json.servers === 'object' && json.servers ? json.servers : {} };
    } catch {
      this.cache = { version: 1, servers: {} };
    }
    return this.cache;
  }

  /** Drop the in-memory copy so the next read sees another process's writes (the background runner). */
  reload(): void {
    this.cache = null;
  }

  private save(): void {
    const data = this.load();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get(url: string): McpCredential | undefined {
    const key = credentialKey(url);
    return key ? this.load().servers[key] : undefined;
  }

  update(url: string, patch: Partial<McpCredential>): void {
    const key = credentialKey(url);
    if (!key) throw new Error('Sign-in needs an http(s) server URL.');
    const servers = this.load().servers;
    const next: McpCredential = { ...(servers[key] || {}), ...patch };
    for (const k of Object.keys(next) as Array<keyof McpCredential>) if (next[k] === undefined) delete next[k];
    servers[key] = next;
    this.save();
  }

  setBearer(url: string, token: string): void {
    const t = token.trim();
    this.update(url, { bearer: t || undefined, savedAt: t ? new Date().toISOString() : undefined });
  }

  forget(url: string): void {
    const key = credentialKey(url);
    if (!key) return;
    delete this.load().servers[key];
    this.save();
  }

  /** "token", "oauth" or null: what Nimbus will send for this server. */
  kind(url: string): 'token' | 'oauth' | null {
    const cred = this.get(url);
    if (cred?.bearer) return 'token';
    if (cred?.tokens?.access_token) return 'oauth';
    return null;
  }
}

/** Thrown by the connect-time provider instead of opening a browser. */
export class SignInNeededError extends Error {
  constructor(serverName = 'This server') {
    super(`${serverName} needs a sign-in. Click Sign in, or paste a token.`);
    this.name = 'SignInNeededError';
  }
}

export interface ProviderOptions {
  /** Loopback URL the browser returns to. Defaults to the one saved at the last sign-in. */
  redirectUrl?: string;
  /** Opens the browser. Leave out for connects, where a missing sign-in must not pop a browser. */
  openBrowser?: (url: URL) => void | Promise<void>;
  serverName?: string;
}

/** The SDK's OAuth provider, backed by the vault. */
export class NimbusOAuthProvider implements OAuthClientProvider {
  private readonly stateValue = crypto.randomBytes(16).toString('hex');
  private readonly vault: McpCredentialVault;
  private readonly url: string;
  private readonly options: ProviderOptions;

  constructor(vault: McpCredentialVault, url: string, options: ProviderOptions = {}) {
    this.vault = vault;
    this.url = url;
    this.options = options;
  }

  get redirectUrl(): string {
    return this.options.redirectUrl || this.vault.get(this.url)?.redirectUrl || 'http://127.0.0.1/callback';
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Nimbus',
      client_uri: 'https://github.com/SmtTheSE/Nimbus',
      redirect_uris: [this.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  state(): string {
    return this.stateValue;
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    const cred = this.vault.get(this.url);
    // A registration made for another loopback port would be refused at the redirect; register again.
    if (!cred?.client) return undefined;
    const uris = (cred.client as { redirect_uris?: string[] }).redirect_uris;
    if (this.options.openBrowser && Array.isArray(uris) && !uris.includes(this.redirectUrl)) return undefined;
    return cred.client;
  }

  saveClientInformation(info: OAuthClientInformationMixed): void {
    this.vault.update(this.url, { client: info });
  }

  tokens(): OAuthTokens | undefined {
    return this.vault.get(this.url)?.tokens;
  }

  saveTokens(tokens: OAuthTokens): void {
    this.vault.update(this.url, { tokens, savedAt: new Date().toISOString() });
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    if (!this.options.openBrowser) throw new SignInNeededError(this.options.serverName);
    await this.options.openBrowser(authorizationUrl);
  }

  saveCodeVerifier(codeVerifier: string): void {
    this.vault.update(this.url, { verifier: codeVerifier });
  }

  codeVerifier(): string {
    const v = this.vault.get(this.url)?.verifier;
    if (!v) throw new Error('No sign-in is in progress for this server.');
    return v;
  }

  saveDiscoveryState(state: OAuthDiscoveryState): void {
    this.vault.update(this.url, { discovery: state });
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    return this.vault.get(this.url)?.discovery;
  }

  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): void {
    if (scope === 'all') return this.vault.update(this.url, { client: undefined, tokens: undefined, verifier: undefined, discovery: undefined });
    if (scope === 'client') return this.vault.update(this.url, { client: undefined });
    if (scope === 'tokens') return this.vault.update(this.url, { tokens: undefined });
    if (scope === 'verifier') return this.vault.update(this.url, { verifier: undefined });
    this.vault.update(this.url, { discovery: undefined });
  }
}

export type SignInResult = { ok: true } | { ok: false; error: string };

const DONE_PAGE = (ok: boolean, text: string) => `<!doctype html><meta charset="utf-8"><title>Nimbus</title>
<body style="font:15px -apple-system,Segoe UI,sans-serif;display:grid;place-items:center;height:90vh;color:#0f172a">
<div style="text-align:center"><h2>${ok ? 'Signed in' : 'Sign-in did not finish'}</h2><p>${text}</p></div></body>`;

/**
 * Browser sign-in for one server. Opens a loopback listener on 127.0.0.1,
 * sends the person to the server's sign-in page, waits for the redirect back,
 * and swaps the code for tokens. Resolves once tokens are saved.
 */
export async function signInWithBrowser(
  vault: McpCredentialVault,
  serverUrl: string,
  openBrowser: (url: URL) => void | Promise<void>,
  { timeoutMs = SIGN_IN_TIMEOUT_MS, serverName }: { timeoutMs?: number; serverName?: string } = {},
): Promise<SignInResult> {
  if (!credentialKey(serverUrl)) return { ok: false, error: 'Sign-in needs an http(s) server URL.' };

  let settle!: (value: { code?: string; error?: string }) => void;
  const answered = new Promise<{ code?: string; error?: string }>((resolve) => { settle = resolve; });
  let expectedState = '';
  const listener = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error_description') || url.searchParams.get('error');
    const state = url.searchParams.get('state');
    if (code && expectedState && state !== expectedState) {
      res.writeHead(400, { 'Content-Type': 'text/html' }).end(DONE_PAGE(false, 'The reply did not match this sign-in. Try again from Nimbus.'));
      settle({ error: 'The sign-in reply did not match. Try again.' });
      return;
    }
    res.writeHead(code ? 200 : 400, { 'Content-Type': 'text/html' })
      .end(DONE_PAGE(Boolean(code), code ? 'You can close this tab and go back to Nimbus.' : 'Go back to Nimbus and try again.'));
    settle(code ? { code } : { error: error || 'The server did not send a sign-in code.' });
  });
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (listener.address() as AddressInfo).port;
  const redirectUrl = `http://127.0.0.1:${port}/callback`;
  const timer = setTimeout(() => settle({ error: 'Sign-in timed out. Try again.' }), timeoutMs);

  try {
    vault.update(serverUrl, { redirectUrl });
    const provider = new NimbusOAuthProvider(vault, serverUrl, { redirectUrl, openBrowser, serverName });
    expectedState = provider.state();
    const first = await auth(provider, { serverUrl });
    if (first === 'AUTHORIZED') return { ok: true };
    const reply = await answered;
    if (!reply.code) return { ok: false, error: reply.error || 'Sign-in did not finish.' };
    const second = await auth(provider, { serverUrl, authorizationCode: reply.code });
    if (second !== 'AUTHORIZED') return { ok: false, error: 'The server did not accept the sign-in.' };
    vault.update(serverUrl, { verifier: undefined });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || String(err) };
  } finally {
    clearTimeout(timer);
    listener.close();
  }
}
