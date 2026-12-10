/**
 * The page the browser shows when a sign-in comes back to Nimbus (Google accounts, web apps). It is
 * served from 127.0.0.1 by the one-time callback listener, so it is fully self-contained: no scripts,
 * no network, a strict CSP. Only transform and opacity animate, and reduced motion turns it all off.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const CLOUD = `<svg class="cloud" viewBox="0 0 64 48" aria-hidden="true"><path d="M18 42h30a12 12 0 0 0 1-24 15 15 0 0 0-29-3 11 11 0 0 0-2 27z" fill="#fff"/><circle cx="26" cy="27" r="2.4" fill="#1f2937"/><circle cx="38" cy="27" r="2.4" fill="#1f2937"/><path d="M29 33q3 2.5 6 0" stroke="#1f2937" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="21" cy="32" r="2.6" fill="#ff7a9a" opacity=".45"/><circle cx="43" cy="32" r="2.6" fill="#ff7a9a" opacity=".45"/></svg>`;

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
  const badge = ok
    ? '<path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
    : '<path d="M11 11l10 10M21 11L11 21" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${esc(title)} · Nimbus</title>
<style>
:root{--bg1:#eef4ff;--bg2:#fdf2f8;--ink:#0f172a;--muted:#5b6475;--card:rgba(255,255,255,.72);--line:rgba(15,23,42,.08);--ok:#16a34a;--bad:#dc2626;--sky:#7aa7ff;--rose:#ffb3c8;--mint:#9fe6c9}
@media (prefers-color-scheme:dark){:root{--bg1:#0c1222;--bg2:#1a1020;--ink:#eef2ff;--muted:#a3abc0;--card:rgba(20,24,38,.66);--line:rgba(255,255,255,.08);--ok:#4ade80;--bad:#f87171;--sky:#3557b8;--rose:#7a3352;--mint:#1f6f57}}
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Inter,sans-serif;color:var(--ink);background:linear-gradient(160deg,var(--bg1),var(--bg2));display:grid;place-items:center;overflow:hidden;-webkit-font-smoothing:antialiased}
.blob{position:fixed;border-radius:50%;filter:blur(60px);opacity:.55;will-change:transform}
.b1{width:46vmax;height:46vmax;left:-12vmax;top:-14vmax;background:var(--sky);animation:drift 18s ease-in-out infinite alternate}
.b2{width:38vmax;height:38vmax;right:-10vmax;bottom:-12vmax;background:var(--rose);animation:drift 22s ease-in-out infinite alternate-reverse}
.b3{width:24vmax;height:24vmax;right:18vmax;top:-8vmax;background:var(--mint);opacity:.35;animation:drift 26s ease-in-out infinite alternate}
@keyframes drift{to{transform:translate3d(4vmax,3vmax,0) scale(1.08)}}
main{position:relative;width:min(440px,calc(100vw - 32px));padding:40px 36px 32px;text-align:center;background:var(--card);border:1px solid var(--line);border-radius:28px;box-shadow:0 30px 80px -30px rgba(15,23,42,.35),0 1px 0 rgba(255,255,255,.4) inset;-webkit-backdrop-filter:blur(24px) saturate(1.4);backdrop-filter:blur(24px) saturate(1.4);animation:rise .6s cubic-bezier(.2,.8,.2,1) both}
@keyframes rise{from{opacity:0;transform:translateY(14px) scale(.98)}}
.mark{position:relative;width:112px;height:92px;margin:0 auto 18px}
.cloud{width:112px;height:84px;filter:drop-shadow(0 10px 18px rgba(49,134,255,.28));animation:float 4.5s ease-in-out infinite}
@keyframes float{50%{transform:translateY(-6px)}}
.badge{position:absolute;right:-2px;bottom:0;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:#fff;background:var(--state);box-shadow:0 0 0 4px var(--card),0 8px 18px -6px var(--state);animation:pop .5s .35s cubic-bezier(.3,1.6,.5,1) both}
.badge svg{width:22px;height:22px}
@keyframes pop{from{opacity:0;transform:scale(.3)}}
h1{text-wrap:balance;margin:0 0 8px;font-size:22px;line-height:1.25;font-weight:650;letter-spacing:-.01em}
p{margin:0 auto;max-width:36ch;color:var(--muted);text-wrap:balance}
.foot{margin-top:26px;padding-top:16px;border-top:1px solid var(--line);display:flex;align-items:center;justify-content:center;gap:8px;font-size:12.5px;color:var(--muted)}
.dot{width:7px;height:7px;border-radius:50%;background:var(--state)}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style></head>
<body style="--state:var(${ok ? '--ok' : '--bad'})">
<div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
<main role="main">
<div class="mark">${CLOUD}<span class="badge" aria-hidden="true"><svg viewBox="0 0 32 32">${badge}</svg></span></div>
<h1>${esc(title)}</h1>
<p>${esc(line)}</p>
<div class="foot"><span class="dot"></span>${esc(ok ? note : 'Your accounts are unchanged')}</div>
</main>
</body></html>`;
}
