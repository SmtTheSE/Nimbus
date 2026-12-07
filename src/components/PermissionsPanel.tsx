import React, { useEffect, useState } from 'react';
import type { DevicePermissionAuditEntry, DevicePermissionMode, DevicePermissions } from '../types';
import { DetailRow } from './settings/ui';

const MODES: { id: DevicePermissionMode; label: string }[] = [
  { id: 'always', label: 'Always' },
  { id: 'ask', label: 'Ask' },
  { id: 'never', label: 'Never' },
];

const CODE_TEXT: Record<string, string> = {
  never: 'set to Never',
  ask: 'set to Ask',
  opaque: "couldn't tell what the command does",
  builtin: 'asks first by default',
  'rule:deny': 'your never-allow rule',
  'rule:allow': 'your always-allow rule',
  'rule:ask': 'your ask-first rule',
  'locked:credentials': 'passwords or keys (locked)',
  'locked:control': "Nimbus's own settings (locked)",
  'locked:mailstore': 'mail or messages database (locked)',
  unclassified: 'no setting covers it',
  always: 'allowed',
  autonomous: 'allowed because Autonomous mode is on (not asked)',
};

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/**
 * Device permissions: what the bot may do on this computer, per category, as Always / Ask / Never.
 * Enforced by Nimbus's Antigravity hook, its OS tools and its own tool hub; changed only here.
 */
