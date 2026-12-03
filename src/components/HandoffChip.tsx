import React from 'react';
import { ArrowUpRight, ArrowDownLeft, CornerDownLeft, Clock, AlertTriangle, Ban } from 'lucide-react';
import type { HandoffEvent, HandoffNote } from '../types';

// First-pass UI for Phase 4 hand-offs (TK to restyle).
const LOOK: Record<HandoffEvent, { icon: typeof ArrowUpRight; label: (n: HandoffNote) => string; cls: string }> = {
  sent: { icon: ArrowUpRight, label: (n) => `Handed to ${n.to}`, cls: 'bg-accent-tint text-accent-text' },
  received: { icon: ArrowDownLeft, label: (n) => `From ${n.from}`, cls: 'bg-accent-tint text-accent-text' },
  reply: { icon: CornerDownLeft, label: (n) => `Reply from ${n.to}`, cls: 'bg-success-tint text-success-text' },
  waiting: { icon: Clock, label: (n) => `${n.to} is waiting`, cls: 'bg-warning-tint text-warning-text' },
  failed: { icon: AlertTriangle, label: (n) => `${n.to} couldn't finish`, cls: 'bg-danger-tint text-danger-text' },
  refused: { icon: Ban, label: (n) => `Not handed to ${n.to}`, cls: 'bg-subtle text-fg-muted' },
};

/** A pill on a message that is part of a handoff; it opens the thread on the other side. */
export function HandoffChip({ note }: { note: HandoffNote }) {
  const look = LOOK[note.event];
  if (!look) return null;
  const Icon = look.icon;
  const label = look.label(note);
  const content = (
    <>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </>
  );
  const cls = `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${look.cls}`;
  if (!note.otherThreadId) return <span className={cls}>{content}</span>;
  return (
    <button
      type="button"
      onClick={() => window.nimbus?.setActive(undefined, note.otherThreadId!)}
      className={`${cls} cursor-pointer transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
      title="Open the other thread"
      aria-label={`${label}: open the other thread`}
    >
      {content}
    </button>
  );
}
