import React, { useCallback, useEffect, useState } from 'react';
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

  const load = useCallback(async () => {
    const list = await window.nimbus?.getConnectorCatalog?.().catch(() => null);
    setEntry(list ? list.find((e) => e.id === id) || null : null);
  }, [id]);

  useEffect(() => {
    void load();
    return window.nimbus?.onConnectorsUpdated?.(() => void load());
  }, [load]);

  if (entry === undefined || entry === null) return null;

  const run = async (step: () => Promise<{ ok: boolean; error?: string } | undefined>, done: string) => {
    setBusy(true);
    setNote('');
    try {
      const res = await step();
      setNote(res?.ok ? done : res?.error || 'That did not work. Try again from Connectors.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const pill =
    'shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12.5px] font-medium transition disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default';
  const primary = `${pill} border border-hairline bg-raised text-fg hover:bg-hover`;
  const ghost = `${pill} text-fg-muted hover:bg-hover hover:text-fg`;
  const ready = entry.status === 'connected';
  const line = ready
    ? `${entry.name} is connected and signed in.`
    : entry.status === 'needs-sign-in'
      ? `Sign in to ${entry.name} in your browser. Nimbus never sees your password.`
      : entry.status === 'error'
        ? `${entry.name} has a problem. Open Connectors to see it.`
        : `Connect ${entry.name} so bots can use it.`;

  return (
    <div
      data-plugin-card={plugin}
      className="mt-3 max-w-[460px] rounded-2xl border border-hairline bg-surface px-4 py-3 text-fg space-y-2 animate-nimbus-msg-in"
    >
      <div className="flex items-center gap-2 min-w-0">
        {entry.logo ? (
          <img src={entry.logo} alt="" className="h-4 w-4 shrink-0 rounded" />
        ) : (
          <Plug className="h-3.5 w-3.5 shrink-0 stroke-[1.75] text-fg-muted" aria-hidden />
        )}
        <span className="text-[13.5px] font-medium text-fg truncate">{entry.name}</span>
        {ready && <Check className="h-3.5 w-3.5 shrink-0 stroke-[2] text-success-text" aria-label="Ready" />}
      </div>
      <p className="text-[12.5px] leading-snug text-fg-muted">{note || line}</p>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {(entry.status === 'available' || entry.status === 'off') && entry.connectable && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => window.nimbus!.connectConnector!(id), `${entry.name} is connected.`)}
            className={primary}
          >
            Connect
          </button>
        )}
        {entry.status === 'needs-sign-in' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => window.nimbus!.signInConnector!(id), 'Finish signing in in your browser.')}
            className={primary}
          >
            <span>Sign in</span>
            <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
          </button>
        )}
        {active && ready && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAnswer(`${entry.name} is connected and signed in. Carry on from where you stopped.`)}
            className={primary}
          >
            Carry on
          </button>
        )}
      </div>
    </div>
  );
}