export function PermissionsPanel() {
  const [perms, setPerms] = useState<DevicePermissions | null>(null);
  const [gateOn, setGateOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [openCat, setOpenCat] = useState<string | null>(null);

  const refresh = async () => {
    const [p, g] = await Promise.all([window.nimbus?.getDevicePermissions(), window.nimbus?.getApprovalGate().catch(() => null)]);
    if (p) setPerms(p);
    setGateOn(g ? g.installed : null);
  };

  useEffect(() => {
    refresh().catch(() => setPerms(null));
  }, []);

  if (!perms) return null;

  const labelFor = (key?: string): string => {
    if (!key) return '';
    const [cat, act] = key.split('.');
    const c = perms.categories.find((x) => x.id === cat);
    const a = c?.actions.find((x) => x.id === act);
    return c ? `${c.label}${c.actions.length > 1 && a ? ` · ${a.label}` : ''}` : key;
  };

  const set = async (key: string, mode: DevicePermissionMode) => {
    setBusy(key);
    try {
      const next = await window.nimbus!.setDevicePermissions({ [key]: mode });
      setPerms(next);
    } finally {
      setBusy(null);
    }
  };

  const DESKTOP_FULL_KEYS = ['files.read', 'files.change', 'shell.run', 'mail.read', 'messages.read', 'computer.see', 'computer.control'] as const;
  const fullDesktopActive = DESKTOP_FULL_KEYS.every((k) => perms.modes[k] === 'always');

  const enableFullDesktopAccess = async () => {
    setBusy('full-desktop');
    try {
      const patch = Object.fromEntries(DESKTOP_FULL_KEYS.map((k) => [k, 'always' as DevicePermissionMode]));
      const next = await window.nimbus!.setDevicePermissions(patch);
      setPerms(next);
    } finally {
      setBusy(null);
    }
  };

  const bypassed = perms.recent.filter((e) => e.code === 'autonomous');
  const recent = perms.recent.filter((e) => e.decision !== 'allow' || e.code === 'rule:allow' || e.code === 'autonomous').slice(0, 20);

  return (
    <div className="space-y-3.5 rounded-2xl border border-hairline bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
            On this computer
          </div>
          <div className="text-xs font-semibold text-fg">What the bot may do on this computer</div>
          <p className="text-[11px] leading-snug text-fg-muted">
            Always: no asking. Ask: waits for your OK. Never: blocked.
          </p>
        </div>
        <button
          type="button"
          disabled={busy !== null || fullDesktopActive}
          onClick={enableFullDesktopAccess}
          className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition cursor-pointer ${
            fullDesktopActive
              ? 'border border-hairline bg-raised text-fg-muted'
              : 'bg-accent text-on-accent hover:opacity-90'
          }`}
        >
          {busy === 'full-desktop' ? 'Saving…' : fullDesktopActive ? 'Full access on' : 'Allow full access'}
        </button>
      </div>

      {perms.source === 'locked' && (
        <div className="rounded-xl border border-danger/40 bg-danger-tint px-3 py-2 text-[11px] text-danger-text">
          Everything is blocked because {perms.error}. Choose a setting below to save a fresh permissions file.
        </div>
      )}
      {gateOn === false && (
        <div className="rounded-xl border border-warning/40 bg-warning-tint px-3 py-2 text-[11px] text-warning-text">
          Turn on <span className="font-semibold">Ask before sending, sharing or publishing</span> below so these settings also cover what the bot does inside Antigravity. Never always applies.
        </div>
      )}

      <div className="divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-raised">
        {perms.categories.map((c) => {
          const modes = c.actions.map((a) => perms.modes[`${c.id}.${a.id}`]);
          const same = modes.every((m) => m === modes[0]);
          const summary = same ? MODES.find((m) => m.id === modes[0])?.label || 'Ask' : 'Mixed';
          return (
            <DetailRow
              key={c.id}
              label={c.label}
              status={summary}
              statusTone={same && modes[0] === 'never' ? 'danger' : same && modes[0] === 'always' ? 'accent' : 'muted'}
              open={openCat === c.id}
              onToggle={() => setOpenCat(openCat === c.id ? null : c.id)}
            >
            <div className="divide-y divide-hairline">
              {c.actions.map((a) => {
                const key = `${c.id}.${a.id}`;
                const mode = perms.modes[key];
                return (
                  <div key={key} className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                    <span className="min-w-0 truncate text-[11.5px] text-fg" title={a.label}>
                      {a.label}
                    </span>
                    <div
                      role="radiogroup"
                      aria-label={`${c.label}: ${a.label}`}
                      className="flex shrink-0 items-center gap-0.5 rounded-full border border-hairline bg-surface p-0.5"
                    >
                      {MODES.map((m) => {
                        const sel = mode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={sel}
                            disabled={busy === key}
                            onClick={() => !sel && set(key, m.id)}
                            className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
                              sel
                                ? m.id === 'never'
                                  ? 'bg-danger text-on-accent'
                                  : m.id === 'ask'
                                    ? 'bg-warning text-on-warning'
                                    : 'bg-accent text-on-accent'
                                : 'text-fg-muted hover:text-fg'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            {c.note && <div className="text-[10.5px] leading-snug text-fg-muted">{c.note}</div>}
            </DetailRow>
          );
        })}
      </div>

      <p className="text-[10.5px] leading-snug text-fg-muted">
        Always locked: SSH and cloud keys, keychains, browser profiles and saved passwords, .env files, and Nimbus's own permission files. macOS must also allow Antigravity (Privacy &amp; Security) for mail, messages and screen access.
      </p>

      {recent.length > 0 && (
        <div className="border-t border-hairline pt-2.5 text-[11px] text-fg-muted">
          <button
            type="button"
            onClick={() => setShowLog(!showLog)}
            className="rounded-full border border-hairline bg-raised px-3 py-1 text-[11px] font-medium text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
          >
            {showLog ? 'Hide' : 'Show'} recent decisions ({recent.length}{bypassed.length ? `, ${bypassed.length} unasked` : ''})
          </button>
          {showLog && bypassed.length > 0 && (
            <p className="mt-2 text-[10.5px] leading-snug text-fg-faint">Actions allowed because Autonomous mode was on are marked “unasked”.</p>
          )}
          {showLog && (
            <ul className="mt-2 space-y-1.5 rounded-xl border border-hairline bg-raised p-2.5">
              {recent.map((e: DevicePermissionAuditEntry, i) => (
                <li key={`${e.at}-${i}`} className="leading-snug">
                  <span className={e.decision === 'deny' ? 'font-semibold text-danger-text' : e.decision === 'ask' ? 'font-semibold text-warning-text' : 'font-semibold text-fg'}>
                    {e.decision === 'deny' ? 'Blocked' : e.decision === 'ask' ? 'Asked' : e.code === 'autonomous' ? 'Allowed (unasked)' : 'Allowed'}
                  </span>{' '}
                  {labelFor(e.key)}
                  {e.target ? <span className="font-mono text-fg-muted"> {e.target.slice(0, 60)}</span> : null}
                  <span className="text-fg-muted">
                    {' '}
                    · {CODE_TEXT[e.code] || e.code} · {timeAgo(e.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
