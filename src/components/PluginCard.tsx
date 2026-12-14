import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OfferButton, OfferCard } from './OfferCard';
import { ArrowUpRight, Check, Plug } from 'lucide-react';
import type { ConnectorCatalogEntry } from '../types';

interface Props {
  /** The Antigravity plugin id from the reply's `<plugin-card catalog-id="...">` tag. */
  plugin: string;
  /** Only the latest message's card can send a reply. */
  active: boolean;
  disabled?: boolean;
  /** Sends the person's next message (to carry on once connected). */
  onAnswer: (text: string) => void;
}

/**
 * Antigravity points at a connector it needs (Google Slides, Gmail...). Nimbus shows where it stands and
 * the one step left: connect it, or sign in on the provider's page in the browser. Nimbus never sees a
 * password or token; the engine keeps the sign-in.
 */
export function PluginCard({ plugin, active, disabled, onAnswer }: Props) {
  const [entry, setEntry] = useState<ConnectorCatalogEntry | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const id = `agy:${plugin}`;
  const started = useRef(false);
  const carried = useRef(false);
  const carryOn = () => {
    if (carried.current || !entry) return;
    carried.current = true;
    onAnswer(`${entry.name} is connected and signed in. Carry on from where you stopped.`);
  };

  const load = useCallback(async () => {
    const list = await window.nimbus?.getConnectorCatalog?.().catch(() => null);
    setEntry(list ? list.find((e) => e.id === id) || null : null);
  }, [id]);

  useEffect(() => {
    void load();
    return window.nimbus?.onConnectorsUpdated?.(() => void load());
  }, [load]);

  // Started here and now signed in: the bot picks the job back up on its own, as GrokBot does
  useEffect(() => {
    if (started.current && entry?.status === 'connected' && active && !disabled) carryOn();
  });

  if (entry === undefined || entry === null) return null;

  const run = async (step: () => Promise<{ ok: boolean; error?: string } | undefined>) => {
    setBusy(true);
    setNote('');
    started.current = true;
    try {
      const res = await step();
      if (!res?.ok) setNote(res?.error || 'That did not work. Try again.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const ready = entry.status === 'connected';
  const line = note
    ? note
    : ready
      ? 'Connected and signed in'
      : entry.status === 'needs-sign-in'
        ? busy || started.current
          ? 'Finish signing in in your browser'
          : 'Sign in to let your bot use it'
        : entry.status === 'error'
          ? 'Has a problem. Open Connectors to see it.'
          : entry.description || 'Connect it so your bot can use it';

  const action = ready ? (
    active && !carried.current ? (
      <OfferButton disabled={disabled} onClick={carryOn}>Carry on</OfferButton>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-success-text">
        <Check aria-hidden className="h-3.5 w-3.5 stroke-[2]" /> Connected
      </span>
    )
  ) : entry.status === 'needs-sign-in' ? (
    <OfferButton busy={busy} onClick={() => void run(() => window.nimbus!.signInConnector!(id))}>
      <span>Sign in</span>
      {!busy && <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />}
    </OfferButton>
  ) : (entry.status === 'available' || entry.status === 'off') && entry.connectable ? (
    <OfferButton busy={busy} onClick={() => void run(() => window.nimbus!.connectConnector!(id))}>Connect</OfferButton>
  ) : null;

  return (
    <OfferCard
      data-plugin-card={plugin}
      label={`Connect ${entry.name}`}
      tile={entry.logo ? <img src={entry.logo} alt="" className="h-5 w-5" /> : <Plug className="h-4 w-4 stroke-[1.75]" />}
      title={entry.name}
      line={line}
      action={action}
    />
  );
}
