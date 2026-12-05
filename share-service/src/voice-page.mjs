/**
 * Telegram Mini App page for Nimbus voice mode (served at GET /voice by the share-service Worker).
 * Uses strict CSP with SHA-256 hashes for the inline <style> and <script>, and restricts connect-src
 * strictly to the Worker's own origin plus the Gemini Live WebSocket host.
 *
 * Step 2 sets up the strict CSP shell and relay connection; Step 4 builds out the full audio
 * worklet, barge-in playback queue, live captions, mascot orb, and checklist UI.
 */

const GEMINI_LIVE_WS_ORIGIN = 'wss://generativelanguage.googleapis.com';

const STYLE = `
:root{
  color-scheme:light dark;
  --bg:var(--tg-theme-bg-color,#ffffff);
  --fg:var(--tg-theme-text-color,#0d0d0d);
  --mut:var(--tg-theme-hint-color,#6b6b6b);
  --sub:var(--tg-theme-secondary-bg-color,#f2f2f2);
  --btn:var(--tg-theme-button-color,#0d0d0d);
  --btnfg:var(--tg-theme-button-text-color,#ffffff);
  --line:rgba(128,128,128,.22);
  --danger:#dc2626;
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{height:100%;background:var(--bg);color:var(--fg);font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
body{display:flex;flex-direction:column;height:100dvh;overflow:hidden;padding:calc(env(safe-area-inset-top) + 12px) 18px calc(env(safe-area-inset-bottom) + 18px)}
header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#bot{font-size:17px;font-weight:600;letter-spacing:-.01em}
#state{font-size:13px;color:var(--mut)}
main{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;text-align:center}
#orb{width:140px;height:140px;border-radius:999px;background:var(--sub);display:flex;align-items:center;justify-content:center;transition:transform .12s ease}
#msg{max-width:320px;font-size:15px;color:var(--mut)}
footer{display:flex;align-items:center;justify-content:center;gap:16px;padding-top:12px}
button{font:inherit;border:0;cursor:pointer;border-radius:999px;padding:14px 24px;font-weight:600}
#mute{background:var(--sub);color:var(--fg)}
#end{background:var(--danger);color:#fff}
`;

const SCRIPT = `
(function(){
var tg=window.Telegram&&window.Telegram.WebApp;
if(tg){try{tg.ready();tg.expand();}catch(_e){}}
var $=function(id){return document.getElementById(id)};
var params=new URLSearchParams(location.search);
var relayId=params.get('r')||'';
var statusEl=$('state'),msgEl=$('msg'),endBtn=$('end');
function setStatus(s,m){if(statusEl)statusEl.textContent=s;if(msgEl&&m!==undefined)msgEl.textContent=m;}
if(!/^[a-f0-9]{16,64}$/.test(relayId)){
  setStatus('Not linked','Open Voice from your paired Nimbus Telegram chat.');
  return;
}
var proto=location.protocol==='https:'?'wss:':'ws:';
var ws=new WebSocket(proto+'//'+location.host+'/relay/'+relayId+'/phone');
ws.addEventListener('open',function(){
  setStatus('Checking in','Verifying your Telegram session...');
  ws.send(JSON.stringify({type:'join',initData:tg&&tg.initData?tg.initData:''}));
});
ws.addEventListener('message',function(ev){
  var d;try{d=JSON.parse(ev.data);}catch(_e){return;}
  if(d.type==='admitted'){setStatus('Connected','Ready.');}
  else if(d.type==='refused'){setStatus('Not allowed',d.reason||'This chat is not paired with Nimbus.');}
  else if(d.type==='error'){setStatus('Notice',d.message||'Something went wrong.');}
});
ws.addEventListener('close',function(ev){
  if(ev.code===4404)setStatus('Offline','Your computer is asleep or Nimbus is closed.');
  else if(ev.code===4003)setStatus('Not allowed','This chat is not paired with Nimbus.');
  else setStatus('Disconnected','Call ended.');
});
if(endBtn){endBtn.addEventListener('click',function(){try{ws.close(1000,'User hung up');}catch(_e){}if(tg&&tg.close)try{tg.close();}catch(_e){}});}
})();
`;

async function sha256Base64(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}

let cached = null;

/** Builds the Mini App HTML and exact CSP hashes (cached per isolate). */
export async function getVoicePage(origin) {
  if (!cached) {
    const [styleHash, scriptHash] = await Promise.all([sha256Base64(STYLE), sha256Base64(SCRIPT)]);
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Nimbus Voice</title><script src="https://telegram.org/js/telegram-web-app.js"></script><style>${STYLE}</style></head><body><header><div id="bot">Nimbus</div><div id="state">Connecting</div></header><main><div id="orb" aria-live="polite"></div><p id="msg">Starting voice session…</p></main><footer><button id="mute" type="button">Mute</button><button id="end" type="button">Hang up</button></footer><script>${SCRIPT}</script></body></html>`;
    cached = { html, styleHash, scriptHash };
  }
  const wsOrigin = origin.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  const csp = [
    "default-src 'none'",
    `style-src 'sha256-${cached.styleHash}'`,
    `script-src 'sha256-${cached.scriptHash}' https://telegram.org`,
    `connect-src 'self' ${wsOrigin} ${GEMINI_LIVE_WS_ORIGIN}`,
    'img-src data: blob:',
    'media-src blob:',
    'worker-src blob:',
    'frame-ancestors https://web.telegram.org https://*.telegram.org',
  ].join('; ');
  return { html: cached.html, csp, styleHash: cached.styleHash, scriptHash: cached.scriptHash, script: SCRIPT };
}
