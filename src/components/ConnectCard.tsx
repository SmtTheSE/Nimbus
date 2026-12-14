import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Plug } from 'lucide-react';
import type { GoogleAccountsStatus } from '../types';
import { CONNECT_LABEL, CONNECT_WHY, isConnectApp } from '../../shared/connect-offer';

interface Props {
  /** The app the bot needs (shared/connect-offer.ts). */
  app: string;
  /** Only the latest message's card can send a reply. */
  active: boolean;
  disabled?: boolean;
  /** Sends the person's next message (to carry on once connected). */
  onAnswer: (text: string) => void;
}

/**
 * A job needs an app that is not connected yet ("check my inbox" before Gmail is): one click connects it
 * right here, then the bot carries on. Sign-in happens on Google's own page; Nimbus never sees a password.
 */
export function ConnectCard({ app, active, disabled, onAnswer }: Props) {
  const api = window.nimbus;
  const [status, setStatus] = useState<GoogleAccountsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    void api?.googleAccounts?.().then((s) => live && setStatus(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, [api]);

  if (!isConnectApp(app) || !api?.googleSignIn) return null;
  const name = CONNECT_LABEL[app];
  const using = status?.accounts.filter((a) => a.apps.includes(app)) ?? [];
  const ready = using.length > 0;

  const connect = async () => {
    setBusy(true);
    setNote(`Finish signing in to ${name} in your browser.`);
    const res = await api.googleSignIn({ apps: [app] }).catch((err: Error) => ({ ok: false as const, error: err.message, status: status! }));
    setBusy(false);
    if (res.status) setStatus(res.status);
    setNote(res.ok ? '' : res.error || 'That did not work. Try again.');
  };

  const line = ready
    ? `${name} is connected as ${using[0].email}.`
    : status?.locked
      ? 'Your saved Google accounts are locked by this computer’s keychain. Quit and reopen Nimbus, then try again.'
      : `Connect ${name} so your bot can ${CONNECT_WHY[app]}.`;

  const pill =
    'shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12.5px] font-medium transition disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default';
  const primary = `${pill} border border-hairline bg-raised text-fg hover:bg-hover`;

  return (
    <div
      data-connect-card={app}
      className="mt-3 max-w-[460px] rounded-2xl border border-hairline bg-surface px-4 py-3 text-fg space-y-2 animate-nimbus-msg-in"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Plug className="h-3.5 w-3.5 shrink-0 stroke-[1.75] text-fg-muted" aria-hidden />
        <span className="text-[13.5px] font-medium text-fg truncate">{name}</span>
        {ready && <Check className="h-3.5 w-3.5 shrink-0 stroke-[2] text-success-text" aria-label="Connected" />}
      </div>
      <p className="text-[12.5px] leading-snug text-fg-muted" role="status">{note || line}</p>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {!ready && !status?.locked && (
          <button type="button" disabled={busy} onClick={() => void connect()} className={primary}>
            <span>{busy ? 'Waiting for your browser…' : `Connect ${name}`}</span>
            {!busy && <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />}
          </button>
        )}
        {active && ready && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAnswer(`${name} is connected. Carry on from where you stopped.`)}
            className={primary}
          >
            Carry on
          </button>
        )}
      </div>
    </div>
  );
}
