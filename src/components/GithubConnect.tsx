import React, { useEffect, useState } from 'react';
import { Check, Github, Loader2 } from 'lucide-react';
import type { McpServerStatus } from '../types';
import { TokenPaste } from './McpServerSignIn';

/** GitHub's token page, filled in for Nimbus (the same one backend/github-token.ts opens). */
const TOKEN_PAGE = 'https://github.com/settings/tokens/new?description=Nimbus&scopes=repo,workflow,read:org,notifications,gist,project,security_events';

export function isGithubServer(server: Pick<McpServerStatus, 'url' | 'transport'>): boolean {
  if (server.transport !== 'http') return false;
  try {
    return new URL(server.url || '').hostname.toLowerCase() === 'api.githubcopilot.com';
  } catch {
    return false;
  }
}

const pill = 'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const quiet = 'rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/**
 * The GitHub account at the top of GitHub's sheet, like a connected account in any app: who is linked,
 * whether bots can use it, and one button to sign in. Sign in is GitHub's device sign-in: the code is
 * shown here (and already copied), GitHub opens, and this updates by itself once Authorize is clicked.
 */
export function GithubConnect({ server }: { server: McpServerStatus }) {
  const api = window.nimbus;
  const [busy, setBusy] = useState<'signin' | 'signout' | null>(null);
  const [code, setCode] = useState<{ code: string; url: string } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(
    () =>
      api?.onMcpDeviceCode?.((info) => {
        if (info.serverId === server.id) setCode({ code: info.code, url: info.url });
      }),
    [api, server.id],
  );

  const connected = server.enabled && server.status === 'connected';
  const expired = Boolean(server.signIn) && server.needsSignIn;
  const who = server.signedInAs?.name;

  const signIn = async () => {
    if (!api?.signInMcpServer) return;
    setBusy('signin');
    setMessage(null);
    setCode(null);
    const res: { ok: boolean; error?: string; pasteToken?: boolean } = await api.signInMcpServer(server.id).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    setCode(null);
    if (res.pasteToken) setPasting(true);
    setMessage(res.ok ? null : res.error || 'Sign-in did not finish.');
  };

  const signOut = async () => {
    if (!api?.signOutMcpServer) return;
    setBusy('signout');
    await api.signOutMcpServer(server.id).catch(() => {});
    setBusy(null);
  };

  // Waiting for Authorize on GitHub: the code, big, already copied
  if (busy === 'signin' && code) {
    return (
      <section aria-label="Sign in to GitHub" className="space-y-3 py-2">
        <p className="text-sm text-fg">On the GitHub page, paste this code and click Authorize.</p>
        <div className="flex items-center gap-3">
          <span className="select-all font-mono text-[26px] font-semibold tracking-[0.12em] text-fg">{code.code}</span>
          <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <Check className="h-3.5 w-3.5 stroke-[2]" aria-hidden /> Copied
          </span>
        </div>
        <p className="flex items-center gap-2 text-xs text-fg-muted" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          Waiting for GitHub. This finishes by itself.
        </p>
        <button type="button" className={quiet} onClick={() => void api?.openExternal?.(code.url)}>
          Open GitHub again
        </button>
      </section>
    );
  }

  return (
    <section aria-label="GitHub account" className="space-y-3 py-2">
      <div className="flex items-center gap-3">
        {connected && server.signedInAs?.avatar ? (
          <img src={server.signedInAs.avatar} alt="" className="h-10 w-10 shrink-0 rounded-full border border-hairline" />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-hover text-fg">
            <Github className="h-5 w-5 stroke-[1.75]" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-fg">{connected ? (who ? `@${who}` : 'GitHub account') : expired ? 'Sign-in expired' : 'Not connected'}</p>
          <p className="flex items-center gap-1.5 truncate text-xs text-fg-muted">
            {connected ? (
              <>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                Connected · {server.toolCount} tools for your bots
              </>
            ) : expired ? (
              'GitHub no longer accepts this sign-in. Sign in again.'
            ) : server.status === 'connecting' ? (
              'Connecting…'
            ) : (
              'Repos, issues, pull requests and Actions for your bots.'
            )}
          </p>
        </div>
        {connected && (
          <button type="button" className={quiet} onClick={() => void signOut()} disabled={busy !== null}>
            {busy === 'signout' ? 'Signing out…' : 'Sign out'}
          </button>
        )}
      </div>

      {!connected && (
        <div className="space-y-2">
          <button type="button" onClick={() => void signIn()} disabled={busy !== null} className={`${pill} w-full bg-fg text-surface hover:opacity-90`}>
            {busy === 'signin' ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Github className="h-4 w-4 stroke-[1.75]" aria-hidden />}
            {busy === 'signin' ? 'Opening GitHub…' : expired ? 'Sign in to GitHub again' : 'Sign in with GitHub'}
          </button>
          {pasting ? (
            <div className="space-y-1.5">
              <p className="text-xs leading-relaxed text-fg-muted">
                On the{' '}
                <button type="button" className="underline underline-offset-2 hover:text-fg cursor-pointer" onClick={() => void api?.openExternal?.(TOKEN_PAGE)}>
                  GitHub token page
                </button>
                , click Generate token at the bottom, copy it and paste it here.
              </p>
              <TokenPaste
                server={server}
                onDone={(error) => {
                  setMessage(error);
                  if (!error) setPasting(false);
                }}
              />
            </div>
          ) : (
            <button type="button" className={`${quiet} block`} onClick={() => setPasting(true)} disabled={busy !== null}>
              Use a token instead
            </button>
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
