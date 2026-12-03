/** Replaces var(--name, fallback) with the value resolved on `el`, recursively. */
export function resolveVars(value: string, lookup: (name: string) => string): string {
  let out = value;
  for (let i = 0; i < 8 && out.includes('var('); i++) {
    out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_m, name: string, fallback?: string) => {
      const v = lookup(name).trim();
      return v || (fallback ?? '').trim();
    });
  }
  return out;
}
