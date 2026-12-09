/**
 * "Show me": instead of doing a job, the bot points at where you click. Your bot's own cloud glides
 * to each spot on the screen with a numbered caption, you do the clicking, and the guide moves on
 * when you have been there (or on Next). "Do it for me" turns the same steps into a normal turn.
 *
 * Pure: the step rules, the cursor-progress rule and the overlay page. The main process
 * (electron/show-me-overlay.ts) draws it in a click-through window; the bot asks for it with the
 * os_show_me tool (mcp-server/os-control-mcp.mjs → gateway /api/show-me).
 */

export const MAX_STEPS = 8;
export const MAX_LABEL = 80;
export const MAX_HINT = 140;
/** How close (in screen points) the pointer must come to count as "you went there". */
export const NEAR_PX = 28;
/** How long the pointer has to rest there, so passing over the spot doesn't count. */
export const DWELL_MS = 350;

export interface ShowMeStep {
  /** In screenshot pixels of the main display (as os_screenshot returns), unless space is "points". */
  x: number;
  y: number;
  /** What to do there, short: "Click Share". */
  label: string;
  /** Optional second line: "It's the blue button, top right." */
  hint?: string;
}

export interface ShowMeRequest {
  title: string;
  steps: ShowMeStep[];
  space: 'screenshot' | 'points';
}

export class ShowMeError extends Error {
  override name = 'ShowMeError';
}

