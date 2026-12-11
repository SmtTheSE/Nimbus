import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { secureFormTitle, signInAnswer, signInOutcome, type SignInRequest } from '../../shared/sign-in.ts';
import { useModalRef } from './Modals';
import { SiteMark } from './SourceList';

interface FormInput {
  username?: string;
  password?: string;
  code?: string;
  values?: Record<string, string>;
  save?: boolean;
}
interface Props {
  request: SignInRequest;
  /** Only the latest message's card can still be answered. */
  active: boolean;
  disabled?: boolean;
  /** The message that came after it. */
  reply?: string;
  /** Sends the person's answer as their next message. */
  onAnswer: (text: string) => void;
  /** Opens the page in the browser, to do it there instead. */
  onOpen: () => Promise<void>;
  /** Fills what was typed into the site or the Vault. The bot never sees it. */
  onSubmit: (input: FormInput) => Promise<{ ok: boolean; text: string; form?: 'code' }>;
  onOpenVault: () => void;
}

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const link = `rounded text-[12.5px] text-fg-muted transition-colors hover:text-fg cursor-pointer ${focus}`;

/**
 * A secure form in the chat (shared/sign-in.ts): a login, a new account, a code or private details.
 * A small card with an Open button; the form itself opens in a dialog, and what is typed there never
 * reaches the bot or the chat.
 */
export function SignInCard({ request, active, disabled, reply, onAnswer, onOpen, onSubmit, onOpenVault }: Props) {
  const [open, setOpen] = useState(false);
  const [onPage, setOnPage] = useState(false);
  const outcome = signInOutcome(request, reply);
  const answer = (how: 'done' | 'skip') => {
    setOpen(false);
    onAnswer(signInAnswer(request.site, how, request.form));
  };
  const pill = `shrink-0 rounded-full bg-hover px-3.5 py-1.5 text-[13.5px] font-medium text-fg transition hover:opacity-80 disabled:opacity-45 cursor-pointer disabled:cursor-default ${focus}`;

  return (
    <div data-signin-card="true" className="mt-3 max-w-[440px]">
      <div className="flex items-center gap-3.5 rounded-3xl border border-hairline bg-surface px-5 py-4 animate-nimbus-msg-in">
        <SiteMark site={request.host} size={30} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-fg">{secureFormTitle(request)}</div>
          <div className="truncate text-[12.5px] text-fg-muted">{active ? 'Opens a secure form' : 'Secure form'}</div>
        </div>
        {outcome === 'done' ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-success-text">
            <Check aria-hidden className="h-3.5 w-3.5 stroke-[2]" /> Submitted
          </span>
        ) : !active ? (
          <span className="text-[13px] text-fg-faint">{outcome === 'skip' ? 'Skipped' : 'Closed'}</span>
        ) : onPage ? (
          <button type="button" disabled={disabled} onClick={() => answer('done')} className={pill}>I’m done</button>
        ) : (
          <button type="button" disabled={disabled} onClick={() => setOpen(true)} className={pill}>Open</button>
        )}
      </div>
      {active && (
        <div className="flex gap-4 px-5 pt-2">
          {onPage && <button type="button" disabled={disabled} onClick={() => setOpen(true)} className={link}>Use the form</button>}
          <button type="button" disabled={disabled} onClick={() => answer('skip')} className={link}>Skip</button>
        </div>
      )}
      {active && (
        <FormDialog
          open={open}
          request={request}
          onClose={() => setOpen(false)}
          onSubmit={onSubmit}
          onDone={() => answer('done')}
          onUsePage={async () => {
            await onOpen();
            setOnPage(true);
            setOpen(false);
          }}
          onOpenVault={() => {
            setOpen(false);
            onOpenVault();
          }}
        />
      )}
    </div>
  );
}

function FormDialog({ open, request, onClose, ...rest }: { open: boolean; request: SignInRequest; onClose: () => void } & Pick<Props, 'onSubmit' | 'onOpenVault'> & { onDone: () => void; onUsePage: () => Promise<void> }) {
  const { ref, handleBackdropClick, handleCancel, handleKeyDown } = useModalRef(open, onClose);
  return createPortal(
    <dialog ref={ref} aria-label={secureFormTitle(request)} onCancel={handleCancel} onKeyDown={handleKeyDown} onClick={handleBackdropClick} className="nimbus-dialog overflow-hidden" style={{ maxWidth: 400 }}>
      {open && <FormBody request={request} onClose={onClose} {...rest} />}
    </dialog>,
    document.body,
  );
}

