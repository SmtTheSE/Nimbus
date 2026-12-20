/**
 * Values a connector needs from the person before it can start: its own server address, a key, an id.
 * A plugin writes them as ${NAME} in its server entry and describes each one under `variables`.
 */
export interface SetupField {
  name: string;
  title: string;
  description?: string;
  /** A page that explains where to find it. */
  link?: string;
  /** Shown as dots while typing. */
  secret?: boolean;
  /** The server has its own default, so it can stay empty. */
  optional?: boolean;
}

interface Fillable {
  url?: string;
  headers?: Record<string, string>;
  args?: string[];
  env?: Record<string, string>;
}

const PLACEHOLDER = /\$\{([A-Za-z_]\w*)\}/g;
/** Filled in by Nimbus or Antigravity itself, never asked. */
const OWN = new Set(['PLUGIN_ROOT', 'PLUGIN_DATA']);
const SECRET = /KEY(?!_?ID)|TOKEN|SECRET|PASSWORD/i;

const namesIn = (text: string): string[] => [...text.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((n) => !OWN.has(n));

function label(name: string): string {
  const words = name.toLowerCase().replace(/_/g, ' ').trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(/\b(api|url|uri|id|mcp)\b/gi, (w) => w.toUpperCase());
}

/** The fields one server asks for, in the plugin's own order. Empty: nothing to fill in. */
export function setupFields(server: Fillable, declared?: unknown): SetupField[] {
  const must = new Set([server.url || '', ...Object.values(server.headers || {}), ...(server.args || [])].flatMap(namesIn));
  const used = new Set([...must, ...Object.values(server.env || {}).flatMap(namesIn)]);
  if (!used.size) return [];
  const about = new Map<string, Record<string, unknown>>();
  for (const v of Array.isArray(declared) ? declared : []) {
    if (v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string') about.set((v as { name: string }).name, v as Record<string, unknown>);
  }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return [...new Set([...about.keys(), ...used])].filter((n) => used.has(n)).map((name) => {
    const v = about.get(name);
    const description = text(v?.description);
    const link = text(v?.link);
    return {
      name,
      title: text(v?.title) || label(name),
      ...(description ? { description } : {}),
      ...(link && /^https:\/\//i.test(link) ? { link } : {}),
      ...(v?.secret === true || SECRET.test(name) ? { secret: true } : {}),
      ...(!must.has(name) && /\bdefault:/i.test(description || '') ? { optional: true } : {}),
    };
  });
}

const fillText = (text: string, values: Record<string, string | undefined>): string =>
  text.replace(PLACEHOLDER, (whole, name: string) => (OWN.has(name) ? whole : values[name]?.trim() || whole));

/** The server entry with the person's values in place. An env value left empty is not sent at all. */
export function fillServer<T extends Fillable>(server: T, values: Record<string, string | undefined>): T {
  const map = (o: Record<string, string> | undefined) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fillText(v, values)]));
  const env = map(server.env);
  return {
    ...server,
    ...(server.url !== undefined ? { url: fillText(server.url, values) } : {}),
    ...(server.headers ? { headers: map(server.headers) } : {}),
    ...(server.args ? { args: server.args.map((a) => fillText(a, values)) } : {}),
    ...(env ? { env: Object.fromEntries(Object.entries(env).filter(([, v]) => !namesIn(v).length)) } : {}),
  };
}

/** Needed fields that still have no value. */
export function missingFields(fields: SetupField[], values: Record<string, string | undefined>): SetupField[] {
  return fields.filter((f) => !f.optional && !values[f.name]?.trim());
}

/** "n8n needs your n8n MCP server URL. Click Set up." */
export function setupText(name: string, missing: SetupField[]): string {
  const what = missing.map((f) => f.title);
  const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0];
  return `${name} needs a few details from you first: ${list}.`;
}
