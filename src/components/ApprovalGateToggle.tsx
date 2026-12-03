import React, { useEffect, useState } from 'react';
import type { ApprovalGateStatus } from '../types';

/**
 * Turns the approval gate on or off. On = Nimbus's hook is added to Antigravity's hooks.json, so the
 * bot's own conversations pause before sending, sharing, publishing or bulk-deleting.
 */
export function ApprovalGateToggle() {
  const [status, setStatus] = useState<ApprovalGateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [showRules, setShowRules] = useState(false);

  useEffect(() => {
    window.nimbus?.getApprovalGate().then(setStatus).catch(() => setStatus(null));
  }, []);

  if (!status) return null;
  const userAllow = status.rules?.allow || [];
  const allowed = status.rules?.effectiveAllow || userAllow;

  return (
    <div className="space-y-1.5 rounded-2xl border border-hairline bg-surface p-3.5">
      <label className="flex items-start gap-2 text-[11px] leading-snug text-fg-muted">
        <input
          type="checkbox"
          disabled={busy}
          checked={status.installed}
          onChange={async (e) => {
            setBusy(true);
            try {
              setStatus(await window.nimbus!.setApprovalGate(e.target.checked));
            } finally {
              setBusy(false);
            }
          }}
          className="mt-0.5 cursor-pointer accent-[#3186ff]"
        />
        <span>
          <span className="font-semibold">Ask before sending, sharing or publishing</span>
          <span className="block text-[10.5px] text-fg-muted">
            Applies your device permissions to every tool the bot uses in Antigravity, and holds calendar invites, Drive sharing, git push, publishing and bulk deletes for your OK. Only the bot's conversations; your own Antigravity work is unaffected.
          </span>
          {!status.installed && <span className="block text-[10.5px] font-medium text-warning-text">Off: the bot can do these on its own.</span>}
          {status.error && <span className="block text-[10.5px] text-danger-text">{status.error}</span>}
        </span>
      </label>
      {allowed.length > 0 && (
        <div className="pl-5 text-[10.5px] text-fg-muted">
          <button type="button" onClick={() => setShowRules(!showRules)} className="underline">
            {allowed.length} always-allowed {allowed.length === 1 ? 'action' : 'actions'}
          </button>
          {showRules && (
            <ul className="mt-1 space-y-0.5">
              {allowed.map((p) => (
                <li key={p} className="flex items-center justify-between gap-2 font-mono">
                  <span className="truncate">{p}</span>
                  <button
                    type="button"
                    className="shrink-0 font-sans text-danger-text"
                    onClick={async () => {
                      // Your own "always allow" is removed; a built-in one is switched back to "ask"
                      await window.nimbus?.setApprovalRules(
                        userAllow.includes(p)
                          ? { allow: userAllow.filter((x) => x !== p) }
                          : { ask: [...(status.rules?.ask || []), p] }
                      );
                      setStatus(await window.nimbus!.getApprovalGate());
                    }}
                  >
                    Ask again
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
