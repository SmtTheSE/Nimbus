import React, { useState } from 'react';
import type { McpServerStatus } from '../types';
import type { SetupField } from '../../shared/mcp-setup';

const FIELD = 'w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-[13px] text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint';

/**
 * What a connector needs from the person before it can start: its own address, a key, an id. The fields and
 * their wording come from the connector itself. Saved values are never shown again, only that they are there.
 */
export const McpServerSetup: React.FC<{ server: McpServerStatus }> = ({ server }) => {
  const fields = server.setup ?? [];
  const saved = new Set(server.setupSaved ?? []);
  const [editing, setEditing] = useState(false);
  const [more, setMore] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!fields.length) return null;

  if (!server.needsSetup && !editing) {
    return (
      <div className="flex min-h-[44px] items-center justify-between gap-3 text-sm text-fg">
        <span>Your details</span>
        <button type="button" onClick={() => setEditing(true)} className="rounded-full px-2 py-1 text-[13px] text-fg-muted transition hover:text-fg cursor-pointer">Change</button>
      </div>
    );
  }

  const needed = fields.filter((f) => !f.optional);
  const optional = fields.filter((f) => f.optional);
  const ready = needed.every((f) => values[f.name]?.trim() || saved.has(f.name));
  const save = async () => {
    const api = window.nimbus;
    if (!api?.setMcpServerValues || !ready) return;
    setBusy(true);
    setError(null);
    const res = await api.setMcpServerValues(server.id, values).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(false);
    const needsSignIn = 'snapshot' in res && res.snapshot?.servers.find((s) => s.id === server.id)?.needsSignIn;
    if (res.ok || needsSignIn) {
      setValues({});
      setEditing(false);
    } else setError(res.error || 'Could not connect with those details.');
  };
  const row = (f: SetupField) => (
    <div key={f.name} className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`${server.id}-${f.name}`} className="text-[13px] font-medium text-fg">{f.title}</label>
        {f.link && (
          <button type="button" onClick={() => void window.nimbus?.openExternal?.(f.link!)} className="shrink-0 text-xs text-accent-text hover:underline cursor-pointer">Where to find it</button>
        )}
      </div>
      <input
        id={`${server.id}-${f.name}`}
        type={f.secret ? 'password' : 'text'}
        value={values[f.name] ?? ''}
        onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
        placeholder={saved.has(f.name) ? 'Saved' : ''}
        autoComplete="off"
        spellCheck={false}
        className={FIELD}
      />
      {f.description && <p className="text-xs leading-relaxed text-fg-muted">{f.description}</p>}
    </div>
  );
  return (
    <form
      data-connector-setup
      className="space-y-4 py-1"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {needed.map(row)}
      {optional.length > 0 && (more ? optional.map(row) : (
        <button type="button" onClick={() => setMore(true)} className="text-xs text-fg-muted hover:text-fg cursor-pointer">More options</button>
      ))}
      {error && <p role="alert" className="text-xs leading-relaxed text-danger-text">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy || !ready} className="rounded-full border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent transition hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-default">
          {busy ? 'Connecting…' : 'Connect'}
        </button>
        {editing && <button type="button" onClick={() => { setEditing(false); setError(null); }} className="rounded-full px-3 py-1.5 text-xs text-fg-muted hover:text-fg cursor-pointer">Cancel</button>}
      </div>
    </form>
  );
};
