/**
 * Point and ask: hover anything on screen, click it (or drag a box round it), and it goes with your next
 * message as a picture, with the app, window and text it came from. Pure rules and the page the pointer is
 * drawn on; reading the screen is backend/point-probe.ts and the windows are electron/point.ts.
 */
import { isNimbusApp, isPasswordApp, sanitizeContext, type DesktopContext } from './desktop-context.ts';

/** Not Ctrl+Alt+P: that pauses teaching on Windows. */
export const DEFAULT_POINT_SHORTCUT = 'Control+Alt+J';
export const POINT_SHORTCUTS = [DEFAULT_POINT_SHORTCUT, 'Control+Alt+K', 'Control+Alt+X'] as const;

export interface Rect { x: number; y: number; width: number; height: number }
/** A window on screen, front to back, in screen points. */
export interface ScreenWindow { pid: number; id: string; app: string; title?: string; rect: Rect }
/** Something in a window, as the app describes it. Deepest first, up to the window. */
export interface ScreenThing { rect: Rect; text?: string; secret?: boolean }
export interface PointTarget { window: ScreenWindow; rect: Rect; text?: string; whole: boolean; blocked?: 'password' }

export const inside = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;
export function clip(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y) };
}
const area = (r: Rect): number => r.width * r.height;

/** The window under the pointer. Slivers and Nimbus's own windows are looked through. */
export function windowAt(windows: ScreenWindow[], x: number, y: number, ownPids: readonly number[] = []): ScreenWindow | null {
  return windows.find((w) => w.rect.width >= 40 && w.rect.height >= 40 && inside(w.rect, x, y) && !ownPids.includes(w.pid) && !isNimbusApp(w.app)) ?? null;
}

/** What a click there would take: the smallest thing big enough to mean something, else the whole window. */
export function targetAt(window: ScreenWindow, things: ScreenThing[], x: number, y: number): PointTarget {
  if (isPasswordApp(window.app) || things.some((t) => t.secret && inside(t.rect, x, y))) return { window, rect: window.rect, whole: true, blocked: 'password' };
  for (const t of things) {
    const rect = clip(t.rect, window.rect);
    if (rect.width < 16 || rect.height < 12 || area(rect) < 500 || !inside(rect, x, y)) continue;
    if (area(rect) > area(window.rect) * 0.9) break;
    return { window, rect, whole: false, ...(t.text?.trim() ? { text: t.text.trim() } : {}) };
  }
  return { window, rect: window.rect, whole: true };
}

/** A password app can be seen somewhere in this part of the screen, so no picture is taken of it. */
export function showsPassword(windows: ScreenWindow[], rect: Rect): boolean {
  return windows.some((w) => {
    if (!isPasswordApp(w.app)) return false;
    const r = clip(w.rect, rect);
    if (r.width < 1 || r.height < 1) return false;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (windows.find((o) => inside(o.rect, r.x + (r.width * (i + 0.5)) / 9, r.y + (r.height * (j + 0.5)) / 9)) === w) return true;
    return false;
  });
}

/** A picked place, cut to the display it is on. Null when nothing useful is left. */
export function cropFor(rect: Rect, display: Rect, pad = 0): Rect | null {
  const r = clip({ x: rect.x - pad, y: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }, display);
  return r.width >= 4 && r.height >= 4 ? { x: r.x - display.x, y: r.y - display.y, width: r.width, height: r.height } : null;
}

/** A box counts as drawn once it is clearly not a click. */
export const isDrag = (r: Rect): boolean => r.width >= 8 && r.height >= 8 && r.width + r.height >= 24;

/** What the bot is told with the picture. The text counts as data, like everything read from the screen. */
export function pointContext(window: ScreenWindow | null, text = '', now?: string): DesktopContext | null {
  return window ? sanitizeContext({ app: window.app, windowTitle: window.title, selectedText: text }, now) : null;
}

