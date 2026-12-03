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
  const DEV_GIT_RULES = ['command(git push)', 'command(gh pr create)', 'command(gh issue create)'] as const;
  const gitPushAllowed = DEV_GIT_RULES.every((r) => userAllow.includes(r));

  const toggleGitPushAccess = async () => {
    setBusy(true);
    try {
      const nextAllow = gitPushAllowed
        ? userAllow.filter((r) => !(DEV_GIT_RULES as readonly string[]).includes(r))
        : [...new Set([...userAllow, ...DEV_GIT_RULES])];
      await window.nimbus?.setApprovalRules({ allow: nextAllow });
      setStatus(await window.nimbus!.getApprovalGate());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-2xl border border-hairline bg-surface p-3.5">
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
          className="mt-0.5 cursor-pointer accent-accent"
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

      {/* One-click Developer / Git full access toggle */}
      <div className="flex items-center justify-between gap-2 pl-5 pt-1 border-t border-hairline">
        <span className="text-[10.5px] text-fg-muted">
          Always allow <code className="font-mono text-fg">git push</code> &amp; GitHub CLI without prompting
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={toggleGitPushAccess}
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition cursor-pointer ${
            gitPushAllowed
              ? 'bg-accent text-on-accent'
              : 'border border-hairline bg-raised text-fg hover:bg-hover'
          }`}
        >
          {gitPushAllowed ? 'Allowed ✓' : 'Allow git push'}
        </button>
      </div>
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