const line = (v: unknown, max: number): string => {
  const t = String(v ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** Checks what the bot sent. Throws ShowMeError with a reason the bot can act on. */
export function parseShowMe(raw: unknown): ShowMeRequest {
  if (!raw || typeof raw !== 'object') throw new ShowMeError('Send steps: a list of { x, y, label }.');
  const r = raw as Record<string, unknown>;
  const list = Array.isArray(r.steps) ? r.steps : [];
  if (!list.length) throw new ShowMeError('Send at least one step: { x, y, label }.');
  if (list.length > MAX_STEPS) throw new ShowMeError(`Show at most ${MAX_STEPS} steps at a time; show the first ${MAX_STEPS}, then the rest after the user gets there.`);
  const steps = list.map((s, i): ShowMeStep => {
    const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const x = Number(o.x);
    const y = Number(o.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > 20000 || y > 20000) throw new ShowMeError(`Step ${i + 1} needs x and y on the screen, from os_screenshot.`);
    const label = line(o.label, MAX_LABEL);
    if (!label) throw new ShowMeError(`Step ${i + 1} needs a short label, like "Click Share".`);
    const hint = line(o.hint, MAX_HINT);
    return { x: Math.round(x), y: Math.round(y), label, ...(hint ? { hint } : {}) };
  });
  const title = line(r.title, MAX_LABEL) || steps[0].label;
  return { title, steps, space: r.space === 'points' ? 'points' : 'screenshot' };
}

/** Screenshot pixels → screen points (macOS Retina is 2 px per point; Windows uses its scale factor). */
export function toPoints(step: ShowMeStep, space: ShowMeRequest['space'], scale: number): { x: number; y: number } {
  const s = space === 'points' || !(scale > 0) ? 1 : scale;
  return { x: Math.round(step.x / s), y: Math.round(step.y / s) };
}

/**
 * Follows the pointer through the steps. A step counts as done once the pointer has rested near the
 * target for DWELL_MS and then moved away (you clicked and went on), so a pass over the spot doesn't.
 */
export class GuideProgress {
  private arrivedAt: number | null = null;
  index = 0;
  readonly count: number;

  constructor(count: number) {
    this.count = count;
  }

  get finished(): boolean {
    return this.index >= this.count;
  }

  /** Feed the pointer position and the current target (both in points). Returns true when the step advanced. */
  pointer(p: { x: number; y: number }, target: { x: number; y: number }, now: number): boolean {
    if (this.finished) return false;
    const near = Math.hypot(p.x - target.x, p.y - target.y) <= NEAR_PX;
    if (near) {
      this.arrivedAt ??= now;
      return false;
    }
    const stayed = this.arrivedAt !== null && now - this.arrivedAt >= DWELL_MS;
    this.arrivedAt = null;
    if (!stayed) return false;
    this.index += 1;
    return true;
  }

  next(): void {
    this.arrivedAt = null;
    if (!this.finished) this.index += 1;
  }

  back(): void {
    this.arrivedAt = null;
    if (this.index > 0) this.index -= 1;
  }
}

/** The prompt "Do it for me" sends to the same chat: the steps it just showed, now done for real. */
export function doItPrompt(req: ShowMeRequest, from = 0): string {
  const left = req.steps.slice(from);
  return [
    `Go ahead and do this for me now: ${req.title}.`,
    'These are the steps you just showed me on screen:',
    ...left.map((s, i) => `${i + 1}. ${s.label}${s.hint ? ` (${s.hint})` : ''}`),
    'Take a fresh screenshot first, since the screen may have changed.',
  ].join('\n');
}

/** What the guide card in the floating mascot shows. */
export interface ShowMeState {
  id: string;
  title: string;
  index: number;
  count: number;
  label: string;
  hint?: string;
  done: boolean;
  projectId?: string;
}

/** A plain cloud for when the bot's own face isn't available. `accent` is a #rrggbb colour. */
export function plainCloudSvg(accent: string): string {
  const c = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#3186ff';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><path d="M18 42h30a12 12 0 0 0 1-24 15 15 0 0 0-29-3 11 11 0 0 0-2 27z" fill="#fff" stroke="${c}" stroke-width="2.5"/><circle cx="26" cy="27" r="2.4" fill="#1f2937"/><circle cx="38" cy="27" r="2.4" fill="#1f2937"/><path d="M29 33q3 2.5 6 0" stroke="#1f2937" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="21" cy="32" r="2.6" fill="${c}" opacity=".35"/><circle cx="43" cy="32" r="2.6" fill="${c}" opacity=".35"/></svg>`;
}

/**
 * The overlay page: a transparent, click-through layer over the whole display. Only transform and
 * opacity animate; reduced motion jumps instead of gliding. `window.guide(step)` moves it,
 * `window.guideHide()` fades it out. The face SVG is already checked safe (shared/mascot-svg.ts).
 */
export function overlayPage(faceSvg: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-user-select:none;user-select:none}
#g{position:fixed;left:0;top:0;opacity:0;transition:opacity 150ms cubic-bezier(.2,0,0,1)}
#g.on{opacity:1}
.mover{position:absolute;left:0;top:0;will-change:transform;transition:transform 520ms cubic-bezier(.22,.8,.2,1)}
.ring{position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;box-sizing:border-box;border:2.5px solid #fff;
box-shadow:0 0 0 1.5px rgba(0,0,0,.55),0 0 18px rgba(0,0,0,.25),inset 0 0 0 1.5px rgba(0,0,0,.35)}
.ping{position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,.9);
animation:ping 1.6s cubic-bezier(.2,0,0,1) infinite}
@keyframes ping{0%{transform:scale(.8);opacity:.9}100%{transform:scale(1.9);opacity:0}}
.cloud{position:absolute;left:-78px;top:-74px;width:58px;height:44px;filter:drop-shadow(0 6px 10px rgba(0,0,0,.25));animation:bob 2.4s ease-in-out infinite}
.low .cloud{top:30px}
.cloud svg,.cloud img{width:100%;height:100%;display:block}
@keyframes bob{50%{transform:translateY(-3px)}}
.cap{position:absolute;left:30px;top:-18px;width:max-content;max-width:320px;padding:7px 12px 8px 8px;border-radius:14px;background:rgba(20,20,22,.94);color:#fafafa;
box-shadow:0 10px 30px rgba(0,0,0,.3),0 0 0 1px rgba(255,255,255,.08);display:flex;gap:8px;align-items:flex-start;
transition:opacity 150ms cubic-bezier(.2,0,0,1)}
.cap.flip{left:auto;right:30px}
.cap.swap{opacity:0}
.n{flex:none;min-width:22px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:7px;background:#fafafa;color:#111;font-weight:700;font-size:11px;line-height:20px;text-align:center;margin-top:1px}
.t{font-size:13.5px;line-height:20px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:280px}
.h{font-size:12px;line-height:16px;color:rgba(250,250,250,.72);margin-top:1px;white-space:normal}
@media (prefers-reduced-motion: reduce){.mover{transition:none}.ping,.cloud{animation:none}#g,.cap{transition:none}}
</style></head><body>
<div id="g"><div class="mover" id="m"><div class="ping"></div><div class="ring"></div><div class="cloud" id="face">${faceSvg}</div>
<div class="cap" id="cap"><span class="n" id="n"></span><span><div class="t" id="t"></div><div class="h" id="h"></div></span></div></div></div>
<script>
window.guide = (s) => {
  const g = document.getElementById('g'), m = document.getElementById('m'), cap = document.getElementById('cap');
  const first = !g.classList.contains('on');
  if (first) { m.style.transition = 'none'; }
  m.style.transform = 'translate(' + s.x + 'px,' + s.y + 'px)';
  cap.classList.toggle('flip', s.x > innerWidth - 380);
  m.classList.toggle('low', s.y < 90);
  cap.classList.add('swap');
  setTimeout(() => {
    document.getElementById('n').textContent = s.count > 1 ? (s.index + 1) + '/' + s.count : '';
    document.getElementById('n').style.display = s.count > 1 ? '' : 'none';
    document.getElementById('t').textContent = s.label;
    const h = document.getElementById('h'); h.textContent = s.hint || ''; h.style.display = s.hint ? '' : 'none';
    cap.classList.remove('swap');
  }, first ? 0 : 160);
  if (first) { void m.offsetWidth; m.style.transition = ''; g.classList.add('on'); }
};
window.guideHide = () => document.getElementById('g').classList.remove('on');
</script></body></html>`;
}

/** Words that ask where to click or how to do something in an app: Show me may fit. */
export function asksToBeShown(text: string): boolean {
  const s = String(text || '').toLowerCase();
  return (
    /\bshow me\b/.test(s) ||
    /\bwhere(?:'s| is| are| do i find| can i find)\b/.test(s) ||
    /\bhow (?:do|can|would) i (?:turn|switch|change|find|open|enable|disable|set|get to|add|remove|connect|share|export)\b/.test(s)
  );
}

/** Sent with such a message, since a long-running conversation may not have the latest instructions. */
export const SHOW_ME_TOOL_NOTE =
  '(Nimbus: if this asks where to click or how to do something in an app on this computer, point instead of listing steps: open the app with os_open_app if it is not on screen, take os_screenshot, then call os_show_me with the first steps you can see (x, y in that screenshot\'s pixels, a short label each). Reply in one short line. Do not click for them unless they ask you to do it. If it is about something else, ignore this note.)';
