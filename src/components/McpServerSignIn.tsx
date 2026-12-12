import React, { useState } from 'react';
import type { McpServerStatus } from '../types';

/**
 * Sign-in controls for one HTTP MCP server, all inside Nimbus: a browser sign-in, or a pasted token.
 * Shown under a server card when the server refused for lack of a sign-in, or once Nimbus holds one.
 */
export const McpServerSignIn: React.FC<{ server: McpServerStatus; dense?: boolean }> = ({ server, dense = false }) => {
  const [busy, setBusy] = useState<'browser' | 'token' | 'signout' | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const github = /(^|\.)githubcopilot\.com$/i.test((() => { try { return new URL(server.url || '').hostname; } catch { return ''; } })());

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

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => void signIn()} disabled={busy !== null} className={primary}>
          {busy === 'browser' ? 'Waiting for browser…' : 'Sign in'}
        </button>
        <button type="button" onClick={() => setTokenOpen((v) => !v)} disabled={busy !== null} className={button} aria-expanded={tokenOpen}>
          Paste a token
        </button>
      </div>
      {tokenOpen && (
        <form
          className="flex items-center gap-1.5"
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
      {message && <div className={`${text} text-fg-muted`} role="status">{message}</div>}
    </div>
  );
};
