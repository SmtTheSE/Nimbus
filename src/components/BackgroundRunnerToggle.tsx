import React, { useEffect, useState } from 'react';
import type { BackgroundRunnerStatus } from '../types';
import { Switch } from './settings/ui';

/** Opt-in: keep routines and background results going while the Nimbus app is closed (macOS login agent). */
export function BackgroundRunnerToggle() {
  const [status, setStatus] = useState<BackgroundRunnerStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.nimbus?.getBackgroundRunner().then(setStatus).catch(() => setStatus(null));
  }, []);

  if (!status?.supported) return null;
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <div className="min-w-0 leading-snug">
        <div className="text-[13px] font-medium text-fg">Keep working when Nimbus is closed</div>
        <p className="mt-0.5 text-[12px] text-fg-muted">Routines still run on time.</p>
        {status.detail && <p className="mt-0.5 text-[12px] text-danger-text">{status.detail}</p>}
      </div>
      <Switch
        label="Keep working when Nimbus is closed"
        disabled={busy}
        checked={status.installed}
        onChange={async (on) => {
          setBusy(true);
          try {
            setStatus(await window.nimbus!.setBackgroundRunner(on));
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
