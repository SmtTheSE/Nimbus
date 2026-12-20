/**
 * The page the browser shows when a sign-in comes back to Nimbus (Google accounts, web apps). It is
 * served from 127.0.0.1 by the one-time callback listener, so it is fully self-contained: no scripts,
 * no network, a strict CSP. Only transform and opacity animate, and reduced motion turns it all off.
 */
import { SHAPES_BY_ID, eyes, outline } from '../src/mascot/shapes.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The Nimbus cloud as the app draws it (src/mascot): happy when it worked, sorry when it did not. */
function cloud(ok: boolean): string {
  const shape = SHAPES_BY_ID.cumulus;
  const face = eyes(shape, ok ? 'happy' : 'sorry')
    .map((e) => `<path d="${e.d}" stroke-width="${e.width}"/>`)
    .join('');
  return `<svg class="cloud" viewBox="8 8 104 104" fill="none" aria-hidden="true"><defs><radialGradient id="b" gradientUnits="userSpaceOnUse" cx="46" cy="26" r="88"><stop offset="0" stop-color="#e2eeff"/><stop offset=".5" stop-color="#bdd8ff"/><stop offset="1" stop-color="#7cb2ff"/></radialGradient></defs><path d="${outline(shape)}" fill="url(#b)"/><g class="eyes" stroke="#141c3c" stroke-linecap="round" stroke-linejoin="round">${face}</g></svg>`;
}

export interface SignInPageOptions {
  ok: boolean;
  /** What was signed in, e.g. "Gmail". Plain text; escaped here. */
  app?: string;
  /** One line under the title. Plain text; escaped here. */
  text?: string;
  /** Footer line on success: where the sign-in is kept. Plain text; escaped here. */
  note?: string;
}

export function signInPage({ ok, app, text, note = 'Kept on this computer' }: SignInPageOptions): string {
  const title = ok ? (app ? `${app} is connected` : 'You’re signed in') : 'Sign-in didn’t finish';
  const line = text || (ok ? 'Nimbus has it from here. You can close this tab and go back to Nimbus.' : 'Nothing was saved. Go back to Nimbus and try again.');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${esc(title)} · Nimbus</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1e1d1d;--muted:#6b6a67;--spring:linear(0,.048,.163,.312,.47,.62,.751,.858,.94,.999,1.037,1.058,1.067,1.067,1.061,1.052,1.041,1.03,1.021,1.013,1.006,1.002,.998,.997,.996,.995,.996,.996,.997,.998,.998,.999,1)}
@media (prefers-color-scheme:dark){:root{--bg:#1e1d1d;--fg:#e6e5e3;--muted:#a5a4a2}}
*{box-sizing:border-box;margin:0}
body{min-height:100vh;min-height:100dvh;padding:32px 24px 12vh;display:grid;place-items:center;font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--fg);background:var(--bg);-webkit-font-smoothing:antialiased}
main{width:100%;max-width:400px;display:flex;flex-direction:column;align-items:center;text-align:center}
.hop{animation:hop .7s ease-out both;animation-timing-function:var(--spring)}
.cloud{display:block;width:128px;height:128px;overflow:visible;transform-origin:50% 80%;animation:float 4.5s ease-in-out .7s infinite}
h1{margin-top:20px;font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-.015em;text-wrap:balance}
p{margin-top:8px;color:var(--muted);text-wrap:balance}
.note{margin-top:28px;font-size:13px}
h1,p{animation:up .5s ease-out .12s both;animation-timing-function:var(--spring)}
@keyframes hop{from{opacity:0;transform:translateY(28px) scale(.6)}}
@keyframes up{from{opacity:0;transform:translateY(10px)}}
@keyframes float{50%{transform:translateY(-5px) scale(1.015,.985)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style></head>
<body>
<main>
<div class="hop">${cloud(ok)}</div>
<h1>${esc(title)}</h1>
<p>${esc(line)}</p>
<p class="note">${esc(ok ? note : 'Your accounts are unchanged')}</p>
</main>
</body></html>`;
}
