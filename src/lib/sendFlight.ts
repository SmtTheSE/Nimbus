/**
 * Sending a message: the words lift out of the text box and land in the chat as a bubble, with a small bounce.
 *
 * A copy of the bubble flies on top of the window while the real one waits, unseen, in its place. The copy
 * follows the real bubble every frame, so it lands right even when the chat scrolls on the way, or when the
 * bubble is swapped for its saved copy half way through.
 */
import { prefersReducedMotion } from './motion';
import { SPRINGS, springAt } from './spring';

const FLIGHT_MS = 620;
/** The bounce never reaches the message above, however far the bubble came. */
const BOUNCE_PX = 9;
/** How far the bouncy spring passes its target, as a share of the way. */
const OVERSHOOT = 0.068;
/** How long sent words wait for their bubble (a message to a working bot shows once it is saved). */
const CLAIM_MS = 2500;

interface Flight {
  text: string;
  from: { left: number; bottom: number };
  at: number;
  ghost: HTMLElement | null;
  bubble: HTMLElement | null;
  hidden: Set<HTMLElement>;
  frame: number;
}

let flight: Flight | null = null;

function end(f: Flight): void {
  cancelAnimationFrame(f.frame);
  f.ghost?.remove();
  for (const el of f.hidden) el.style.removeProperty('visibility');
  if (flight === f) flight = null;
}

/** Call as a message is sent, while the text box still holds the words. */
export function launchMessage(text: string, source: HTMLElement | null | undefined): void {
  if (flight) end(flight);
  if (!text || !source || document.hidden || prefersReducedMotion()) return;
  const box = source.getBoundingClientRect();
  if (!box.width) return;
  flight = { text, from: { left: box.left, bottom: box.bottom }, at: performance.now(), ghost: null, bubble: null, hidden: new Set(), frame: 0 };
}

/** True while these words are on their way, so their bubble needs no entrance of its own. */
export function isFlying(content: string): boolean {
  if (!flight) return false;
  if (!flight.ghost && performance.now() - flight.at > CLAIM_MS) {
    end(flight);
    return false;
  }
  return content.trim().endsWith(flight.text);
}

/** Call before paint when a bubble with these words appears: the flight lands on the newest one. */
export function landMessage(bubble: HTMLElement | null, content: string): void {
  if (!bubble || !flight || flight.bubble === bubble || !isFlying(content)) return;
  const f = flight;
  f.bubble = bubble;
  f.hidden.add(bubble);
  bubble.style.visibility = 'hidden';
  if (f.ghost) return;

  const first = bubble.getBoundingClientRect();
  const ghost = bubble.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.classList.add('nimbus-flying');
  // It flies outside the chat, so it takes the chat's colours with it
  const { backgroundColor, color } = getComputedStyle(bubble);
  Object.assign(ghost.style, { visibility: 'visible', width: `${first.width}px`, backgroundColor, color });
  document.body.appendChild(ghost);
  f.ghost = ghost;

  // The words start exactly where they were typed
  const pad = parseFloat(getComputedStyle(ghost).paddingLeft) || 0;
  const start = { left: f.from.left - pad, top: f.from.bottom - first.height };
  let place = first;
  let started = 0;
  const draw = (now: number) => {
    if (bubble.ownerDocument.hidden) { end(f); return; }
    started ||= now;
    const t = (now - started) / FLIGHT_MS;
    if (f.bubble?.isConnected) place = f.bubble.getBoundingClientRect();
    else if (t > 0.25) { end(f); return; } // the chat was closed
    if (t >= 1) { end(f); return; }
    // Sideways is quick and calm, upwards bounces, and the bubble stretches a little with its speed
    const x = 1 - springAt(Math.min(1, t * 1.25), 0.95);
    const rise = start.top - place.top;
    let y = 1 - springAt(t, SPRINGS.bouncy);
    if (y < 0) y *= Math.min(1, BOUNCE_PX / (OVERSHOOT * Math.max(Math.abs(rise), 1)));
    const speed = springAt(t + 0.02, SPRINGS.bouncy) - springAt(t - 0.02, SPRINGS.bouncy);
    const stretch = Math.max(-0.05, Math.min(0.07, speed * 0.3)) * Math.min(1, 60 / place.height);
    ghost.style.transform = `translate3d(${place.left + (start.left - place.left) * x}px, ${place.top + rise * y}px, 0) scale(${1 - stretch * 0.5}, ${1 + stretch})`;
    if (now) f.frame = requestAnimationFrame(draw);
  };
  draw(0);
  f.frame = requestAnimationFrame(draw);
}
