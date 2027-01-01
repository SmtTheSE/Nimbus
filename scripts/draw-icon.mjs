// Draws the app, menu bar and website icons (build/icon.svg, assets/tray.svg, the favicon in index.html) with the bots' own mascot code, so the
// icon on disk always matches the mascot in the app. After changing src/mascot/shapes.ts run, in order:
//   node scripts/draw-icon.mjs
//   npx electron scripts/make-icon.mjs && npx electron scripts/render-icons.mjs && node scripts/win-icon.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SHAPES_BY_ID, eyes, outline } from '../src/mascot/shapes.ts';

const root = path.resolve(import.meta.dirname, '..');
const shape = SHAPES_BY_ID.cumulus;
const INK = '#0d1024';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Same mix as shade() in src/mascot/looks.ts. */
const mix = (hex, to, amount) => '#' + rgb(hex).map((v, i) => Math.round(v + (rgb(to)[i] - v) * amount).toString(16).padStart(2, '0')).join('');

const gradient = `<radialGradient id="body" gradientUnits="userSpaceOnUse" cx="46" cy="26" r="88"><stop offset="0%" stop-color="${mix(shape.color, '#ffffff', 0.86)}"/><stop offset="50%" stop-color="${mix(shape.color, '#ffffff', 0.68)}"/><stop offset="100%" stop-color="${mix(shape.color, '#ffffff', 0.42)}"/></radialGradient>`;
const mascot = (small) => [
  `<path d="${outline(shape)}" fill="url(#body)"/>`,
  ...eyes(shape, 'idle', [0, 0], 1, small).map((e) => `<path d="${e.d}" stroke="${mix(shape.color, INK, 0.8)}" stroke-width="${e.width}" stroke-linecap="round"/>`),
].join('\n    ');

// Same tile and placing as renderAppIcons() in src/mascot/app-icon.ts
writeFileSync(path.join(root, 'build/icon.svg'), `<svg width="1024" height="1024" viewBox="0 0 1024 1024" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Written by scripts/draw-icon.mjs -->
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f0f9ff"/><stop offset="100%" stop-color="#dbeafe"/></linearGradient>
    ${gradient}
    <filter id="tileShadow" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#0f172a" flood-opacity="0.18"/></filter>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#tile)" filter="url(#tileShadow)"/>
  <g transform="translate(152 152) scale(6)">
    ${mascot(false)}
  </g>
</svg>
`);
writeFileSync(path.join(root, 'assets/tray.svg'), `<svg width="100" height="100" viewBox="8 8 104 104" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Written by scripts/draw-icon.mjs -->
  <defs>${gradient}</defs>
  <g>
    ${mascot(true)}
  </g>
</svg>
`);

// The website's tab icon: the mascot alone, as large as the square allows, in the page itself so it is there at once
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 104 104" fill="none"><defs>${gradient}</defs>${mascot(true).replace(/\n\s*/g, '')}</svg>`;
const page = path.join(root, 'index.html');
const html = readFileSync(page, 'utf8');
const LINK = /(rel="icon"\s+type="image\/svg\+xml"\s+href=")[^"]*(")/;
if (!LINK.test(html)) throw new Error('index.html has no SVG icon link to update');
writeFileSync(page, html.replace(LINK, (_all, open, close) => open + 'data:image/svg+xml,' + encodeURIComponent(favicon).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%2F/g, '/').replace(/%3A/g, ':') + close));
