import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Loader2, Plus } from 'lucide-react';
import type { GoogleAccountsStatus, McpServerStatus, Project } from '../types';
import { accountOpenTo, googleKey, serverKey, type AccountBots } from '../../shared/account-access';
import { BotMascot } from './BotAvatar';
import { TokenPaste, useDeviceCodeMessage } from './McpServerSignIn';
import { GithubConnect, isGithubServer } from './GithubConnect';
import { ConnectGuide } from './ConnectGuide';
import { Reveal } from './Reveal';

/**
 * The Accounts part of a connector's sheet in Settings → Connected apps. Google plugins sign in in Nimbus
 * itself (backend/google-accounts.ts), any number of accounts; web apps that sign in in the browser get
 * one copy of the server per account (backend/mcp-auth.ts accountUrl).
 */

const row = 'flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left';
const press = 'transition-colors hover:bg-hover cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';
const link = 'shrink-0 rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

const Name = ({ title, sub, faint }: { title: string; sub?: string; faint?: boolean }) => (
  <span className="min-w-0 flex-1">
    <span className={`block truncate text-sm ${faint ? 'text-fg-muted' : 'text-fg'}`}>{title}</span>
    {sub && <span className="block truncate text-xs text-fg-muted">{sub}</span>}
  </span>
);

const AddRow = ({ text, busy, disabled, onClick }: { text: string; busy?: boolean; disabled?: boolean; onClick: () => void }) => (
  <button type="button" className={`${row} ${press} text-sm text-fg-muted`} onClick={onClick} disabled={disabled}>
    {busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Plus className="h-4 w-4 stroke-[1.75]" aria-hidden />}
    {text}
  </button>
);

