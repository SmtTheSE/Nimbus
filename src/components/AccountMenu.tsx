import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Gauge, KeyRound, LogOut, MoreHorizontal, Plug, Settings, Smartphone, UserRoundPen, type LucideIcon } from 'lucide-react';
import type { PlanUsage } from '../../shared/plan-usage.ts';
import { usedLabel, type EngineAccount } from '../lib/engineAccounts';
import type { SettingsSection } from './SettingsPage';
import { Reveal } from './Reveal';

const MORE: { section: SettingsSection; label: string; Icon: LucideIcon }[] = [
  { section: 'mcp', label: 'Connected apps', Icon: Plug },
  { section: 'phone', label: 'Phone', Icon: Smartphone },
  { section: 'vault', label: 'Vault', Icon: KeyRound },
];

const row =
  'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] text-fg transition hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-50 cursor-pointer disabled:cursor-default';
const icon = 'h-4 w-4 shrink-0 stroke-[1.75] text-fg-muted';

function Initial({ account }: { account: EngineAccount | undefined }) {
  const letter = (account?.signedIn ? account.label : account?.engine || 'N').charAt(0).toUpperCase();
  return (
    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-fg text-[13px] font-semibold text-canvas">
      {letter}
    </span>
  );
}

/**
 * The account bots run on, at the foot of the sidebar: its email, and a menu with plan usage, both AI
 * accounts, settings and signing out.
 */
export function AccountMenu({ expanded, accounts, usage, onUse, onRefresh, onOpenSettings, onNote }: {
  expanded: boolean;
  accounts: EngineAccount[];
  usage: PlanUsage | null;
  onUse: (id: EngineAccount['id']) => Promise<void>;
  /** Reads both accounts again after a sign-in or sign-out. */
  onRefresh: () => Promise<void>;
  onOpenSettings: (section: SettingsSection) => void;
  onNote: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = accounts.find((a) => a.active);
  const label = busy ? 'Finish in your browser' : current?.label ?? 'Account';

  useEffect(() => {
    if (!open) return;
    setMore(false);
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  const run = async (work: () => Promise<{ ok: boolean; error?: string } | undefined>, done: string) => {
    close();
    setBusy(true);
    const res = await work().catch((err: Error) => ({ ok: false, error: err.message }));
    await onRefresh().catch(() => {});
    setBusy(false);
    onNote(res?.ok ? done : res?.error || 'That did not finish. Try again.');
  };

  const pick = (account: EngineAccount) => {
    const api = window.nimbus;
    if (!account.signedIn) {
      void run(async () => {
        const res = account.id === 'cli-codex' ? await api?.chatgptSignIn?.() : await api?.launchAntigravity?.();
        if (res?.ok) await onUse(account.id);
        return res;
      }, `Signed in to ${account.engine}`);
      return;
    }
    close();
    if (!account.active) void onUse(account.id);
  };

  const switchAccount = (account: EngineAccount) => {
    const api = window.nimbus;
    if (!window.confirm(`Switch ${account.engine} account? You’ll choose another account in your browser.`)) return;
    void run(async () => (account.id === 'cli-codex' ? api?.chatgptSignIn?.() : api?.switchAntigravityAccount?.()), 'Account switched');
  };

  const signOut = (account: EngineAccount) => {
    const api = window.nimbus;
    const also = account.id === 'cli-codex' ? ' This also signs out Codex on this computer.' : '';
    if (!window.confirm(`Sign out of ${account.engine}? Bots can’t use it until you sign in again.${also}`)) return;
    void run(async () => {
      if (account.id !== 'cli-codex') return api?.signOutAntigravity?.();
      const after = await api?.chatgptSignOut?.();
      return { ok: after?.signedIn === false };
    }, `Signed out of ${account.engine}`);
  };

  const settings = (section: SettingsSection) => {
    setOpen(false);
    onOpenSettings(section);
  };

  return (
    <div ref={wrapRef} className={`group relative ${expanded ? 'min-w-0 flex-1' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Account and settings: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default ${
          expanded ? 'h-11 w-full gap-[13px] rounded-[13px] px-2.5' : 'h-10 w-10 justify-center rounded-full'
        }`}
      >
        <span className={`flex shrink-0 justify-center ${expanded ? 'w-[50px]' : ''}`}><Initial account={current} /></span>
        {expanded && <span className="truncate text-[13px] font-medium">{label}</span>}
      </button>

      {!open && (
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-full left-0 z-50 mb-1.5 w-max max-w-72 rounded-xl border border-hairline bg-surface px-3 py-2 opacity-0 shadow-lg transition-opacity group-focus-within:opacity-0 group-hover:opacity-100"
        >
          <div className="text-[13px] font-medium text-fg">{current?.engine ?? 'Account'}</div>
          <div className="truncate text-xs text-fg-muted">{label}</div>
        </div>
      )}

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account and settings"
          onKeyDown={onKeyDown}
          className="[--menu-origin:bottom_left] absolute bottom-full left-0 z-50 mb-1.5 w-72 rounded-2xl border border-hairline bg-surface p-1.5 shadow-lg"
        >
          {current?.signedIn && (
            <>
              <button type="button" role="menuitem" onClick={() => settings('account')} className={row}>
                <Gauge aria-hidden className={icon} />
                <span className="min-w-0 flex-1 truncate">{usage?.plan || 'Plan usage'}</span>
                <span className="shrink-0 tabular-nums text-fg-muted">{usedLabel(usage?.usedPercent)}</span>
              </button>
              <div role="separator" className="mx-2.5 my-1.5 border-t border-hairline" />
            </>
          )}

          {accounts.map((account) => (
            <button key={account.id} type="button" role="menuitemradio" aria-checked={account.active} onClick={() => pick(account)} className={row}>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{account.label}</span>
                <span className="block text-xs text-fg-muted">{account.engine}</span>
              </span>
              {account.active && account.signedIn && <Check aria-hidden className="h-4 w-4 shrink-0 stroke-[2]" />}
              {!account.signedIn && account.label !== 'Checking…' && <span className="shrink-0 text-xs text-fg-muted">Sign in</span>}
            </button>
          ))}
          <div role="separator" className="mx-2.5 my-1.5 border-t border-hairline" />

          <button type="button" role="menuitem" onClick={() => settings('account')} className={row}>
            <Settings aria-hidden className={icon} />
            <span>Settings</span>
          </button>
          <button type="button" role="menuitem" aria-expanded={more} onClick={() => setMore((v) => !v)} className={row}>
            <MoreHorizontal aria-hidden className={icon} />
            <span className="flex-1">More</span>
            <ChevronDown aria-hidden className={`${icon} transition-transform ${more ? 'rotate-180' : ''}`} />
          </button>
          <Reveal open={more}>
            {MORE.map(({ section, label: name, Icon }) => (
            <button key={section} type="button" role="menuitem" onClick={() => settings(section)} className={`${row} pl-9`}>
              <Icon aria-hidden className={icon} />
              <span>{name}</span>
            </button>
          ))}
          </Reveal>

          {current?.signedIn && (
            <>
              <div role="separator" className="mx-2.5 my-1.5 border-t border-hairline" />
              <button type="button" role="menuitem" onClick={() => switchAccount(current)} className={row}>
                <UserRoundPen aria-hidden className={icon} />
                <span>Switch account</span>
              </button>
              <button type="button" role="menuitem" onClick={() => signOut(current)} className={row}>
                <LogOut aria-hidden className={icon} />
                <span>Sign out</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
