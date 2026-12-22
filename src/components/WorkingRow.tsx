import { useEffect, useRef, useState } from 'react';
import type { MascotState } from '../types';
import { usePresence } from '../lib/motion';
import { MOTION } from '../lib/motionTokens';
import type { MascotLook } from '../mascot/looks';
import { WorkBuddy } from './WorkBuddy';
import type { WorkScene } from '../../shared/work-scene.ts';

/** What a bot is doing now. A new step rolls up from below while the old one leaves. */
export function LiveLine({ text }: { text: string }) {
  const seen = useRef({ text, before: '' });
  if (seen.current.text !== text) seen.current = { text, before: seen.current.text };
  const { before } = seen.current;
  return (
    <span className="relative block min-w-0">
      {before && <span key={`was-${before}`} aria-hidden className="nimbus-status-leave absolute left-0 top-0 whitespace-nowrap">{before}</span>}
      <span key={text} className="nimbus-status-swap block">
        <span className="nimbus-status-shimmer">{text}</span>
      </span>
    </span>
  );
}

/** How long the bot has been at it, once that is long enough to wonder: "45s", "2m 05s". */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.floor((now - since) / 1000);
  if (s < 15) return null;
  return (
    <span data-elapsed aria-hidden className="nimbus-line-in shrink-0 text-[12.5px] tabular-nums text-fg-faint">
      {s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`}
    </span>
  );
}

interface Props {
  show: boolean;
  text: string;
  mood: MascotState['mood'];
  /** What the mascot acts out (shared/work-scene.ts). */
  scene: WorkScene;
  look?: MascotLook;
  accent?: string;
  seed: string;
  /** When this run started. */
  since?: number;
}

/** The bot at work under the last message: it hops in, and hops out again when the reply is ready. */
export function WorkingRow({ show, text, mood, scene, look, accent, seed, since }: Props) {
  const { mounted, closing } = usePresence(show, MOTION.leave);
  const last = useRef({ text, mood, scene });
  if (show) last.current = { text, mood, scene };
  if (!mounted) return null;
  // On its way out it takes no room, so the chat settles at once. Same elements either way: a new tree
  // would start the mascot's scene again just as it leaves.
  return (
    <div className={closing ? 'pointer-events-none relative h-0' : undefined}>
    <div className={closing ? 'absolute left-0 top-2 w-max max-w-[80vw]' : undefined}>
    <div data-working={closing ? undefined : ''} className="flex items-center gap-3 text-[14px] text-fg-muted" aria-hidden={closing || undefined}>
      <span className={closing ? 'nimbus-mascot-out' : 'nimbus-mascot-in'}>
        <WorkBuddy scene={last.current.scene} mood={last.current.mood} look={look} accent={accent} seed={seed} />
      </span>
      <span className={closing ? 'nimbus-status-leave' : 'nimbus-line-in'}>
        <LiveLine text={last.current.text} />
      </span>
      {!closing && since ? <Elapsed key={since} since={since} /> : null}
    </div>
    </div>
    </div>
  );
}
