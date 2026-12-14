import { useState } from 'react';
import { Clock } from 'lucide-react';
import { SchedulePicker } from './SchedulePicker';
import { OfferButton, OfferCard, offerLink } from './OfferCard';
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
    <OfferCard
      label="Suggested routine"
      tile={<Clock className="h-4 w-4 stroke-[1.75]" />}
      title={`Make ${name} a routine?`}
      line="It has worked more than once. Pick when it runs."
      action={
        editing ? (
          <OfferButton busy={busy} disabled={!schedule} onClick={() => { if (schedule) void decide({ threadId, messageId, action: 'add', schedule }); }}>
            Save draft
          </OfferButton>
        ) : (
          <OfferButton disabled={busy} onClick={() => setEditing(true)}>Set up</OfferButton>
        )
      }
    >
      {editing && <SchedulePicker allowReminders={false} onChange={setSchedule} />}
      <div className="flex gap-4 pl-[50px]">
        <button type="button" disabled={busy} onClick={() => void decide({ threadId, messageId, action: 'dismiss' })} className={offerLink}>
          Not now
        </button>
      </div>
      {error && <p role="alert" className="pl-[50px] text-[12.5px] text-danger-text">{error}</p>}
    </OfferCard>
  );
}

