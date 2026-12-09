import { useState } from 'react';
import { Clock } from 'lucide-react';
import { SchedulePicker } from './SchedulePicker';
import type { Schedule } from '../../shared/schedule.ts';
import type { RoutineSuggestion, RoutineSuggestionDecision } from '../../shared/routine-suggestion.ts';

interface Props {
  suggestion: RoutineSuggestion;
  threadId: string;
  messageId: string;
  onAdded: () => void;
}

export function RoutineSuggestionCard({ suggestion, threadId, messageId, onAdded }: Props) {
  const [editing, setEditing] = useState(false);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = suggestion.skillName.replace(/^nimbus-/, '').replace(/-/g, ' ');

  if (suggestion.status === 'stale') {
    return <p role="status" className="mt-2 text-xs text-fg-muted">This skill changed. A new routine suggestion can follow after successful runs of the updated skill.</p>;
  }
  if (suggestion.status !== 'offered') return null;

  const decide = async (decision: RoutineSuggestionDecision) => {
    if (busy || !window.nimbus) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.nimbus.decideRoutineSuggestion(decision);
      if (decision.action === 'add' && result.status === 'added') onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your decision. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Suggested routine" className="animate-nimbus-msg-in mt-3 max-w-md space-y-2.5 rounded-2xl border border-hairline bg-surface p-3">
      <div className="flex items-center gap-2 text-sm font-medium text-fg">
        <Clock className="h-4 w-4 shrink-0 text-accent-text" aria-hidden />
        <span>Make {name} a routine?</span>
      </div>
      <p className="text-xs leading-relaxed text-fg-muted">This skill has worked more than once. Choose when it should run, then test the draft before turning it on.</p>
      {editing && <SchedulePicker allowReminders={false} onChange={setSchedule} />}
      <div className="flex flex-wrap gap-2">
        {editing ? (
          <button type="button" disabled={busy || !schedule} className={primary}
            onClick={() => { if (schedule) void decide({ threadId, messageId, action: 'add', schedule }); }}>
            {busy ? 'Saving…' : 'Save draft'}
          </button>
        ) : (
          <button type="button" disabled={busy} className={primary} onClick={() => setEditing(true)}>Set up routine</button>
        )}
        <button type="button" disabled={busy} onClick={() => void decide({ threadId, messageId, action: 'dismiss' })}
          className="rounded-full border border-hairline px-3 py-1.5 text-xs text-fg-muted hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40">
          Dismiss
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
    </section>
  );
}

const primary = 'rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40';