/** Which bots each account is for, and a way to change it. */
function useAccountBots() {
  const [access, setAccess] = useState<AccountBots>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void window.nimbus?.accountBots?.().then((a) => live && setAccess(a)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const save = (key: string, botIds: string[] | null) => {
    setFailed(false);
    void window.nimbus?.setAccountBots?.(key, botIds).then(setAccess).catch(() => setFailed(true));
  };
  return { access, save, failed };
}

/** One account: its name and who uses it. Pressing it opens the list of bots. */
function AccountRow({ accountKey, bots, access, save, startOpen = false, title, problem, children }: { accountKey: string; bots: Project[]; access: AccountBots; save: (key: string, botIds: string[] | null) => void; startOpen?: boolean; title: string; problem?: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  const on = bots.filter((b) => accountOpenTo(access, accountKey, b.id));
  const every = !Object.hasOwn(access, accountKey);
  const who = every ? 'Every bot' : on.length === 0 ? 'No bots' : on.length <= 2 ? on.map((b) => b.name).join(', ') : `${on.length} bots`;
  const flip = (id: string) => save(accountKey, on.some((b) => b.id === id) ? on.filter((b) => b.id !== id).map((b) => b.id) : [...on.map((b) => b.id), id]);
  const option = (key: string, checked: boolean, onClick: () => void, content: React.ReactNode) => (
    <button key={key} type="button" role="checkbox" aria-checked={checked} onClick={onClick} className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-fg ${press}`}>
      {content}
      {checked && <Check className="h-4 w-4 shrink-0 stroke-[2]" aria-hidden />}
    </button>
  );
  return (
    <div>
      <button type="button" className={`${row} ${press}`} aria-expanded={open} aria-label={`Bots that can use ${title}: ${who}`} onClick={() => setOpen((v) => !v)}>
        <Name title={title} sub={problem || who} />
        {!every && on.length > 0 && (
          <span className="flex shrink-0 -space-x-1">
            {on.slice(0, 4).map((b) => (
              <BotMascot key={b.id} botId={b.id} accent={b.accent} size={26} />
            ))}
          </span>
        )}
        <ChevronDown className={`h-4 w-4 shrink-0 text-fg-faint transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      <Reveal open={open} role="group" aria-label={`Bots that can use ${title}`} className="pb-4 pt-1">
          {option('every', every, () => save(accountKey, every ? [] : null), <span className="flex-1">Every bot</span>)}
          {bots.map((b) =>
            option(
              b.id,
              on.includes(b),
              () => flip(b.id),
              <>
                <BotMascot botId={b.id} accent={b.accent} size={32} />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
              </>,
            ),
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 pt-3">{children}</div>
      </Reveal>
    </div>
  );
}

function Frame({ children, message }: { children: React.ReactNode; message: string | null }) {
  return (
    <section aria-label="Accounts" className="-mx-3">
      {children}
      {message && (
        <p className="px-3 pt-2 text-xs leading-relaxed text-fg-muted" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

/** Accounts of one Google plugin (gmail, gdrive…), signed in in Nimbus. */
export function GoogleAppAccounts({ appId, label, bots }: { appId: string; label: string; bots: Project[] }) {
  const api = window.nimbus;
  const { access, save, failed } = useAccountBots();
  const [added, setAdded] = useState<string | null>(null);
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
    setMessage(`Finish signing in to ${label} in your browser.`);
    const res = await api.googleSignIn({ apps: [appId], ...(email ? { email } : {}) }).catch((err: Error) => ({ ok: false as const, error: err.message, status }));
    setBusy(null);
    setStatus(res.status);
    if (res.ok) setAdded(res.email);
    setMessage(res.ok ? null : res.error);
  };

  const remove = async (email: string) => {
    setBusy(email);
    const next = await api.googleRemove(email).catch(() => status);
    setBusy(null);
    setConfirm(null);
    setStatus(next);
    setMessage(`${email} was removed.`);
  };

  const startOver = async () => {
    setBusy('start-over');
    const next = await api.googleStartOver?.().catch(() => status);
    setBusy(null);
    setConfirm(null);
    if (next) setStatus(next);
    setMessage(next?.locked ? 'That did not work. Quit and reopen Nimbus, then try again.' : 'Sign in again to use your Google accounts.');
  };

  // Saved accounts the keychain will not open are never shown as "no accounts"
  if (status.locked) {
    return (
      <Frame message={message}>
        <p className="px-3 pb-2 text-sm leading-relaxed text-fg">Your saved Google accounts are locked by this computer’s keychain.</p>
        <p className="px-3 pb-3 text-xs leading-relaxed text-fg-muted">Quit and reopen Nimbus, and choose Always Allow if your computer asks. Or start over and sign in again; nothing is deleted.</p>
        <div className="flex items-center gap-5 px-3 pb-1">
          <button type="button" className={`${link} text-fg`} onClick={() => void startOver()} disabled={busy !== null}>
            {busy === 'start-over' ? 'Starting over…' : 'Start over'}
          </button>
        </div>
      </Frame>
    );
  }

  return (
    <Frame message={failed ? 'Could not save that. Try again.' : message || (app.ready ? null : `Add ${label} first, then sign in.`)}>
      {using.map((a) => (
        <AccountRow key={a.email} accountKey={googleKey(a.email)} bots={bots} access={access} save={save} startOpen={added === a.email} title={a.email}>
          {confirm === a.email ? (
            <>
              <span className="text-[13px] text-fg">Remove from every Google app?</span>
              <button type="button" className={`${link} text-danger-text`} onClick={() => void remove(a.email)} disabled={busy !== null}>
                {busy === a.email ? 'Removing…' : 'Remove'}
              </button>
              <button type="button" className={link} onClick={() => setConfirm(null)} disabled={busy !== null}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" className={link} onClick={() => setConfirm(a.email)} disabled={busy !== null}>
              Remove account
            </button>
          )}
        </AccountRow>
      ))}
      {others.map((a) => (
        <button key={a.email} type="button" className={`${row} ${press}`} onClick={() => void signIn(a.email)} disabled={busy !== null || !app.ready}>
          <Name title={a.email} sub={busy === a.email ? 'Waiting for your browser…' : `Use for ${label}`} faint />
        </button>
      ))}
      <AddRow text={busy === 'new' ? 'Waiting for your browser…' : 'Add account'} busy={busy === 'new'} disabled={busy !== null || !app.ready} onClick={() => void signIn()} />
    </Frame>
  );
}

/** Accounts of one web app (Figma, Notion…): the server and its extra-account copies. */
export function WebAppAccounts({ server, servers, bots }: { server: McpServerStatus; servers: McpServerStatus[]; bots: Project[] }) {
  const api = window.nimbus;
  const { access, save, failed } = useAccountBots();
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pasteFor, setPasteFor] = useState<string | null>(null);
  const family = servers.filter((s) => s.transport === 'http' && s.url === server.url);
  useDeviceCodeMessage(family.map((s) => s.id), setMessage);
  if (server.transport !== 'http' || !server.url || server.builtin) return null;
  const signedInSomewhere = family.some((s) => s.signIn === 'oauth');

  const add = async () => {
    if (!api?.addMcpAccount || !name.trim()) return;
    setBusy('add');
    setMessage(`Sign in as your ${name.trim()} account in your browser. Nimbus waits up to 5 minutes.`);
    const res = await api.addMcpAccount(server.id, name).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    if (res.ok) {
      setAdded(('serverId' in res && res.serverId) || null);
      setName('');
      setAdding(false);
      setMessage(null);
    } else setMessage(res.error || 'Sign-in did not finish.');
  };

  const signIn = async (s: McpServerStatus) => {
    setBusy(s.id);
    setMessage('Finish signing in in your browser. Nimbus waits up to 5 minutes.');
    const res: { ok: boolean; error?: string; pasteToken?: boolean } | undefined = await api?.signInMcpServer?.(s.id).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    // GitHub without one-click sign-in: its token page opened, and the token is pasted here
    setPasteFor(res?.pasteToken ? s.id : null);
    setMessage(res?.ok ? null : res?.error || 'Sign-in did not finish.');
  };

  const signOut = async (s: McpServerStatus) => {
    setBusy(s.id);
    if (s.account) await api?.removeMcpServer?.(s.id).catch(() => {});
    else await api?.signOutMcpServer?.(s.id).catch(() => {});
    setBusy(null);
  };

  const github = isGithubServer(server);
  const main = family.find((s) => !s.account) || server;

  // The app's own server is down or broken: its reason is shown on the sheet, and signing in would not help
  if (!github && main.status === 'error' && !main.needsSignIn && !main.signIn) return null;

  // Nothing connected yet: the guided connect flow instead of an empty account list
  if (!github && !family.some((s) => s.signIn && !s.needsSignIn) && !(main.status === 'connected' && !main.needsSignIn)) {
    return <ConnectGuide key={main.id} server={main} />;
  }

  return (
    <Frame message={failed ? 'Could not save that. Try again.' : message}>
      {/* GitHub: its account at the top, signed in and out there */}
      {github && (
        <div className="px-3">
          <GithubConnect server={main} />
        </div>
      )}
      {family.map((s) => {
        const signedIn = Boolean(s.signIn) && !s.needsSignIn;
        const ghMain = github && s.id === main.id;
        // GitHub's own account: who can use it, once it is connected
        if (ghMain && s.status !== 'connected') return null;
        return (
          <AccountRow
            key={s.id}
            accountKey={serverKey(s.id)}
            bots={bots}
            access={access}
            save={save}
            startOpen={added === s.id}
            title={ghMain ? 'Bots that use this account' : s.account || 'Main account'}
            problem={signedIn || ghMain ? undefined : 'Needs a sign-in'}
          >
            {!signedIn && !ghMain && (
              <button type="button" className={`${link} text-fg`} onClick={() => void signIn(s)} disabled={busy !== null}>
                {busy === s.id ? 'Waiting for your browser…' : 'Sign in'}
              </button>
            )}
            {busy === s.id && api?.cancelMcpSignIn && (
              <button type="button" className={link} onClick={() => void api.cancelMcpSignIn?.(s.id)}>
                Cancel
              </button>
            )}
            {!signedIn && !ghMain && pasteFor !== s.id && (
              <button type="button" className={link} onClick={() => setPasteFor(s.id)} disabled={busy !== null}>
                Paste a token
              </button>
            )}
            {!signedIn && !ghMain && pasteFor === s.id && (
              <TokenPaste
                server={s}
                onDone={(error) => {
                  setMessage(error);
                  if (!error) setPasteFor(null);
                }}
              />
            )}
            {(s.signIn || s.account) && !ghMain && (
              <button type="button" className={link} onClick={() => void signOut(s)} disabled={busy !== null}>
                {s.account ? 'Remove account' : 'Sign out'}
              </button>
            )}
          </AccountRow>
        );
      })}
      {adding ? (
        <form
          className={row}
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name it, e.g. work"
            aria-label={`Name for another ${server.name} account`}
            maxLength={60}
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-faint focus:outline-none"
          />
          <button type="submit" className={`${link} text-fg`} disabled={busy !== null || !name.trim()}>
            {busy === 'add' ? 'Waiting for your browser…' : 'Sign in'}
          </button>
          <button type="button" className={link} onClick={() => setAdding(false)} disabled={busy !== null}>
            Cancel
          </button>
        </form>
      ) : (
        signedInSomewhere && <AddRow text="Add account" disabled={busy !== null} onClick={() => setAdding(true)} />
      )}
    </Frame>
  );
}
