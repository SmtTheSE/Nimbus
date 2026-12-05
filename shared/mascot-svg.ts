/**
 * Turns a rendered mascot (CloudMascotAvatar markup) into a static SVG a strict page can show:
 * every var(--x) becomes its value, inline style="" becomes presentation attributes (the phone
 * page's CSP allows no inline styles), and gradient ids get a per-bot suffix so many mascots can
 * share one page. Anything that could run code is refused.
 */

export interface MascotFace {
  idle: string;
  thinking: string;
  small: string;
}

/** The largest one face may be: an uploaded avatar is a data URL inside the SVG. */
export const MAX_FACE_CHARS = 400_000;

const STYLE_TO_ATTR = /^(opacity|fill|fill-opacity|stroke|stroke-width|stroke-opacity|transform-origin|transform-box|mix-blend-mode|filter)$/;

export function toStaticSvg(markup: string, idSuffix: string, theme: Record<string, string>): string {
  if (!/^[a-z0-9-]+$/i.test(idSuffix)) throw new Error('bad id suffix');
  const local: Record<string, string> = {};
  let svg = markup.replace(/ style="([^"]*)"/g, (_m, css: string) =>
    css
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const i = d.indexOf(':');
        const prop = d.slice(0, i).trim();
        const val = d.slice(i + 1).trim();
        if (prop.startsWith('--')) {
          local[prop] = val; // the face's ink on dark bodies: resolved below
          return '';
        }
        return STYLE_TO_ATTR.test(prop) ? ` ${prop}="${val}"` : '';
      })
      .join(''),
  );
  // var(--a, var(--b)) resolves from the inside out
  for (let i = 0; i < 4 && svg.includes('var(--'); i++) {
    svg = svg.replace(/var\((--[a-z0-9-]+)(?:,\s*([^()]*))?\)/gi, (_m, name: string, fallback?: string) => local[name] ?? theme[name] ?? fallback?.trim() ?? 'currentColor');
  }
  svg = svg.replace(/_R_[a-z0-9]*_/gi, `_${idSuffix}_`);
  checkSafeSvg(svg);
  return svg;
}

/** Refuses markup that isn't a plain SVG drawing. */
export function checkSafeSvg(svg: unknown): asserts svg is string {
  if (typeof svg !== 'string' || !svg.startsWith('<svg') || !svg.endsWith('</svg>')) throw new Error('not an SVG');
  if (svg.length > MAX_FACE_CHARS) throw new Error('mascot too big');
  if (/<(script|foreignObject|iframe|style|a)\b|\son[a-z]+\s*=|javascript:|\sstyle=/i.test(svg)) throw new Error('mascot SVG has something that is not a drawing');
  for (const m of svg.matchAll(/\shref="([^"]*)"/g)) if (!/^(#|data:image\/(png|jpeg|webp);base64,)/.test(m[1])) throw new Error('mascot SVG links outside itself');
}

/** Checks faces sent from the app window before the phone page may show them. */
export function parseFaces(raw: unknown): Record<string, MascotFace> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('faces must be an object');
  const out: Record<string, MascotFace> = {};
  for (const [id, f] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
    if (!/^[\w-]{1,80}$/.test(id) || !f || typeof f !== 'object') continue;
    const { idle, thinking, small } = f as Record<string, unknown>;
    checkSafeSvg(idle);
    checkSafeSvg(thinking);
    checkSafeSvg(small);
    out[id] = { idle, thinking, small };
  }
  return out;
}
