import React, { useEffect, useState } from 'react';
import { DetailRow } from './settings/ui';
import type { WorkspaceReport, WorkspaceService } from '../types';

const BUTTON = 'rounded-full border border-hairline bg-surface px-3 py-1.5 text-[12px] font-medium text-fg transition hover:bg-hover disabled:opacity-40 cursor-pointer';

const STATE: Record<WorkspaceService['state'], { dot: string; text: string }> = {
  ready: { dot: 'bg-success', text: 'Ready' },
  'signed-out': { dot: 'bg-warning', text: 'Not signed in' },
  'not-allowed': { dot: 'bg-warning', text: 'Not for this bot' },
  'missing-commands': { dot: 'bg-warning', text: 'Needs an update' },
  'not-installed': { dot: 'bg-fg-faint', text: 'Not installed' },
  error: { dot: 'bg-danger', text: 'Could not check' },
};

/** Gmail, Calendar, Drive, Docs and Sheets: through Google accounts in Nimbus, or Antigravity's own sign-in. */
export function WorkspaceCard({ projectId }: { projectId?: string }) {
  const [report, setReport] = useState<WorkspaceReport | null>(null);
  const [busy, setBusy] = useState<'local' | 'antigravity' | null>(null);
  const [error, setError] = useState('');

  const check = async (throughAntigravity: boolean) => {
    setBusy(throughAntigravity ? 'antigravity' : 'local');
    setError('');
    try {
      setReport(await window.nimbus!.checkWorkspace({ throughAntigravity, projectId }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // Again for each bot: which accounts a bot may use is chosen per bot
  useEffect(() => {
    if (window.nimbus?.checkWorkspace) void check(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (!window.nimbus?.checkWorkspace) return null; // older main process
  const [open, setOpen] = useState(false);
  const ready = report?.services.filter((s) => s.state === 'ready').length ?? 0;
  const waiting = report ? report.services.length - ready : 0;
  const signedOut = report?.services.some((s) => s.state === 'signed-out');

  return (
    <DetailRow
      label="Google Workspace"
      status={error ? 'Could not check' : !report ? 'Checking…' : !waiting ? 'Ready' : ready ? `${ready} of ${report.services.length} ready` : 'Not set up'}
      statusTone={error ? 'danger' : 'muted'}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      {report && (
        <ul className="space-y-2.5">
          {report.services.map((s) => (
            <li key={s.id} className="text-[12.5px] text-fg">
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATE[s.state].dot}`} aria-hidden />
                <span className="shrink-0 font-medium">{s.label}</span>
                <span className="min-w-0 truncate text-fg-faint" title={s.accounts?.join(', ')}>
                  {STATE[s.state].text}
                  {s.signedInVia === 'nimbus' && s.accounts?.length
                    ? ` · ${s.accounts[0]}${s.accounts.length > 1 ? ` +${s.accounts.length - 1}` : ''}`
                    : ''}
                  {s.signedInVia === 'antigravity' ? ' · in Antigravity' : ''}
                </span>
              </div>
              {s.next && <div className="pl-3.5 text-[12px] leading-snug text-fg-muted">{s.next}</div>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => check(false)}>
          {busy === 'local' ? 'Checking…' : 'Check again'}
        </button>
        {signedOut && projectId && (
          <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => check(true)} title="Runs one short fast-model turn in Antigravity (uses a few plan tokens)">
            {busy === 'antigravity' ? 'Asking Antigravity…' : 'Check through Antigravity'}
          </button>
        )}
      </div>
      <div className="text-[12px] text-fg-faint" aria-live="polite">
        {error ? <span className="text-danger-text">{error}</span> : report?.via === 'antigravity' ? `Checked in Antigravity (${report.tokens.toLocaleString()} plan tokens).` : 'Free check on this computer.'}
      </div>
    </DetailRow>
  );
}
