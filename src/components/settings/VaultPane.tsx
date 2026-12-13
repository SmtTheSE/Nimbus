import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CreditCard, Plus, Search, UserRound } from 'lucide-react';
import type { Project } from '../../types';
import type { VaultDraft, VaultKind, VaultResult, VaultView } from '../../../shared/vault.ts';
import { BotMascot, tint } from '../BotAvatar';
import { SiteMark } from '../SourceList';
import { GroupTitle, PaneHeader, SettingRow, Switch, controlClass, inputClass } from './ui';

const KINDS: { kind: VaultKind; many: string; add: string; edit: string }[] = [
  { kind: 'login', many: 'Logins', add: 'Login', edit: 'Login' },
  { kind: 'card', many: 'Payments', add: 'Card', edit: 'Card' },
  { kind: 'contact', many: 'Contact info', add: 'Contact info', edit: 'Contact info' },
];
const press = 'transition-colors hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';
const row = `-mx-3 flex min-h-[56px] w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-2 text-left ${press}`;

function Mark({ item }: { item: VaultView }) {
  if (item.kind === 'login') return <SiteMark site={item.title} size={28} />;
  const Icon = item.kind === 'card' ? CreditCard : UserRound;
  return <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center text-fg-muted"><Icon className="h-5 w-5 stroke-[1.5]" /></span>;
}

type FieldName = Exclude<keyof VaultDraft, 'id' | 'kind' | 'ask' | 'bots'>;
interface Field { name: FieldName; label: string; secret?: boolean; placeholder?: string; optional?: boolean; saved?: string }

function fieldsOf(kind: VaultKind, item: VaultView | null): Field[] {
  const note: Field = { name: 'note', label: 'When to use it', optional: true, placeholder: kind === 'card' ? 'For work purchases' : '' };
  if (kind === 'login') return [
    { name: 'site', label: 'Website', placeholder: 'example.com' },
    { name: 'username', label: 'Username or email' },
    { name: 'password', label: 'Password', secret: true, saved: item ? 'Saved. Type to replace it' : undefined },
    { name: 'totp', label: 'Two-factor setup key', secret: true, optional: true, saved: item?.hasTotp ? 'Saved. Type to replace it' : undefined },
    note,
  ];
  if (kind === 'card') return [
    { name: 'number', label: 'Card number', secret: true, saved: item ? `Ends in ${item.last4}. Type to replace it` : undefined },
    { name: 'expiry', label: 'Expiry', placeholder: 'MM/YY' },
    { name: 'cvc', label: 'Security code', secret: true, saved: item ? 'Saved. Type to replace it' : undefined },
    { name: 'name', label: 'Name on card' },
    { name: 'postal', label: 'Postcode', optional: true },
    note,
  ];
  return [
    { name: 'name', label: 'Name' },
    { name: 'email', label: 'Email', optional: true },
    { name: 'phone', label: 'Phone', optional: true },
    { name: 'address', label: 'Address', optional: true },
    note,
  ];
}

