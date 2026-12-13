import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, MessageCircle } from 'lucide-react';

import type { ChatgptAccount } from '../types';

const pill = 'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const quiet = 'rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

const DOWNLOAD = 'https://chatgpt.com/download';

const planName = (plan?: string): string => (plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : '');

/**
 * The ChatGPT account, like a connected account in any app: sign in once with ChatGPT in the
 * browser, and bots can run on the user's own ChatGPT plan. The ChatGPT app never has to be open.
 */
export function ChatgptConnect({ active, onUse }: { active: boolean; onUse: () => void }) {
  const api = window.nimbus;
  const [account, setAccount] = useState<ChatgptAccount | null>(null);
  const [busy, setBusy] = useState<'signin' | 'signout' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await api?.chatgptStatus?.().catch(() => null);
    setAccount(next ?? { installed: false, signedIn: false });
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = async () => {
    if (!api?.chatgptSignIn) return;
    setBusy('signin');
    setMessage(null);
    const res = await api.chatgptSignIn().catch((err: Error) => ({ ok: false, error: err.message, account: null }));
    setBusy(null);
    if (res.account) setAccount(res.account);
    if (res.ok) onUse();
    else setMessage(res.error || 'Sign-in did not finish.');
  };

  const signOut = async () => {
    if (!api?.chatgptSignOut) return;
    setBusy('signout');
    const next = await api.chatgptSignOut().catch(() => null);
    setBusy(null);
    if (next) setAccount(next);
  };

  if (!account) return null;
  const who = account.email || (account.apiKey ? 'OpenAI key' : 'ChatGPT account');
  const plan = planName(account.plan);

  return (
    <section aria-label="ChatGPT account" className="space-y-3 py-2">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-hover text-fg">
          {account.signedIn && account.email ? (
            <span className="text-sm font-semibold uppercase">{account.email.charAt(0)}</span>
          ) : (
            <MessageCircle className="h-5 w-5 stroke-[1.75]" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-sm font-medium text-fg">
            <span className="truncate">{account.signedIn ? who : 'ChatGPT'}</span>
            {account.signedIn && plan && <span className="shrink-0 rounded-full bg-hover px-2 py-0.5 text-[11px] font-medium text-fg-muted">{plan}</span>}
          </p>
          <p className="flex items-center gap-1.5 truncate text-xs text-fg-muted">
            {account.signedIn ? (
              active ? (
                <>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                  Your bots run on ChatGPT · Auto picks the model
                </>
              ) : (
                'Signed in. Your bots can run on your ChatGPT plan.'
              )
            ) : busy === 'signin' ? (
              'Finish signing in in your browser. This updates by itself.'
            ) : account.installed ? (
              'Use your ChatGPT plan for your bots. The app does not need to be open.'
            ) : (
              'Get the ChatGPT app to use your ChatGPT plan here.'
            )}
          </p>
        </div>
        {account.signedIn && !active && (
          <button type="button" onClick={onUse} className={`${pill} bg-fg text-surface hover:opacity-90`}>
            Use ChatGPT
          </button>
        )}
        {account.signedIn && active && (
          <button type="button" className={quiet} onClick={() => void signOut()} disabled={busy !== null}>
            {busy === 'signout' ? 'Signing out…' : 'Sign out'}
          </button>
        )}
      </div>

      {!account.signedIn && (
        <div className="space-y-2">
          {account.installed ? (
            <button type="button" onClick={() => void signIn()} disabled={busy !== null} className={`${pill} w-full bg-fg text-surface hover:opacity-90`}>
              {busy === 'signin' && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
              {busy === 'signin' ? 'Waiting for ChatGPT…' : 'Sign in with ChatGPT'}
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void api?.openExternal?.(DOWNLOAD)} className={`${pill} flex-1 bg-fg text-surface hover:opacity-90`}>
                Get the ChatGPT app
              </button>
              <button type="button" className={quiet} onClick={() => void refresh()}>
                Check again
              </button>
            </div>
          )}
        </div>
      )}
      {message && (
        <p className="text-xs leading-relaxed text-fg-muted" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
