import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Minus, X } from 'lucide-react';
import type { Project } from '../types';
import { appIsOn, type AppRef } from '../../shared/bot-app-access';
import { BotAvatar } from './BotAvatar';
import { ConnectorLogo } from './ConnectorLogo';
import { showToast } from './Toast';

/** Settings → Connected apps → Give apps to bots: pick apps, pick bots, one click. */

export interface GiveableApp extends AppRef {
  id: string;
  name: string;
  logo?: string;
  needsSignIn: boolean;
}

/** Turns apps on or off for bots, and says so with an Undo. Returns false when it could not. */
export async function setAppsForBots(apps: GiveableApp[], bots: Project[], on: boolean): Promise<boolean> {
  const api = window.nimbus;
  const res = await api
    ?.setAppsForBots?.({ botIds: bots.map((b) => b.id), apps: apps.map(({ integrationIds, serverIds }) => ({ integrationIds, serverIds })), on })
    .catch((err: Error) => ({ ok: false, changed: 0, error: err.message }));
  if (!res?.ok) {
    showToast({ text: res?.error || 'Could not change the bots’ apps. Try again.', tone: 'danger' });
    return false;
  }
  const what = apps.length === 1 ? apps[0].name : `${apps.length} apps`;
  const who = bots.length === 1 ? bots[0].name : `${bots.length} bots`;
  showToast({
    text: on ? `${who} can now use ${what}` : `${what} turned off for ${who}`,
    tone: 'success',
    action: {
      label: 'Undo',
      onClick: () =>
        void Promise.all(
          bots.map((b) => api?.updateProject(b.id, { disabledIntegrationIds: b.disabledIntegrationIds || [], enabledServerIds: b.enabledServerIds })),
        ).catch(() => showToast({ text: 'Could not undo that.', tone: 'danger' })),
    },
  });
  return true;
}

type Tick = 'on' | 'off' | 'some';

function Box({ state }: { state: Tick }) {
  return (
    <span
      aria-hidden
      className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[6px] border ${
        state === 'off' ? 'border-fg-faint bg-surface' : 'border-accent bg-accent text-on-accent'
      }`}
    >
      {state === 'on' && <Check className="h-3 w-3 stroke-[3]" />}
      {state === 'some' && <Minus className="h-3 w-3 stroke-[3]" />}
    </span>
  );
}

function Pick({ state, onClick, children }: { state: Tick; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'some' ? 'mixed' : state === 'on'}
      onClick={onClick}
      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      <Box state={state} />
      {children}
    </button>
  );
}

const flip = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};
const tickOf = (picked: number, all: number): Tick => (picked === 0 ? 'off' : picked === all ? 'on' : 'some');

export function GiveAppsDialog({ apps, bots, initialApps = [], onClose }: { apps: GiveableApp[]; bots: Project[]; initialApps?: string[]; onClose: () => void }) {
  const [pickedApps, setPickedApps] = useState(() => new Set(initialApps));
  const [pickedBots, setPickedBots] = useState(() => new Set(bots.map((b) => b.id)));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const chosenApps = useMemo(() => apps.filter((a) => pickedApps.has(a.id)), [apps, pickedApps]);
  const chosenBots = useMemo(() => bots.filter((b) => pickedBots.has(b.id)), [bots, pickedBots]);
  const ready = chosenApps.length > 0 && chosenBots.length > 0 && !busy;

  const apply = async (on: boolean) => {
    setBusy(true);
    const ok = await setAppsForBots(chosenApps, chosenBots, on);
    setBusy(false);
    if (ok) onClose();
  };

  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const label = !chosenApps.length ? 'Choose apps' : !chosenBots.length ? 'Choose bots' : `Give ${count(chosenApps.length, 'app')} to ${count(chosenBots.length, 'bot')}`;
  const heading = 'sticky top-0 z-10 bg-surface pb-1';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Give apps to bots"
      className="nimbus-overlay app-no-drag fixed inset-0 z-[75] flex items-center justify-center bg-fg/20 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div data-give-apps className="nimbus-sheet flex max-h-[min(84vh,640px)] w-[min(680px,100%)] flex-col overflow-hidden rounded-[22px] border border-hairline bg-surface text-fg shadow-2xl">
        <div className="flex items-start gap-3 border-b border-hairline px-5 pb-4 pt-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Give apps to bots</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">Choose the apps and the bots. What each bot must ask you first stays the same.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            autoFocus
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4 stroke-[1.75]" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto sm:grid-cols-2 sm:overflow-hidden">
          <section aria-label="Apps" className="min-h-0 px-3 py-3 sm:overflow-y-auto sm:border-r sm:border-hairline">
            <div className={heading}>
              <Pick
                state={tickOf(chosenApps.length, apps.length)}
                onClick={() => setPickedApps(chosenApps.length === apps.length ? new Set() : new Set(apps.map((a) => a.id)))}
              >
                <span className="flex-1 text-[13px] font-semibold">All apps</span>
                <span className="text-[11.5px] text-fg-muted">{chosenApps.length} of {apps.length}</span>
              </Pick>
            </div>
            {apps.map((a) => {
              const on = bots.filter((b) => appIsOn(b, a)).length;
              return (
                <Pick key={a.id} state={pickedApps.has(a.id) ? 'on' : 'off'} onClick={() => setPickedApps((s) => flip(s, a.id))}>
                  <ConnectorLogo name={a.name} logo={a.logo} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{a.name}</span>
                    <span className="block truncate text-[11.5px] text-fg-muted">
                      {on === bots.length ? 'On for every bot' : `On for ${on} of ${count(bots.length, 'bot')}`}
                      {a.needsSignIn ? ' · needs sign-in' : ''}
                    </span>
                  </span>
                </Pick>
              );
            })}
          </section>
          <section aria-label="Bots" className="min-h-0 px-3 py-3 sm:overflow-y-auto">
            <div className={heading}>
              <Pick
                state={tickOf(chosenBots.length, bots.length)}
                onClick={() => setPickedBots(chosenBots.length === bots.length ? new Set() : new Set(bots.map((b) => b.id)))}
              >
                <span className="flex-1 text-[13px] font-semibold">All bots</span>
                <span className="text-[11.5px] text-fg-muted">{chosenBots.length} of {bots.length}</span>
              </Pick>
            </div>
            {bots.map((b) => (
              <Pick key={b.id} state={pickedBots.has(b.id) ? 'on' : 'off'} onClick={() => setPickedBots((s) => flip(s, b.id))}>
                <BotAvatar botId={b.id} accent={b.accent} status="idle" size={28} ring={false} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{b.name}</span>
              </Pick>
            ))}
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-hairline px-5 py-3.5">
          <button
            type="button"
            disabled={!ready}
            onClick={() => void apply(false)}
            className="rounded-full px-3.5 py-1.5 text-xs font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Turn off instead
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => void apply(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent transition hover:opacity-90 cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {label}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
