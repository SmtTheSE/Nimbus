import React, { useEffect, useState } from 'react';
import type { McpServerStatus } from '../types';
import { McpServerSetup } from './McpServerSetup';

/** What to tell the person while GitHub's one-click sign-in waits: the code, already on the clipboard. */
export function deviceCodeText(code: string): string {
  return `GitHub opened in your browser. Paste the code ${code} (already copied), then click Authorize. Nimbus finishes by itself.`;
}

/** Shows the newest GitHub sign-in code for any of these servers. */
export function useDeviceCodeMessage(serverIds: string[], onText: (text: string) => void): void {
  const key = serverIds.join('|');
  useEffect(() => {
    const ids = key.split('|');
    return window.nimbus?.onMcpDeviceCode?.((info) => {
      if (ids.includes(info.serverId)) onText(deviceCodeText(info.code));
    });
    // onText is a state setter: stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

const isGithubServer = (url?: string) => {
  try {
    return /(^|\.)githubcopilot\.com$/i.test(new URL(url || '').hostname);
  } catch {
    return false;
  }
};

/** A box to paste a token into for one server; the token is checked before it is kept. */
export const TokenPaste: React.FC<{ server: McpServerStatus; onDone: (error: string | null) => void }> = ({ server, onDone }) => {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!window.nimbus?.setMcpServerToken || !token.trim()) return;
    setBusy(true);
    const res = await window.nimbus.setMcpServerToken(server.id, token).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(false);
    if (res.ok) setToken('');
    onDone(res.ok ? null : res.error || 'The server did not accept that token.');
  };
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input
        type="password"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder={isGithubServer(server.url) ? 'Paste your GitHub token (ghp_… or github_pat_…)' : 'Paste an API key or access token'}
        aria-label={`Token for ${server.name}`}
        autoComplete="off"
        autoFocus
        className="min-w-0 flex-1 rounded-xl border-[0.8px] border-hairline bg-input px-2.5 py-1 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
      />
      <button type="submit" disabled={busy || !token.trim()} className="rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-medium text-fg hover:bg-hover cursor-pointer disabled:opacity-50 disabled:cursor-default">
        {busy ? 'Checking…' : 'Save'}
      </button>
    </form>
  );
};

/**
 * Sign-in controls for one HTTP MCP server, all inside Nimbus: a browser sign-in, or a pasted token.
 * Shown under a server card when the server refused for lack of a sign-in, or once Nimbus holds one.
 */
