/**
 * Makes the cloud mascots alive: eyes that jump around, rest, blink and follow the pointer, and edges that
 * slowly billow. One loop drives every mascot in the window, and it sleeps whenever nothing is moving, so a
 * long list of resting bots costs next to nothing.
 */
import { eyes, outline, type Face, type MascotShape } from './shapes';

export interface Puppet {
  svg: SVGSVGElement;
  body: SVGGElement;
  shape: SVGPathElement;
  eyes: SVGPathElement[];
  /** Read every frame, so a new mood or shape needs no restart. */
  now: () => { shape: MascotShape; face: Face; size: number; eyeOffset?: { x: number; y: number }; billow: boolean };
}

interface Live extends Puppet {
  t: number;
  look: [number, number];
  aim: [number, number];
  nextLook: number;
  nextBlink: number;
  blink: number;
  poke: number;
  seen: boolean;
  face: Face;
  /** Seconds it can still be left alone, and the time since it was last drawn. */
  rest: number;
  gap: number;
  /** Where it is on screen, looked up a few times a second at most. */
  box: DOMRect | null;
  boxAt: number;
  drawn: Map<Element, Record<string, string>>;
}

const BLINK = 0.17;
/** Slow movement (edges billowing at rest) looks the same at 30 frames a second and costs half. */
const SLOW_FRAME = 1 / 31;
const all = new Map<SVGSVGElement, Live>();
const pointer = { x: -1e4, y: -1e4, at: -1e9 };
let frame = 0;
let timer = 0;
let last = 0;
let watcher: IntersectionObserver | null = null;

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const asleep = () => document.hidden || document.documentElement.classList.contains('nimbus-window-hidden');

function wake(): void {
  if (frame || !all.size || asleep()) return;
  window.clearTimeout(timer);
  timer = 0;
  frame = requestAnimationFrame(tick);
}

function tick(at: number): void {
  frame = 0;
  // Time asleep counts for when to look or blink next, never as one big jump
  const dt = last ? Math.min((at - last) / 1000, 10) : 0.016;
  last = at;
  if (asleep()) return;
  let rest = Infinity;
  const pointed = performance.now() - pointer.at < 2500;
  for (const p of all.values()) {
    if (!p.seen) continue;
    p.gap += dt;
    p.rest -= dt;
    // One blinking mascot never makes the others redraw
    if (p.rest <= 0.004 || pointed) {
      const since = p.gap;
      p.gap = 0;
      p.rest = step(p, since);
    }
    rest = Math.min(rest, p.rest);
  }
  if (rest <= 0.03) frame = requestAnimationFrame(tick);
  else if (rest < Infinity) timer = window.setTimeout(() => { timer = 0; wake(); }, rest * 1000);
}

/** Touches the drawing only when something really changed. */
function set(p: Live, el: Element | undefined, name: string, value: string): void {
  if (!el) return;
  let had = p.drawn.get(el);
  if (!had) p.drawn.set(el, (had = {}));
  if (had[name] === value) return;
  had[name] = value;
  el.setAttribute(name, value);
}

