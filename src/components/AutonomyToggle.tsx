import { useEffect, useState } from 'react';
import type { AutonomousState } from '../types';

/**
 * The one switch for "does the bot stop and ask". Off by default: the bot does the work and the user
 * steers by replying. Turning it on brings back the cards the rules below call for.
 */
export function AutonomyToggle() {
  const [state, setState] = useState<AutonomousState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    window.nimbus?.getAutonomous().then(setState).catch(() => setState(null));
  }, []);

  if (!state || !window.nimbus?.setAutonomous) return null;
  const guarded = !state.enabled;

  const setGuarded = async (on: boolean) => {
    setBusy(true);
    setError('');
    try {
      setState(await window.nimbus!.setAutonomous(!on, { keepRunning: true }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5 rounded-2xl border border-hairline bg-surface p-3.5">
      <label className="flex items-start gap-2.5 text-[11px] leading-snug text-fg-muted">
        <input
          type="checkbox"
          disabled={busy}
          checked={guarded}
          onChange={(e) => void setGuarded(e.target.checked)}
          className="mt-0.5 cursor-pointer accent-accent"
        />
        <span>
          <span className="block text-xs font-semibold text-fg">Ask before acting</span>
          {guarded
            ? 'On. The bot stops for your OK wherever the settings below say Ask, and before code Nimbus cannot read ahead of time.'
            : 'Off. The bot does the work without stopping to ask; reply in the chat any time to steer or stop it. Passwords, keys and Nimbus’s own settings stay locked, and every action is logged below.'}
        </span>
      </label>
      {error && <p className="text-[10.5px] text-danger-text">{error}</p>}
    </div>
  );
}