/** One item: adding it, or changing it. Saved passwords and numbers are never shown again. */
function ItemForm({ kind, item, bots, onDone, onCancel }: { kind: VaultKind; item: VaultView | null; bots: Project[]; onDone: (res: VaultResult) => void; onCancel: () => void }) {
  const fields = fieldsOf(kind, item);
  const secrets = useRef<Partial<Record<FieldName, HTMLInputElement | null>>>({});
  const [values, setValues] = useState<Partial<Record<FieldName, string>>>(() => ({ site: item?.url, username: item?.username, expiry: item?.expiry, name: item?.name, postal: item?.postal, email: item?.email, phone: item?.phone, address: item?.address, note: item?.note }));
  const [ask, setAsk] = useState(Boolean(item?.ask));
  const [who, setWho] = useState<string[] | null>(item?.bots ?? null);
  const [botQuery, setBotQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);

  const send = async (work: () => Promise<VaultResult> | undefined) => {
    setBusy(true);
    setError('');
    const res = await Promise.resolve(work()).catch((err: Error): VaultResult => ({ ok: false, error: err.message }));
    setBusy(false);
    if (!res) return;
    if (res.ok) onDone(res);
    else setError(res.error);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (who !== null && who.length === 0) {
      setError('Pick at least one bot, or switch back to Every bot.');
      return;
    }
    const typed = Object.fromEntries(Object.entries(secrets.current).map(([k, el]) => [k, el?.value ?? '']));
    void send(() => window.nimbus?.vaultPut({ id: item?.id, kind, ...values, ...typed, ask, bots: who }));
  };
  const flip = (id: string) => {
    setError('');
    setWho((w) => {
      if (w === null) {
        return bots.map((b) => b.id).filter((x) => x !== id);
      }
      return w.includes(id) ? w.filter((x) => x !== id) : [...w, id];
    });
  };
  const allSelected = who === null || (bots.length > 0 && bots.every((b) => who.includes(b.id)));
  const selectedNames = who === null
    ? []
    : bots.filter((b) => who.includes(b.id)).map((b) => b.name);
  const filteredBots = botQuery.trim()
    ? bots.filter((b) => b.name.toLowerCase().includes(botQuery.trim().toLowerCase()))
    : bots;

  return (
    <form onSubmit={save} autoComplete="off" className="space-y-5">
      <button type="button" onClick={onCancel} className="-ml-1 inline-flex items-center gap-1 rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer">
        <ChevronLeft aria-hidden className="h-4 w-4 stroke-[1.75]" /> Vault
      </button>
      <PaneHeader title={item?.title ?? KINDS.find((k) => k.kind === kind)!.edit} hint="" />
      <div className="space-y-4">
        {fields.map((f, i) => (
          <label key={f.name} className="block">
            <span className="mb-1.5 block text-[13px] text-fg-muted">
              {f.label}
              {f.optional && <span className="text-fg-faint"> (optional)</span>}
            </span>
            <input
              className={inputClass}
              type={f.secret ? 'password' : 'text'}
              autoFocus={i === 0 && !item}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={f.saved ?? f.placeholder}
              {...(f.secret ? { ref: (el: HTMLInputElement | null) => void (secrets.current[f.name] = el) } : { value: values[f.name] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues({ ...values, [f.name]: e.target.value }) })}
            />
          </label>
        ))}
      </div>

      {kind === 'login' && (
        <div className="-mx-3.5">
          <SettingRow label="Ask me each time">
            <Switch label="Ask me each time" checked={ask} onChange={setAsk} />
          </SettingRow>
        </div>
      )}
      {kind === 'card' && <p className="text-[13px] text-fg-muted">Bots ask you every time before using a card.</p>}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-fg">Who can use it</span>
          <button
            type="button"
            onClick={() => {
              setError('');
              setWho(allSelected ? [] : null);
            }}
            className="text-[12.5px] text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded px-1 cursor-pointer"
          >
            {allSelected ? 'Clear all' : 'Every bot'}
          </button>
        </div>

        {bots.length > 8 && (
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
            <input
              type="text"
              value={botQuery}
              onChange={(e) => setBotQuery(e.target.value)}
              placeholder="Filter bots…"
              aria-label="Filter bots"
              className={`${inputClass} h-8 pl-8 text-[13px]`}
            />
          </div>
        )}

        <div role="group" aria-label="Allowed bots" className="flex flex-wrap items-end gap-2.5 pt-1.5">
          {filteredBots.map((b) => {
            const selected = who === null || who.includes(b.id);
            return (
              <button
                key={b.id}
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={() => flip(b.id)}
                className={`group flex w-14 flex-col items-center gap-1.5 rounded-xl py-1 transition-[transform,opacity] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selected
                    ? '-translate-y-0.5 opacity-100 hover:-translate-y-1.5'
                    : 'opacity-40 hover:-translate-y-1 hover:opacity-80'
                }`}
              >
                <span
                  className={`inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full transition-shadow duration-150 ${
                    selected ? 'ring-2 ring-fg/85 ring-offset-2 ring-offset-canvas' : ''
                  }`}
                  style={{ backgroundColor: tint(b.accent, selected ? 0.22 : 0.14) }}
                >
                  <BotMascot
                    botId={b.id}
                    accent={b.accent}
                    size={28}
                  />
                </span>
                <span
                  className={`max-w-full truncate text-[11px] leading-tight ${
                    selected ? 'font-medium text-fg' : 'text-fg-muted'
                  }`}
                >
                  {b.name}
                </span>
              </button>
            );
          })}
          {filteredBots.length === 0 && (
            <p className="text-[12.5px] text-fg-muted">No bots match “{botQuery.trim()}”.</p>
          )}
        </div>

        <p className="text-[12px] text-fg-muted">
          {allSelected
            ? 'Every bot'
            : selectedNames.length > 0
              ? `Allowed: ${selectedNames.join(', ')}`
              : 'Select at least one bot, or click Every bot.'}
        </p>
      </div>

      {error && <p role="alert" className="text-[13px] text-danger-text">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy} className={`${controlClass} bg-fg px-4 text-canvas cursor-pointer`}>Save</button>
        <button type="button" onClick={onCancel} className={`${controlClass} text-fg-muted hover:text-fg cursor-pointer`}>Cancel</button>
        {item && (
          <button
            type="button"
            disabled={busy}
            onClick={() => (removing ? void send(() => window.nimbus?.vaultRemove(item.id)) : setRemoving(true))}
            className={`${controlClass} ml-auto text-danger-text cursor-pointer`}
          >
            {removing ? 'Remove for good' : 'Remove'}
          </button>
        )}
      </div>
    </form>
  );
}

