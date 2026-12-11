import React, { useEffect, useState } from 'react';
import type { DevicePermissionAuditEntry, DevicePermissionMode, DevicePermissions } from '../types';
import { DetailRow, GroupTitle, Segmented, groupClass } from './settings/ui';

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
  const [busy, setBusy] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [openCat, setOpenCat] = useState<string | null>(null);

  const refresh = async () => {
    const p = await window.nimbus?.getDevicePermissions();
    if (p) setPerms(p);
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
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <GroupTitle>What bots can do</GroupTitle>
        {!fullDesktopActive && (
          <button type="button" disabled={busy !== null} onClick={enableFullDesktopAccess} className="rounded-md text-xs text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer">
            {busy === 'full-desktop' ? 'Saving…' : 'Allow everything on this computer'}
          </button>
        )}
      </div>

      {perms.source === 'locked' && (
        <div className="rounded-xl border border-danger/40 bg-danger-tint px-3 py-2 text-[11px] text-danger-text">
          Everything is blocked because {perms.error}. Choose a setting below to save a fresh permissions file.
        </div>
      )}
      <div className={groupClass}>
        {perms.categories.map((c) => {
          const modes = c.actions.map((a) => perms.modes[`${c.id}.${a.id}`]);
          const same = modes.every((m) => m === modes[0]);
          const summary = same ? MODES.find((m) => m.id === modes[0])?.label || 'Ask' : 'Some ask';
          return (
            <DetailRow
              key={c.id}
              label={c.id === 'shell' ? 'Run commands' : c.label}
              status={summary}
              statusTone={same && modes[0] === 'never' ? 'danger' : 'muted'}
              open={openCat === c.id}
              onToggle={() => setOpenCat(openCat === c.id ? null : c.id)}
            >
            <div>
              {c.actions.map((a) => {
                const key = `${c.id}.${a.id}`;
                const mode = perms.modes[key];
                return (
                  <div key={key} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate text-[13px] text-fg-muted" title={a.label}>
                      {a.label}
                    </span>
                    <Segmented label={`${c.label}: ${a.label}`} size="compact" value={mode} disabled={busy === key} options={MODES.map((m) => ({ value: m.id, label: m.label }))} onChange={(next) => next !== mode && void set(key, next)} />
                  </div>
                );
              })}
            </div>
            {c.note && <div className="text-[10.5px] leading-snug text-fg-muted">{c.note}</div>}
            </DetailRow>
          );
        })}
      </div>

      {recent.length > 0 && (
        <div className="pt-2 text-xs text-fg-muted">
          <button
            type="button"
            onClick={() => setShowLog(!showLog)}
            className="rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
          >
            {showLog ? 'Hide' : 'Show'} recent decisions ({recent.length}{bypassed.length ? `, ${bypassed.length} unasked` : ''})
          </button>
          {showLog && bypassed.length > 0 && (
            <p className="mt-2 text-[10.5px] leading-snug text-fg-faint">Actions allowed because Autonomous mode was on are marked “unasked”.</p>
          )}
          {showLog && (
            <ul className="mt-2 space-y-2">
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
