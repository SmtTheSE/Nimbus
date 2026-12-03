/**
 * Turns the Add Server form into a server config, or says what is missing. Pure, so it is tested
 * without a browser.
 */

export interface McpServerForm {
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  argsText: string;
  url: string;
  token: string;
  envText: string;
}

export interface McpServerDraft {
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string[];
  url: string;
  env: Record<string, string>;
  enabled: true;
  /** Pasted token for an HTTP server. Main saves it with Nimbus's sign-ins, not in the server config. */
  token?: string;
}

/** Split an argument line like a shell would for quotes: `-y "my dir" 'a b'` → [-y, my dir, a b]. */
export function splitArgs(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let has = false;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has || cur) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has || cur) out.push(cur);
  return out;
}

/** KEY=value lines. Blank lines and # comments are skipped; a line without "=" is an error. */
export function parseEnvLines(text: string): { ok: true; env: Record<string, string> } | { ok: false; error: string } {
  const env: Record<string, string> = {};
  for (const [i, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    const key = eq > 0 ? line.slice(0, eq).trim().replace(/^export\s+/, '') : '';
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      return { ok: false, error: `Line ${i + 1} of the environment variables should look like NAME=value.` };
    }
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    env[key] = value;
  }
  return { ok: true, env };
}

export function buildMcpServerDraft(form: McpServerForm): { ok: true; config: McpServerDraft } | { ok: false; error: string } {
  const name = form.name.trim();
  if (!name) return { ok: false, error: 'Give the server a name.' };
  if (form.transport === 'http') {
    const url = form.url.trim();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { ok: false, error: 'Enter the full server URL, starting with https://.' };
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { ok: false, error: 'The server URL must start with https:// or http://.' };
    const token = form.token.trim();
    return { ok: true, config: { name, transport: 'http', command: '', args: [], url, env: {}, enabled: true, ...(token ? { token } : {}) } };
  }
  const command = form.command.trim();
  if (!command) return { ok: false, error: 'Enter the command that starts the server, like npx or node.' };
  const env = parseEnvLines(form.envText);
  if (!env.ok) return env;
  return { ok: true, config: { name, transport: 'stdio', command, args: splitArgs(form.argsText), url: '', env: env.env, enabled: true } };
}
