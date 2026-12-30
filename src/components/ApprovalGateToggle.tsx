import React, { useEffect, useState } from 'react';
import type { ApprovalGateStatus } from '../types';
import { Switch } from './settings/ui';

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
    <div className="space-y-3 px-1">
      <div className="flex items-center justify-between gap-3 leading-snug">
        <span>
          <span className="block text-[13px] font-medium text-fg">Ask before sending, sharing or publishing</span>
          <span className="block mt-0.5 text-[12px] text-fg-muted">
            Invites, file sharing, publishing, git push and deleting a lot at once wait for your OK.
          </span>
          {!status.installed && <span className="block text-[12px] font-medium text-warning-text">Off: the bot can do these on its own.</span>}
          {status.error && <span className="block text-[12px] text-danger-text">{status.error}</span>}
        </span>
        <Switch
          label="Ask before sending, sharing or publishing"
          disabled={busy}
          checked={status.installed}
          onChange={async (on) => {
            setBusy(true);
            try {
              setStatus(await window.nimbus!.setApprovalGate(on));
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>

      {/* One-click Developer / Git full access toggle */}
      <div className="flex items-center justify-between gap-3 border-t border-hairline pt-3">
        <span className="text-[13px] font-medium text-fg">Push code to GitHub without asking</span>
        <Switch label="Push code to GitHub without asking" disabled={busy} checked={gitPushAllowed} onChange={() => void toggleGitPushAccess()} />
      </div>
      {allowed.length > 0 && (
        <div className="text-[12px] text-fg-muted">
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
