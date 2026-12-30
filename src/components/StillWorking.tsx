import { useEffect, useState } from 'react';
import type { ChecklistItem } from '../types';
import { sinceWords } from '../../shared/since-words.ts';

/** Under the message of a long job that goes on in the background: what it is on now and for how long. */
export function StillWorking({ now, since, checklist = [] }: { now?: string; since: string; checklist?: readonly ChecklistItem[] }) {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 20_000);
    return () => clearInterval(id);
  }, []);
  const parts = checklist.filter((i) => i.status !== 'cancelled');
  const done = parts.filter((i) => i.status === 'completed').length;
  const facts = [parts.length > 1 ? `${done} of ${parts.length}` : '', sinceWords(clock - Date.parse(since))].filter(Boolean).join(' · ');
  return (
    <div role="status" className="nimbus-enter-rise mt-2.5 flex max-w-[560px] items-center gap-2.5 px-1 text-[13.5px] text-fg-muted">
      <span aria-hidden className="flex shrink-0 items-center gap-1">
        {[0, 160, 320].map((d) => <span key={d} className="h-1.5 w-1.5 rounded-full bg-fg-faint animate-nimbus-dot" style={{ animationDelay: `${d}ms` }} />)}
      </span>
      <span key={now} className="nimbus-enter-rise min-w-0 truncate">{now || 'Still working'}</span>
      <span className="shrink-0 tabular-nums text-fg-faint">{facts}</span>
    </div>
  );
}