/** Settings > Vault: logins, cards and contact details bots can use without seeing the secrets. */
export function VaultPane({ bots }: { bots: Project[] }) {
  const [items, setItems] = useState<VaultView[] | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<VaultKind | 'all'>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ kind: VaultKind; item: VaultView | null } | null>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const take = (res: VaultResult | undefined) => {
    if (!res) return;
    setFailed(!res.ok);
    if (res.ok) setItems(res.items);
    else setMessage(res.error);
  };
  useEffect(() => {
    void window.nimbus?.vaultList?.().then(take).catch(() => take({ ok: false, error: 'Could not open the Vault. Reopen Nimbus and try again.' }));
  }, []);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenu(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key, true);
    };
  }, [menu]);

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setMessage('That file is over 5 MB.');
    const res = await window.nimbus?.vaultImport(await file.text()).catch((): VaultResult & { added?: number; skipped?: number } => ({ ok: false, error: 'Could not read that file. Try again.' }));
    if (!res) return;
    if (!res.ok) return setMessage(res.error);
    setItems(res.items);
    setMessage(`Added ${res.added} ${res.added === 1 ? 'login' : 'logins'}${res.skipped ? `, skipped ${res.skipped}` : ''}. Delete the CSV file now: anyone can read it.`);
  };

  if (editing) {
    return (
      <ItemForm
        key={editing.item?.id ?? editing.kind}
        {...editing}
        bots={bots}
        onCancel={() => setEditing(null)}
        onDone={(res) => {
          setMessage('');
          take(res);
          setEditing(null);
        }}
      />
    );
  }

  const all = items ?? [];
  const q = query.trim().toLowerCase();
  const shown = all.filter((i) => (filter === 'all' || i.kind === filter) && (!q || `${i.title} ${i.detail} ${i.note ?? ''}`.toLowerCase().includes(q)));
  const add = (kind: VaultKind) => {
    setMenu(false);
    setMessage('');
    setEditing({ kind, item: null });
  };
  const choice = 'flex w-full items-center rounded-xl px-3 py-2 text-left text-[13px] text-fg transition-colors hover:bg-hover focus-visible:outline-none focus-visible:bg-hover cursor-pointer';

  return (
    <div className="space-y-5">
      <PaneHeader title="Vault" hint="Bots sign in for you. They never see your passwords.">
        <div ref={menuRef} className="relative">
          <button type="button" disabled={failed && !items} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} className={`${controlClass} inline-flex items-center gap-1.5 bg-fg text-canvas cursor-pointer`}>
            <Plus aria-hidden className="h-3.5 w-3.5 stroke-[2]" /> Add
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-44 rounded-2xl border border-hairline bg-surface p-1.5 shadow-lg">
              {KINDS.map((k) => <button key={k.kind} type="button" role="menuitem" className={choice} onClick={() => add(k.kind)}>{k.add}</button>)}
              <button type="button" role="menuitem" className={choice} onClick={() => { setMenu(false); fileRef.current?.click(); }}>Import from CSV</button>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </PaneHeader>

      {message && <p role={failed ? 'alert' : 'status'} className="text-[13px] text-fg-muted">{message}</p>}

      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
          {[{ kind: 'all' as const, many: 'All' }, ...KINDS].map((k) => (
            <button key={k.kind} type="button" aria-pressed={filter === k.kind} onClick={() => setFilter(k.kind)} className={`rounded-full px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${filter === k.kind ? 'bg-hover font-medium text-fg' : 'text-fg-muted hover:text-fg'}`}>
              {k.many} <span className="tabular-nums text-fg-faint">{k.kind === 'all' ? all.length : all.filter((i) => i.kind === k.kind).length}</span>
            </button>
          ))}
          <div className="ml-auto flex min-w-[140px] flex-1 items-center gap-2 rounded-full bg-hover px-3 py-1.5 focus-within:ring-2 focus-within:ring-accent-tint sm:max-w-[180px]">
            <Search aria-hidden className="h-3.5 w-3.5 shrink-0 stroke-[1.75] text-fg-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Vault" aria-label="Search Vault" className="min-w-0 flex-1 bg-transparent text-[13px] text-fg placeholder:text-fg-muted focus:outline-none" />
          </div>
        </div>
      )}

      {items && all.length === 0 && (
        <div className="pt-4">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" onClick={() => add(k.kind)} className={`${row} text-sm text-fg`}>
              <Plus aria-hidden className="h-4 w-4 stroke-[1.75] text-fg-muted" /> {k.add}
            </button>
          ))}
          <button type="button" onClick={() => fileRef.current?.click()} className={`${row} text-sm text-fg`}>
            <Plus aria-hidden className="h-4 w-4 stroke-[1.75] text-fg-muted" /> Import from your browser or password manager
          </button>
        </div>
      )}
      <div>
        {shown.map((item) => (
          <button key={item.id} type="button" className={row} onClick={() => { setMessage(''); setEditing({ kind: item.kind, item }); }}>
            <Mark item={item} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-fg">{item.title}</span>
              {item.detail && <span className="block truncate text-[13px] text-fg-muted">{item.detail}</span>}
            </span>
            <ChevronRight aria-hidden className="h-4 w-4 shrink-0 stroke-[1.5] text-fg-faint" />
          </button>
        ))}
        {all.length > 0 && !shown.length && <p className="py-3 text-[13px] text-fg-muted">{q ? 'Nothing matches.' : 'Nothing here yet.'}</p>}
      </div>
    </div>
  );
}
