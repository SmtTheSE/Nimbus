import React, { useEffect, useRef, useState } from 'react';
import { Check, Plug } from 'lucide-react';
import type { GoogleAccountsStatus } from '../types';
import { CONNECT_LABEL, CONNECT_WHY, isConnectApp } from '../../shared/connect-offer';
import { OfferButton, OfferCard } from './OfferCard';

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
 * right here and the bot carries on by itself, as GrokBot does. Sign-in happens on Google's own page;
 * Nimbus never sees a password.
 */
export function ConnectCard({ app, active, disabled, onAnswer }: Props) {
  const api = window.nimbus;
  const [status, setStatus] = useState<GoogleAccountsStatus | null>(null);
  const [logo, setLogo] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const carried = useRef(false);

  useEffect(() => {
    let live = true;
    void api?.googleAccounts?.().then((s) => live && setStatus(s)).catch(() => {});
    void api?.getConnectorCatalog?.()
      .then((list) => live && setLogo(list?.find((e) => e.id === `agy:${app}`)?.logo))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, app]);

  if (!isConnectApp(app) || !api?.googleSignIn) return null;
  const name = CONNECT_LABEL[app];
  const using = status?.accounts.filter((a) => a.apps.includes(app)) ?? [];
  const ready = using.length > 0;
  const carryOn = () => {
    if (carried.current) return;
    carried.current = true;
    onAnswer(`${name} is connected. Carry on from where you stopped.`);
  };

  const connect = async () => {
    setBusy(true);
    setError('');
    const res = await api.googleSignIn({ apps: [app] }).catch((err: Error) => ({ ok: false as const, error: err.message, status: status! }));
    setBusy(false);
    if (res.status) setStatus(res.status);
    if (!res.ok) {
      setError(res.error || 'That did not work. Try again.');
      return;
    }
    // One click: the bot picks the job back up on its own
    if (active && !disabled) carryOn();
  };

  const line = ready
    ? `Connected as ${using[0].email}`
    : busy
      ? 'Finish signing in in your browser'
      : status?.locked
        ? 'Locked by this computer’s keychain. Quit and reopen Nimbus.'
        : error || `${CONNECT_WHY[app][0].toUpperCase()}${CONNECT_WHY[app].slice(1)}`;

  const action = ready ? (
    active && !carried.current ? (
      <OfferButton disabled={disabled} onClick={carryOn}>Carry on</OfferButton>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-success-text">
        <Check aria-hidden className="h-3.5 w-3.5 stroke-[2]" /> Connected
      </span>
    )
  ) : status?.locked ? null : (
    <OfferButton busy={busy} onClick={() => void connect()}>
      {error ? 'Try again' : 'Connect'}
    </OfferButton>
  );

  return (
    <OfferCard
      data-connect-card={app}
      label={`Connect ${name}`}
      tile={logo ? <img src={logo} alt="" className="h-5 w-5" /> : <Plug className="h-4 w-4 stroke-[1.75]" />}
      title={name}
      line={line}
      action={action}
    />
  );
}
