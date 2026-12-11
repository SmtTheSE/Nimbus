import React, { useEffect, useState } from 'react';
import type { ApprovalGateStatus, AutonomousState, Project, SafetyMode } from '../../types';
import { PermissionsPanel } from '../PermissionsPanel';
import { StandingPermissions } from './StandingPermissions';
import { ChoiceRow, DetailRow, PaneHeader, SettingRow, Switch, groupClass } from './ui';

const GIT_RULES = ['command(git push)', 'command(gh pr create)', 'command(gh issue create)'];

/**
 * Settings > Permissions: one question first ("when should bots ask you?"), then the finer choices.
 * "Don't ask" is Autonomous mode; the other two leave it off and set how careful the app tools are.
 */
export function PermissionsPane({ projects, safetyMode, onSafetyModeChange }: { projects: Project[]; safetyMode: SafetyMode; onSafetyModeChange: (mode: SafetyMode) => Promise<void> }) {
  const [auto, setAuto] = useState<AutonomousState | null>(null);
  const [gate, setGate] = useState<ApprovalGateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showAllowed, setShowAllowed] = useState(false);
  const [more, setMore] = useState(false);
  const api = window.nimbus;

  useEffect(() => {
    void api?.getAutonomous().then(setAuto).catch(() => {});
    void api?.getApprovalGate().then(setGate).catch(() => {});
  }, [api]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError((err as Error).message || 'Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  };
  // Ask again first, so a failed second save never leaves bots freer than before
  const ask = (mode: SafetyMode) => run(async () => {
    if (auto?.enabled) setAuto(await api!.setAutonomous(false, { keepRunning: true }));
    if (safetyMode !== mode) await onSafetyModeChange(mode);
  });
  const dontAsk = () => run(async () => setAuto(await api!.setAutonomous(true, { keepRunning: true })));

  const rules = gate?.rules?.allow || [];
  const allowed = gate?.rules?.effectiveAllow || rules;
  const canPush = GIT_RULES.every((r) => rules.includes(r));
  const setRules = (patch: { allow?: string[]; ask?: string[] }) => run(async () => {
    await api!.setApprovalRules(patch);
    setGate(await api!.getApprovalGate());
  });

  return (
    <div className="space-y-5">
      <PaneHeader title="Permissions" hint="When should your bots ask you first?" />

      {auto && (
        <div role="radiogroup" aria-label="When bots ask you">
          <ChoiceRow label="Ask before changes" hint="Best for most people" selected={!auto.enabled && safetyMode === 'smart'} disabled={busy} onSelect={() => void ask('smart')} />
          <ChoiceRow label="Ask before every step" hint="The most careful" selected={!auto.enabled && safetyMode === 'strict'} disabled={busy} onSelect={() => void ask('strict')} />
          <ChoiceRow label="Don't ask" hint="Bots work on their own. Passwords and keys stay locked." selected={auto.enabled} disabled={busy} onSelect={() => void dontAsk()} />
          {!auto.enabled && safetyMode === 'auto' && <ChoiceRow label="Ask only under More control" hint="Connected apps don't ask. Your earlier choice." selected onSelect={() => {}} />}
        </div>
      )}

      {gate && (
        <div className={groupClass}>
          <SettingRow
            label="Ask before sending or sharing"
            hint={gate.installed ? 'Email, invites, files, publishing and deleting a lot at once.' : "Off: bots can send, share and publish on their own. Ask choices under More control won't cover Antigravity."}
          >
            <Switch label="Ask before sending or sharing" checked={gate.installed} disabled={busy} onChange={(on) => void run(async () => setGate(await api!.setApprovalGate(on)))} />
          </SettingRow>
          <SettingRow label="Push code to GitHub without asking">
            <Switch
              label="Push code to GitHub without asking"
              checked={canPush}
              disabled={busy}
              onChange={(on) => void setRules({ allow: on ? [...new Set([...rules, ...GIT_RULES])] : rules.filter((r) => !GIT_RULES.includes(r)) })}
            />
          </SettingRow>
        </div>
      )}
      {(error || gate?.error) && <p role="alert" className="text-xs text-danger-text">{error || gate?.error}</p>}

      <div className={groupClass}>
      <DetailRow label="More control" open={more} onToggle={() => setMore((v) => !v)}>
      <PermissionsPanel />
      <StandingPermissions projects={projects} />

      {allowed.length > 0 && (
        <div>
          <button type="button" aria-expanded={showAllowed} onClick={() => setShowAllowed((v) => !v)} className="rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer">
            {showAllowed ? 'Hide' : 'Show'} what is always allowed ({allowed.length})
          </button>
          {showAllowed && (
            <ul className="pt-2">
              {allowed.map((p) => (
                <li key={p} className="flex min-h-9 items-center justify-between gap-3 text-xs">
                  <span className="truncate font-mono text-fg-muted">{p}</span>
                  <button
                    type="button"
                    disabled={busy}
                    className="shrink-0 text-fg-muted hover:text-fg cursor-pointer"
                    // Your own "always allow" is removed; a built-in one is switched back to "ask"
                    onClick={() => void setRules(rules.includes(p) ? { allow: rules.filter((x) => x !== p) } : { ask: [...(gate?.rules?.ask || []), p] })}
                  >
                    Ask again
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      </DetailRow>
      </div>
      <p className="text-xs leading-relaxed text-fg-faint">Always locked: passwords, keys and Nimbus's own settings.</p>
    </div>
  );
}
