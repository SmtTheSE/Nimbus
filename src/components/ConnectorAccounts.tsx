import React, { useEffect, useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import type { GoogleAccountsStatus, McpServerStatus } from '../types';

/**
 * The Accounts part of a connector's sheet in Settings → Connected apps. Google plugins sign in in Nimbus
 * itself (backend/google-accounts.ts), any number of accounts; web apps that sign in in the browser get
 * one copy of the server per account (backend/mcp-auth.ts accountUrl).
 */

const btn =
  'inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-medium text-fg transition hover:bg-hover cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const primary =
  'inline-flex items-center gap-1 rounded-full border border-accent bg-accent px-3 py-1 text-xs font-semibold text-on-accent transition hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const quiet = 'text-xs text-fg-muted underline-offset-2 transition hover:text-fg hover:underline cursor-pointer disabled:opacity-50';

function Row({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-[44px] items-center gap-3 px-3.5 py-2">
      <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-hover text-[11px] font-semibold uppercase text-fg">
        {title.replace(/^[^a-z0-9]+/i, '')[0] || '?'}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-fg">{title}</div>
        {sub && <div className="truncate text-[11.5px] text-fg-muted">{sub}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

const Signed = ({ text = 'Signed in' }: { text?: string }) => (
  <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-success-text">
    <Check className="h-3.5 w-3.5 stroke-[2]" aria-hidden />
    {text}
  </span>
);

function Frame({ hint, children, footer, message }: { hint: string; children: React.ReactNode; footer: React.ReactNode; message: string | null }) {
  return (
    <section aria-label="Accounts" className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-fg-faint">Accounts</h3>
      </div>
      <div className="divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-raised">
        {children}
        <div className="px-3.5 py-2.5">{footer}</div>
      </div>
      <p className="text-[11.5px] leading-relaxed text-fg-faint">{hint}</p>
      {message && (
        <p className="text-xs text-fg-muted" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

/** Accounts of one Google plugin (gmail, gdrive…), signed in in Nimbus. */
export function GoogleAppAccounts({ appId, label }: { appId: string; label: string }) {
  const api = window.nimbus;
  const [status, setStatus] = useState<GoogleAccountsStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api?.googleAccounts?.().then((s) => live && setStatus(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, [api]);

  if (!api?.googleAccounts || !status) return null;
  const app = status.apps.find((a) => a.id === appId);
  if (!app) return null;
  const using = status.accounts.filter((a) => a.apps.includes(appId));
  const others = status.accounts.filter((a) => !a.apps.includes(appId));

  const signIn = async (email?: string) => {
    setBusy(email || 'new');
    setMessage(`Finish signing in to ${label} in your browser. Nimbus waits up to 5 minutes.`);
    const res = await api.googleSignIn({ apps: [appId], ...(email ? { email } : {}) }).catch((err: Error) => ({ ok: false as const, error: err.message, status }));
    setBusy(null);
    setStatus(res.status);
    setMessage(res.ok ? `${res.email} can now use ${label}.` : res.error);
  };

  const remove = async (email: string) => {
    setBusy(email);
    const next = await api.googleRemove(email).catch(() => status);
    setBusy(null);
    setConfirm(null);
    setStatus(next);
    setMessage(`${email} was removed from Nimbus and its access was revoked at Google.`);
  };

  return (
    <Frame
      hint={`Every bot can read with these accounts; sending, sharing or changing anything asks you first. Google's sign-in opens in your browser, and the tokens stay on this computer, locked with your system keychain.`}
      message={message}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={using.length ? btn : primary} onClick={() => void signIn()} disabled={busy !== null || !app.ready}>
            {busy === 'new' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plus className="h-3.5 w-3.5 stroke-[2]" aria-hidden />}
            {busy === 'new' ? 'Waiting for browser…' : using.length ? 'Add another account' : 'Add account'}
          </button>
          {!app.ready && <span className="text-[11.5px] text-fg-muted">Open {label} once in Antigravity so its tool is downloaded.</span>}
        </div>
      }
    >
      {using.length === 0 && others.length === 0 && <div className="px-3.5 py-3 text-xs text-fg-muted">No account yet. Add one, then add more any time.</div>}
      {using.map((a) => (
        <Row key={a.email} title={a.email} sub={a.apps.length > 1 ? `Also ${a.apps.filter((x) => x !== appId).map((x) => status.apps.find((s) => s.id === x)?.label || x).join(', ')}` : undefined}>
          {confirm === a.email ? (
            <>
              <span className="text-[11.5px] text-fg-muted">Remove from every Google app?</span>
              <button type="button" className={btn} onClick={() => setConfirm(null)} disabled={busy !== null}>
                Keep
              </button>
              <button type="button" className={primary} onClick={() => void remove(a.email)} disabled={busy !== null}>
                {busy === a.email ? 'Removing…' : 'Remove'}
              </button>
            </>
          ) : (
            <>
              <Signed />
              <button type="button" className={quiet} onClick={() => setConfirm(a.email)} disabled={busy !== null}>
                Remove
              </button>
            </>
          )}
        </Row>
      ))}
      {others.map((a) => (
        <Row key={a.email} title={a.email} sub={`In Nimbus, not yet for ${label}`}>
          <button type="button" className={btn} onClick={() => void signIn(a.email)} disabled={busy !== null || !app.ready}>
            {busy === a.email ? 'Waiting for browser…' : `Use for ${label}`}
          </button>
        </Row>
      ))}
    </Frame>
  );
}

/** Accounts of one web app (Figma, Notion…): the server and its extra-account copies. */
export function WebAppAccounts({ server, servers }: { server: McpServerStatus; servers: McpServerStatus[] }) {
  const api = window.nimbus;
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (server.transport !== 'http' || !server.url || server.builtin) return null;
  const family = servers.filter((s) => s.transport === 'http' && s.url === server.url);
  const signedInSomewhere = family.some((s) => s.signIn === 'oauth');

  const add = async () => {
    if (!api?.addMcpAccount || !name.trim()) return;
    setBusy('add');
    setMessage(`Sign in as your ${name.trim()} account in your browser. Nimbus waits up to 5 minutes.`);
    const res = await api.addMcpAccount(server.id, name).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    if (res.ok) {
      setName('');
      setAdding(false);
      setMessage(null);
    } else setMessage(res.error || 'Sign-in did not finish.');
  };

  const signIn = async (s: McpServerStatus) => {
    setBusy(s.id);
    setMessage('Finish signing in in your browser. Nimbus waits up to 5 minutes.');
    const res = await api?.signInMcpServer?.(s.id).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    setMessage(res?.ok ? null : res?.error || 'Sign-in did not finish.');
  };

  const signOut = async (s: McpServerStatus) => {
    setBusy(s.id);
    if (s.account) await api?.removeMcpServer?.(s.id).catch(() => {});
    else await api?.signOutMcpServer?.(s.id).catch(() => {});
    setBusy(null);
  };

  return (
    <Frame
      hint="Each account keeps its own sign-in. Bots see every account's tools, named with the account, so you can say which one to use."
      message={message}
      footer={
        adding ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name this account, e.g. work"
              aria-label={`Name for another ${server.name} account`}
              maxLength={60}
              autoFocus
              className="min-w-0 flex-1 rounded-xl border-[0.8px] border-hairline bg-input px-2.5 py-1 text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
            />
            <button type="submit" className={primary} disabled={busy !== null || !name.trim()}>
              {busy === 'add' ? 'Waiting for browser…' : 'Sign in'}
            </button>
            <button type="button" className={btn} onClick={() => setAdding(false)} disabled={busy !== null}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className={btn} onClick={() => setAdding(true)} disabled={busy !== null || !signedInSomewhere} title={signedInSomewhere ? undefined : 'Sign in to the first account first'}>
            <Plus className="h-3.5 w-3.5 stroke-[2]" aria-hidden />
            Add another account
          </button>
        )
      }
    >
      {family.map((s) => (
        <Row key={s.id} title={s.account || 'Main account'} sub={s.signIn === 'token' ? 'Using a token you saved' : s.needsSignIn || !s.signIn ? 'Needs a sign-in' : undefined}>
          {s.signIn && !s.needsSignIn ? <Signed /> : (
            <button type="button" className={primary} onClick={() => void signIn(s)} disabled={busy !== null}>
              {busy === s.id ? 'Waiting for browser…' : 'Sign in'}
            </button>
          )}
          {(s.signIn || s.account) && (
            <button type="button" className={quiet} onClick={() => void signOut(s)} disabled={busy !== null}>
              {s.account ? 'Remove' : 'Sign out'}
            </button>
          )}
        </Row>
      ))}
    </Frame>
  );
}
