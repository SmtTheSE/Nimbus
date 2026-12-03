import React, { useEffect, useState } from 'react';
import type { BackgroundRunnerStatus } from '../types';

/** Opt-in: keep routines and background results going while the Nimbus app is closed (macOS login agent). */
export function BackgroundRunnerToggle() {
  const [status, setStatus] = useState<BackgroundRunnerStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.nimbus?.getBackgroundRunner().then(setStatus).catch(() => setStatus(null));
  }, []);

  if (!status?.supported) return null;
  return (
    <label className="flex items-start gap-2 text-[11px] leading-snug text-fg-muted">
      <input
        type="checkbox"
        disabled={busy}
        checked={status.installed}
        onChange={async (e) => {
          setBusy(true);
          try {
            setStatus(await window.nimbus!.setBackgroundRunner(e.target.checked));
          } finally {
            setBusy(false);
          }
        }}
        className="mt-0.5 cursor-pointer accent-[#3186ff]"
      />
      <span>
        Keep working when Nimbus is closed
        <span className="block text-[10.5px] text-fg-faint">Runs routines and delivers results in the background; checks every 5 minutes.</span>
        {status.detail && <span className="block text-[10.5px] text-danger-text">{status.detail}</span>}
      </span>
    </label>
  );
}