export const McpServerSignIn: React.FC<{ server: McpServerStatus; dense?: boolean; /** In a list: the app's logo and name. Sign in goes on the same line, the token below the name. */ row?: { logo: React.ReactNode; name: React.ReactNode; menu?: React.ReactNode } }> = ({ server, dense = false, row }) => {
  const [busy, setBusy] = useState<'browser' | 'token' | 'signout' | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  useDeviceCodeMessage([server.id], setMessage);
  const github = /(^|\.)githubcopilot\.com$/i.test((() => { try { return new URL(server.url || '').hostname; } catch { return ''; } })());

  if (server.needsSetup) return <McpServerSetup server={server} />;
  if (server.transport !== 'http' || !server.url) return null;
  if (!server.needsSignIn && !server.signIn) return null;

  const api = window.nimbus;
  const text = dense ? 'text-[10.5px]' : 'text-xs';
  const shape = `rounded-full border px-3 py-1 ${text} font-medium transition cursor-pointer disabled:opacity-50 disabled:cursor-default`;
  const button = `${shape} border-hairline bg-surface text-fg hover:bg-hover`;
  const primary = `${shape} border-accent bg-accent font-semibold text-on-accent hover:opacity-90`;

  const signIn = async () => {
    if (!api?.signInMcpServer) return;
    setBusy('browser');
    setMessage(github ? null : 'Finish signing in in your browser. Nimbus waits up to 5 minutes.');
    const res: { ok: boolean; error?: string; pasteToken?: boolean } = await api.signInMcpServer(server.id).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    // GitHub: its token page opened in the browser; the token comes back here
    if (res.pasteToken) setTokenOpen(true);
    setMessage(res.ok ? null : res.error || 'Sign-in did not finish.');
  };

  const saveToken = async () => {
    if (!api?.setMcpServerToken || !token.trim()) return;
    setBusy('token');
    const res = await api.setMcpServerToken(server.id, token).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(null);
    if (res.ok) {
      setToken('');
      setTokenOpen(false);
      setMessage(null);
    } else {
      setMessage(res.error || 'The server did not accept that token.');
    }
  };

  const signOut = async () => {
    if (!api?.signOutMcpServer) return;
    setBusy('signout');
    await api.signOutMcpServer(server.id).catch(() => {});
    setBusy(null);
    setMessage(null);
  };

  if (server.signIn && !server.needsSignIn) {
    return (
      <div className={`flex items-center justify-between gap-2 ${text} text-fg-muted`}>
        <span>{server.signIn === 'oauth' ? 'Signed in from Nimbus' : 'Using the token you saved in Nimbus'}</span>
        <button type="button" onClick={() => void signOut()} disabled={busy !== null} className="text-fg-muted underline-offset-2 hover:text-fg hover:underline cursor-pointer disabled:opacity-50">
          Sign out
        </button>
      </div>
    );
  }

  const waiting = busy === 'browser' && Boolean(api?.cancelMcpSignIn);
  return (
    <div className="space-y-1.5">
      {row ? (
        <div className="flex items-center gap-3">
          {row.logo}
          <div className="min-w-0 flex-1">
            {row.name}
            <button type="button" onClick={() => setTokenOpen((v) => !v)} disabled={busy !== null} aria-expanded={tokenOpen} className="block rounded text-[12px] leading-snug text-fg-muted transition hover:text-fg cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {busy === 'browser' ? 'Waiting for your browser…' : 'Or paste a token'}
            </button>
          </div>
          {row.menu}
          <button type="button" onClick={() => void (waiting ? api?.cancelMcpSignIn?.(server.id) : signIn())} disabled={busy !== null && !waiting} aria-label={`${waiting ? 'Cancel signing in to' : 'Sign in to'} ${server.name}`} className={`h-8 shrink-0 rounded-full px-4 text-[13px] font-medium transition active:scale-[0.97] cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${waiting ? 'bg-raised text-fg hover:bg-hover' : 'bg-fg text-canvas hover:opacity-90'}`}>
            {waiting ? 'Cancel' : 'Sign in'}
          </button>
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => void signIn()} disabled={busy !== null} className={primary}>
          {busy === 'browser' ? 'Waiting for browser…' : 'Sign in'}
        </button>
        <button type="button" onClick={() => setTokenOpen((v) => !v)} disabled={busy !== null} className={button} aria-expanded={tokenOpen}>
          Paste a token
        </button>
        {busy === 'browser' && api?.cancelMcpSignIn && (
          <button type="button" onClick={() => void api.cancelMcpSignIn?.(server.id)} className={button}>
            Cancel
          </button>
        )}
      </div>
      )}
      {tokenOpen && (
        <form
          className={`flex items-center gap-1.5 ${row ? 'pl-11' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            void saveToken();
          }}
        >
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={github ? 'GitHub token (ghp_… or github_pat_…)' : 'API key or access token'}
            aria-label={`Token for ${server.name}`}
            autoComplete="off"
            className={`min-w-0 flex-1 rounded-xl border-[0.8px] border-hairline bg-input px-2.5 py-1 font-mono ${text} text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint`}
          />
          <button type="submit" disabled={busy !== null || !token.trim()} className={button}>
            {busy === 'token' ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}
      {message && <div className={`${row ? 'pl-11 text-[12px] leading-snug' : text} text-fg-muted`} role="status">{message}</div>}
    </div>
  );
};