type Field = { name: string; label: string; secret?: boolean; optional?: boolean; code?: boolean };

function FormBody({ request, onClose, onSubmit, onDone, onUsePage, onOpenVault }: { request: SignInRequest; onClose: () => void } & Pick<Props, 'onSubmit' | 'onOpenVault'> & { onDone: () => void; onUsePage: () => Promise<void> }) {
  // A login can turn into asking for its code
  const [form, setForm] = useState(request.form ?? 'login');
  const [save, setSave] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fields: Field[] =
    form === 'code' ? [{ name: 'code', label: 'Code', code: true }]
    : form === 'details' ? (request.fields ?? []).map((label) => ({ name: `f:${label}`, label }))
    : [
        { name: 'username', label: form === 'signup' ? 'Email' : 'Email or username' },
        { name: 'password', label: 'Password', secret: true, optional: form === 'signup' },
      ];

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    // Read from the fields only now, so nothing typed is ever kept in the app's state
    const el = e.currentTarget;
    const data = new FormData(el);
    const text = (name: string) => String(data.get(name) ?? '');
    setBusy(true);
    setError('');
    try {
      const out = await onSubmit(
        form === 'details'
          ? { values: Object.fromEntries((request.fields ?? []).map((l) => [l, text(`f:${l}`)])) }
          : form === 'code'
            ? { code: text('code') }
            : { username: text('username'), password: text('password'), save },
      );
      if (out.ok) return onDone();
      if (out.form) setForm(out.form);
      setError(out.text);
      for (const input of el.querySelectorAll<HTMLInputElement>('[data-secret]')) input.value = '';
    } catch {
      setError('That didn’t work. Try again, or use the page instead.');
    } finally {
      setBusy(false);
    }
  };

  const promise =
    form === 'signup' ? 'Saved to your Vault. Your bot never sees the password.'
    : form === 'details' ? `Filled straight into ${request.host}. Not kept in this chat.`
    : `Never shown to your bot. Filled straight into ${request.host}.`;

  return (
    <form onSubmit={(e) => void submit(e)} autoComplete="off" className="max-h-[88vh] space-y-4 overflow-y-auto p-5 text-fg">
      <div className="flex items-center gap-3">
        <SiteMark site={request.host} size={30} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{secureFormTitle(request)}</div>
          <div className="truncate text-[12.5px] text-fg-muted">{request.host}</div>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className={`-mr-1 self-start rounded-full p-1.5 text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${focus}`}>
          <X size={15} aria-hidden />
        </button>
      </div>

      {fields.map((f, i) => (
        <label key={f.name} className="block">
          <span className="mb-1.5 block text-[13px] text-fg-muted">{f.label}</span>
          <input
            name={f.name}
            type={f.secret ? 'password' : 'text'}
            data-secret={f.secret || f.code ? '' : undefined}
            inputMode={f.code ? 'numeric' : undefined}
            required={!f.optional}
            autoFocus={i === 0}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={busy}
            placeholder={f.optional ? 'Leave empty for a strong one' : undefined}
            className={`w-full rounded-xl border border-hairline bg-input px-3.5 py-2.5 text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none disabled:opacity-60 ${f.code ? 'text-[18px] tracking-[0.2em] tabular-nums' : 'text-[14px]'}`}
          />
        </label>
      ))}

      {error && <p role="alert" className="text-[13px] text-fg">{error}</p>}
      <p className="text-[12.5px] leading-snug text-fg-muted">{promise}</p>

      {form === 'login' && (
        <label className="flex w-fit items-center gap-2 text-[13px] text-fg cursor-pointer">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} disabled={busy} className="accent-[var(--color-accent)]" />
          Save to Vault
        </label>
      )}

      <button type="submit" disabled={busy} className={`w-full rounded-full bg-fg py-2.5 text-[14px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-60 cursor-pointer ${focus}`}>
        {busy ? (form === 'login' ? 'Signing in…' : 'Sending…') : form === 'login' ? 'Sign in' : 'Submit'}
      </button>
      <div className="flex justify-center gap-5">
        {form !== 'signup' && <button type="button" disabled={busy} onClick={() => void onUsePage().catch(() => setError('Could not open the page. Try again.'))} className={link}>Use the page instead</button>}
        {(form === 'login' || form === 'signup') && <button type="button" disabled={busy} onClick={onOpenVault} className={link}>Open Vault</button>}
      </div>
    </form>
  );
}
