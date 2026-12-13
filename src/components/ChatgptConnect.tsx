import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, MessageCircle } from 'lucide-react';
import type { ChatgptAccount } from '../types';

const DOWNLOAD = 'https://chatgpt.com/download';

const action =
  'rounded-full px-3 py-1.5 text-xs font-medium text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer disabled:cursor-default';

/**
 * ChatGPT, as one plain row under Antigravity: the name, one quiet line, one action. The row in use
 * carries a check; the other offers Use, so the two rows are also the switch between them.
 */
export function ChatgptConnect({
  active,
  onUse,
  onStatus,
}: {
  active: boolean;
  onUse: () => void;
  /** Tells the pane whether ChatGPT is ready, so Antigravity's row can offer Use too. */
  onStatus?: (account: ChatgptAccount) => void;
}) {
  const api = window.nimbus;
  const [account, setAccount] = useState<ChatgptAccount | null>(null);
  const [busy, setBusy] = useState<'signin' | 'signout' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The latest callback, without re-checking ChatGPT each time the pane renders
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;
  const show = useCallback((next: ChatgptAccount) => {
    setAccount(next);
    statusRef.current?.(next);
  }, []);

  const refresh = useCallback(async () => {
    show((await api?.chatgptStatus?.().catch(() => null)) ?? { installed: false, signedIn: false });
  }, [api, show]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = async () => {
    if (!api?.chatgptSignIn) return;
    setBusy('signin');
    setError(null);
    const res = await api.chatgptSignIn().catch((err: Error) => ({ ok: false, error: err.message, account: null }));
    setBusy(null);
    if (res.account) show(res.account);
    if (res.ok) onUse();
    else setError(res.error || 'Sign-in did not finish.');
  };

  const signOut = async () => {
    if (!api?.chatgptSignOut) return;
    setBusy('signout');
    const next = await api.chatgptSignOut().catch(() => null);
    setBusy(null);
    if (next) show(next);
  };

  if (!account) return null;
  const line = error
    ? error
    : busy === 'signin'
      ? 'Finish in your browser'
      : account.signedIn
        ? account.email || 'Signed in'
        : account.installed
          ? 'Use your ChatGPT plan'
          : 'Get the ChatGPT app to use your plan';

  return (
    <div className="flex min-h-14 items-center justify-between gap-3 py-2.5" aria-label="ChatGPT">
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-hairline bg-raised text-fg" aria-hidden>
          <MessageCircle className="h-4 w-4 stroke-[1.75]" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-fg">ChatGPT</div>
          <div className="truncate text-xs text-fg-muted" role={error ? 'status' : undefined}>
            {line}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {account.signedIn && active && (
          <>
            <Check className="h-4 w-4 stroke-[2] text-fg" aria-label="In use" />
            <button type="button" className={`${action} text-fg-muted`} onClick={() => void signOut()} disabled={busy !== null}>
              {busy === 'signout' ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        )}
        {account.signedIn && !active && (
          <button type="button" className={action} onClick={onUse}>
            Use
          </button>
        )}
        {!account.signedIn && account.installed && (
          <button type="button" className={action} onClick={() => void signIn()} disabled={busy !== null}>
            {busy === 'signin' ? 'Signing in…' : 'Sign in'}
          </button>
        )}
        {!account.installed && (
          <button type="button" className={action} onClick={() => (void api?.openExternal?.(DOWNLOAD), void refresh())}>
            Get app
          </button>
        )}
      </div>
    </div>
  );
}
