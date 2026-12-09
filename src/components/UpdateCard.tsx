import React, { useEffect, useState } from 'react';
import type { UpdateStatus } from '../types';

// First-pass UI for Phase 5 (updates). TK to restyle.

const CARD = 'rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5';
const TITLE = 'text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint';
const BUTTON = 'rounded-full border border-hairline bg-raised px-3 py-1 text-[11px] font-medium text-fg transition hover:bg-hover disabled:opacity-40 cursor-pointer';
const PRIMARY = 'rounded-full bg-accent px-3 py-1 text-[11px] font-medium text-on-accent transition hover:opacity-90 disabled:opacity-40 cursor-pointer';

/** Is there a newer Nimbus on GitHub Releases, and a one-click verified download. */
export function UpdateCard() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState<'check' | 'install' | null>(null);
  const [note, setNote] = useState('');

  const check = async () => {
    setBusy('check');
    setNote('');
    try {
      setStatus(await window.nimbus!.checkForUpdate());
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => {
    if (window.nimbus?.checkForUpdate) void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!window.nimbus?.checkForUpdate) return null; // older main process

  const install = async () => {
    setBusy('install');
    setNote('');
    try {
      const done = await window.nimbus!.installUpdate();
      if (!done.relaunching) setNote(`Version ${done.version} was downloaded, checked against its published checksum and opened. Close Nimbus when the installer asks.`);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={CARD}>
      <div className={TITLE}>Updates</div>
      <div className="text-xs text-fg" aria-live="polite">
        {!status && 'Checking…'}
        {status?.state === 'current' && `Nimbus ${status.version} is the latest.`}
        {status?.state === 'available' && `Nimbus ${status.latest} is available (you have ${status.version}).`}
        {status?.state === 'downloading' && `Getting Nimbus ${status.latest} ready…`}
        {status?.state === 'ready' && `Nimbus ${status.latest} is downloaded and checked. Relaunch to update.${status.asksAgain ? ' macOS will ask again for Accessibility and Screen Recording, because this version is signed differently.' : ''}`}
        {status?.state === 'error' && <span className="text-danger-text">Could not check: {status.error}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {status?.state === 'ready' && (
          <button
            type="button"
            className={PRIMARY}
            disabled={busy !== null}
            onClick={async () => {
              setBusy('install');
              const res = await window.nimbus!.restartToUpdate?.().catch((err: Error) => ({ ok: false as const, error: err.message }));
              if (res && !res.ok) setNote(res.error);
              setBusy(null);
            }}
          >
            {busy === 'install' ? 'Relaunching…' : 'Relaunch to update'}
          </button>
        )}
        {status?.state === 'available' && status.file && (
          <button type="button" className={PRIMARY} disabled={busy !== null} onClick={install}>
            {busy === 'install' ? 'Updating…' : 'Update and relaunch'}
          </button>
        )}
        {status?.state === 'available' && !status.file && (
          <a className={BUTTON} href={status.page} target="_blank" rel="noreferrer">
            Open the release page
          </a>
        )}
        <button type="button" className={BUTTON} disabled={busy !== null} onClick={check}>
          {busy === 'check' ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {note && <div className="text-[10.5px] leading-snug text-fg-muted">{note}</div>}
    </div>
  );
}