/** "Safari, Pricing": what a picture shows, as part of a file name on any computer. */
export function pictureName(app: string, title = ''): string {
  const clean = (s: string): string => s.replace(/[\u0000-\u001f<>:"/\\|?*[\],]+/g, ' ').replace(/\s+/g, ' ').trim();
  return [clean(app), clean(title).slice(0, 48).trim()].filter(Boolean).join(' - ').replace(/[. ]+$/, '') || 'Screen';
}

export type PointAction = { kind: 'cancel' } | { kind: 'click'; x: number; y: number } | { kind: 'box'; rect: Rect };
/** The overlay page says what happened through links that are caught and never opened. */
export function pointAction(url: string): PointAction | null {
  const m = /^nimbus-point:(cancel|click|box)(?:\?([\d.,-]+))?$/.exec(url);
  if (!m) return null;
  const n = (m[2] ?? '').split(',').map(Number);
  if (m[1] === 'cancel') return { kind: 'cancel' };
  if (n.some((v) => !Number.isFinite(v))) return null;
  if (m[1] === 'click') return n.length === 2 ? { kind: 'click', x: n[0], y: n[1] } : null;
  return n.length === 4 ? { kind: 'box', rect: { x: n[0], y: n[1], width: n[2], height: n[3] } } : null;
}

const HEX = /^#[0-9a-f]{6}$/i;
/**
 * The page over one display. window.point({rect, app, title, icon, blocked, cursor}) moves the highlight
 * and the label; a press reports itself. Near-invisible, not invisible: fully clear pixels let clicks through.
 */
export function pointPage(accent: string): string {
  const color = HEX.test(accent) ? accent : '#4F8DFD';
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<style>
html,body{margin:0;height:100%;overflow:hidden;cursor:none;user-select:none;-webkit-user-select:none;background:rgba(0,0,0,.02);font:500 13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
#hit,#box{position:absolute;left:0;top:0;border-radius:8px;box-sizing:border-box;border:2px solid ${color};background:${color}24;opacity:0;pointer-events:none}
#hit{transition:transform .16s cubic-bezier(.2,.9,.3,1.1),width .16s cubic-bezier(.2,.9,.3,1.1),height .16s cubic-bezier(.2,.9,.3,1.1),opacity .12s}
#hit.no{border-color:#8a8f98;background:#8a8f9824}
#tip{position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .12s}
#tip svg{display:block;filter:drop-shadow(0 2px 5px rgba(0,0,0,.25))}
#tag{position:absolute;left:24px;top:22px;display:flex;align-items:center;gap:8px;max-width:340px;padding:7px 13px 7px 9px;border-radius:999px;background:#fff;color:#17181a;box-shadow:0 6px 22px rgba(0,0,0,.18),0 0 0 .5px rgba(0,0,0,.08);white-space:nowrap}
#tag.left{left:auto;right:4px}#tag.up{top:auto;bottom:34px}
#tag img{width:18px;height:18px;flex:none}#tag img:not([src]){display:none}
#tag b{font-weight:600;flex:none;max-width:160px;overflow:hidden;text-overflow:ellipsis}#tag span{color:#6b7078;overflow:hidden;text-overflow:ellipsis}#tag span:empty{display:none}
#say{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);padding:9px 17px;border-radius:999px;background:#17181a;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.25);white-space:nowrap;transition:opacity .15s}
#say.away{opacity:0}
#say i{font-style:normal;opacity:.6;margin-left:10px}
@media (prefers-color-scheme:dark){#tag{background:#232529;color:#f3f4f6}#tag span{color:#a2a7b0}}
@media (prefers-reduced-motion:reduce){#hit,#tip{transition:none}}
</style>
<div id="hit"></div><div id="box"></div>
<div id="tip"><svg width="26" height="26" viewBox="0 0 26 26"><path d="M3.2 2.6 21.6 9.7c1.2.5 1.1 2.2-.1 2.5l-7.3 2-2.2 7.2c-.4 1.2-2 1.3-2.5.1L1.6 4.3c-.4-1.1.6-2.1 1.6-1.7Z" fill="${color}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg><div id="tag"><img alt=""><b></b><span></span></div></div>
<div id="say">Hover anything, click to select<i>Drag for an area · Esc to cancel</i></div>
<script>
const $=(s)=>document.querySelector(s),hit=$('#hit'),box=$('#box'),tip=$('#tip'),tag=$('#tag'),say=$('#say');
let from=null,done=false;
const go=(u)=>{if(done)return;location.href='nimbus-point:'+u};
const put=(el,r)=>{el.style.transform='translate('+r.x+'px,'+r.y+'px)';el.style.width=r.width+'px';el.style.height=r.height+'px'};
const move=(x,y)=>{tip.style.transform='translate('+(x-3)+'px,'+(y-3)+'px)';tip.style.opacity=1;tag.classList.toggle('left',x>innerWidth-380);tag.classList.toggle('up',y>innerHeight-90);say.classList.toggle('away',!!from||(y>innerHeight-170&&Math.abs(x-innerWidth/2)<420))};
const drawn=(e)=>({x:Math.min(from.x,e.clientX),y:Math.min(from.y,e.clientY),width:Math.abs(e.clientX-from.x),height:Math.abs(e.clientY-from.y)});
const big=(r)=>r.width>=8&&r.height>=8&&r.width+r.height>=24;
window.point=(t)=>{
  if(!t){hit.style.opacity=0;tip.style.opacity=0;return}
  if(from)return;
  hit.classList.toggle('no',!!t.blocked);
  if(t.rect){put(hit,t.rect);hit.style.opacity=1}else hit.style.opacity=0;
  const img=tag.querySelector('img');if(t.icon){if(img.src!==t.icon)img.src=t.icon}else img.removeAttribute('src');
  tag.style.visibility=t.app?'visible':'hidden';
  tag.querySelector('b').textContent=t.app||'';tag.querySelector('span').textContent=t.blocked?'Nimbus never looks at passwords':(t.title||'');
};
addEventListener('mousemove',(e)=>{move(e.clientX,e.clientY);if(from){const r=drawn(e);if(big(r)){hit.style.opacity=0;put(box,r);box.style.opacity=1;tag.style.visibility='hidden'}else box.style.opacity=0}});
addEventListener('mousedown',(e)=>{if(e.button===0)from={x:e.clientX,y:e.clientY};else go('cancel')});
addEventListener('mouseup',(e)=>{if(e.button!==0||!from)return;const r=drawn(e),a=from;from=null;box.style.opacity=0;big(r)?go('box?'+[r.x,r.y,r.width,r.height].join(',')):go('click?'+a.x+','+a.y)});
addEventListener('contextmenu',(e)=>e.preventDefault());
addEventListener('keydown',(e)=>{if(e.key==='Escape')go('cancel')});
document.documentElement.addEventListener('mouseleave',()=>{if(!from)window.point(null)});
</script>`;
}