/** Draws one mascot; returns how many seconds it can be left alone. */
function step(p: Live, dt: number): number {
  const { shape, face, size, eyeOffset, billow } = p.now();
  const R = Math.random;
  if (face !== p.face) { p.face = face; p.nextLook = 0; }
  const move = Math.min(dt, 0.05);
  p.t += move;

  let target: [number, number] | null = eyeOffset ? [eyeOffset.x * 3.2, eyeOffset.y * 3] : null;
  if (!target && face !== 'resting' && performance.now() - pointer.at < 2500) {
    if (!p.box || performance.now() - p.boxAt > 250) { p.box = p.svg.getBoundingClientRect(); p.boxAt = performance.now(); }
    const r = p.box;
    const dx = pointer.x - r.left - r.width / 2;
    const dy = pointer.y - r.top - r.height / 2;
    const far = Math.hypot(dx, dy);
    if (far < 360) {
      const f = Math.min(1, far / 90) / Math.max(far, 1);
      target = [dx * f * 9, dy * f * 7];
    }
  }
  if (!target) {
    p.nextLook -= dt;
    if (p.nextLook <= 0) {
      if (face === 'thinking') { p.aim = [(R() < 0.5 ? -1 : 1) * (4 + R() * 4), -8]; p.nextLook = 0.9 + R() * 1.3; }
      else if (face === 'working' || face === 'searching') { p.aim = [p.aim[0] > 0 ? -7 : 7, 4]; p.nextLook = 0.42 + R() * 0.2; }
      else if (face === 'resting') { p.aim = [0, 0]; p.nextLook = 30; }
      else if (face === 'waiting' || face === 'listening') { p.aim = [0, -1]; p.nextLook = 1.5; }
      else { p.aim = R() < 0.4 ? [0, 0] : [(R() - 0.5) * 17, (R() - 0.5) * 11]; p.nextLook = 0.8 + R() * 2.8; }
    }
    target = p.aim;
  }
  const k = 1 - Math.exp(-move * 15);
  p.look = [p.look[0] + (target[0] - p.look[0]) * k, p.look[1] + (target[1] - p.look[1]) * k];
  const settled = Math.abs(target[0] - p.look[0]) + Math.abs(target[1] - p.look[1]) < 0.06;

  p.nextBlink -= face === 'resting' ? 0 : dt;
  if (p.nextBlink <= 0) { p.blink = BLINK; p.nextBlink = R() < 0.18 ? 0.24 : 2.2 + R() * 4; }
  else p.blink = Math.max(0, p.blink - move);
  const lid = p.blink ? Math.abs((p.blink / BLINK) * 2 - 1) : 1;
  p.poke = Math.max(0, p.poke - move * 1.4);

  const busy = face === 'working' || face === 'speaking' || face === 'happy';
  const speed = face === 'working' ? 2.6 : 1;
  if (billow) set(p, p.shape, 'd', outline(shape, p.t * speed, face === 'working' ? 1.9 : 1.15, size < 60 ? 48 : 72));
  const wobble = Math.sin(p.poke * 17) * p.poke * 0.13;
  const breath = billow ? Math.sin(p.t * 1.5 * speed) * 0.012 : 0;
  const bob = face === 'working' ? Math.sin(p.t * 7) * 1.5 : face === 'speaking' ? Math.sin(p.t * 9) : face === 'happy' ? -Math.abs(Math.sin(p.t * 4)) * 4 : 0;
  const tilt = face === 'waiting' ? Math.sin(p.t * 2.2) * 5 : p.look[0] * 0.35;
  set(p, p.body, 'transform', `translate(60 ${(100 + bob).toFixed(2)}) rotate(${tilt.toFixed(2)}) scale(${(1 + wobble - breath).toFixed(4)} ${(1 - wobble + breath).toFixed(4)}) translate(-60 -100)`);
  eyes(shape, p.poke > 0.25 ? 'happy' : face, p.look, lid, size < 26).forEach((e, i) => {
    set(p, p.eyes[i], 'd', e.d);
    set(p, p.eyes[i], 'stroke-width', e.width);
  });

  if (busy || face === 'waiting' || !settled || p.blink || p.poke) return 0;
  if (billow) return SLOW_FRAME;
  return Math.min(p.nextLook, p.nextBlink);
}

function listen(): void {
  if (watcher) return;
  watcher = new IntersectionObserver((entries) => {
    for (const e of entries) { const p = all.get(e.target as SVGSVGElement); if (p) { p.seen = e.isIntersecting; p.rest = 0; p.box = null; } }
    wake();
  });
  window.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.at = performance.now();
    wake();
  }, { passive: true });
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
}

/** Brings one drawn mascot to life; returns how to stop. Does nothing when the person asked for less motion. */
export function animate(puppet: Puppet): () => void {
  if (typeof IntersectionObserver === 'undefined' || calm()) return () => {};
  listen();
  const live: Live = {
    ...puppet, t: Math.random() * 50, look: [0, 0], aim: [0, 0], nextLook: Math.random() * 2,
    nextBlink: 1 + Math.random() * 4, blink: 0, poke: 0, seen: false, face: puppet.now().face,
    rest: 0, gap: 0, box: null, boxAt: 0, drawn: new Map(),
  };
  all.set(puppet.svg, live);
  watcher!.observe(puppet.svg);
  return () => {
    watcher?.unobserve(puppet.svg);
    all.delete(puppet.svg);
  };
}

/** A new mood, a hover: look at it on the next frame instead of when the loop next wakes. */
export function nudge(svg: SVGSVGElement | null, what?: 'poke' | 'blink'): void {
  const p = svg && all.get(svg);
  if (!p) return;
  p.rest = 0;
  if (what === 'poke') p.poke = 1;
  if (what === 'blink') p.blink = BLINK;
  wake();
}
