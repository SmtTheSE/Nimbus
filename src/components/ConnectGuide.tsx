import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Loader2 } from 'lucide-react';
import type { McpServerStatus } from '../types';
import { connectGuide, tokenHint } from '../../shared/connect-guides';
import { useDeviceCodeMessage } from './McpServerSignIn';

/**
 * Connecting a web app that is not signed in yet, as a short guided flow inside its sheet: one button
 * for the browser sign-in, and when the app refuses that or the person prefers a token, numbered steps
 * that open the right settings page, say what to click and check the pasted token before keeping it.
 */

const pill = 'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97]';
const quiet = 'rounded-md text-[13px] text-fg-muted transition-colors hover:text-fg cursor-pointer disabled:opacity-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const rise = (i: number): React.CSSProperties => ({ animationDelay: `${i * 45}ms` });

type Mode = 'start' | 'waiting' | 'token' | 'done';

const Step = ({ n, i, children }: { n: number; i: number; children: React.ReactNode }) => (
  <li className="animate-nimbus-msg-in flex gap-3" style={rise(i)}>
    <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center rounded-full bg-hover text-[11px] font-semibold tabular-nums text-fg-muted" aria-hidden>
      {n}
    </span>
    <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-fg">{children}</div>
  </li>
);

export function ConnectGuide({ server }: { server: McpServerStatus }) {
  const api = window.nimbus;
  const guide = connectGuide(server.url);
  const [mode, setMode] = useState<Mode>(guide.browser ? 'start' : 'token');
  const [why, setWhy] = useState<string | null>(guide.browser ? null : guide.why ?? null);
  const [message, setMessage] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [checking, setChecking] = useState(false);
  const [altOpen, setAltOpen] = useState(false);
  const [trying, setTrying] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useDeviceCodeMessage([server.id], setMessage);

  useEffect(() => {
    if (mode === 'token') input.current?.focus({ preventScroll: true });
  }, [mode]);

  const signIn = async () => {
    if (!api?.signInMcpServer) return;
    // Apps without a browser sign-in (Figma) keep their steps on screen while Nimbus looks again
    if (guide.browser) setMode('waiting');
    else setTrying(true);
    setMessage(null);
    const res: { ok: boolean; error?: string; pasteToken?: boolean } = await api.signInMcpServer(server.id).catch((err: Error) => ({ ok: false, error: err.message }));
    setTrying(false);
    if (res.ok) return setMode('done');
    if (res.pasteToken) {
      // The app refused the browser sign-in: its reason once, then the token steps
      setWhy(guide.why ?? res.error ?? null);
      setMode('token');
      if (!guide.browser && guide.alt) setMessage(`${server.name} isn't open with its desktop server on yet. Paste a token, or try again once it is.`);
      return;
    }
    setMode(guide.browser ? 'start' : 'token');
    setMessage(res.error || 'Sign-in did not finish. Try again.');
  };

  const cancel = () => void api?.cancelMcpSignIn?.(server.id);

  const save = async () => {
    if (!api?.setMcpServerToken || !token.trim()) return;
    setChecking(true);
    setMessage(null);
    const res = await api.setMcpServerToken(server.id, token).catch((err: Error) => ({ ok: false, error: err.message }));
    setChecking(false);
    if (res.ok) {
      setToken('');
      setMode('done');
    } else setMessage(res.error || `${server.name} did not accept that token.`);
  };

  if (mode === 'done') {
    return (
      <div className="animate-nimbus-msg-in flex items-center gap-3 py-3" role="status">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-success text-white">
          <Check className="h-4 w-4 stroke-[2.5]" aria-hidden />
        </span>
        <span className="text-sm text-fg">{server.name} is connected. Your bots can use it now.</span>
      </div>
    );
  }

  if (mode === 'start' || mode === 'waiting') {
    const waiting = mode === 'waiting';
    return (
      <section aria-label={`Connect ${server.name}`} className="space-y-3 py-2">
        <p className="text-[13px] leading-relaxed text-fg-muted">{guide.gives}</p>
        <button type="button" onClick={() => void signIn()} disabled={waiting} className={`${pill} w-full bg-fg text-surface hover:opacity-90`}>
          {waiting && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
          {waiting ? 'Waiting for your browser…' : `Continue with ${server.name}`}
        </button>
        {waiting && (
          <p className="animate-nimbus-msg-in text-center text-xs text-fg-muted" role="status">
            Sign in on the page that opened. Nimbus finishes by itself.{' '}
            <button type="button" className="rounded-md text-fg underline-offset-2 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={cancel}>
              Cancel
            </button>
          </p>
        )}
        {message && <p className="text-xs leading-relaxed text-fg-muted" role="status">{message}</p>}
        {guide.token && (
          <button type="button" className={`${quiet} block`} onClick={() => setMode('token')}>
            Use a token instead
          </button>
        )}
      </section>
    );
  }

  const steps = guide.token?.steps ?? [];
  const hint = guide.token ? tokenHint(guide, token, server.name) : '';
  const page = guide.token?.page;
  let n = 0;
  return (
    <section aria-label={`Connect ${server.name} with a token`} className="space-y-4 py-2">
      {why && <p className="animate-nimbus-msg-in text-[13px] leading-relaxed text-fg-muted">{why}</p>}
      <ol className="space-y-3">
        {page && (
          <Step n={++n} i={n}>
            <button type="button" className="inline-flex items-center gap-1 font-medium text-fg underline-offset-2 hover:underline cursor-pointer" onClick={() => void api?.openExternal?.(page)}>
              Open {server.name} settings
              <ArrowUpRight className="h-3.5 w-3.5 stroke-[2]" aria-hidden />
            </button>
          </Step>
        )}
        {steps.map((s) => (
          <Step key={s} n={++n} i={n}>
            {s}
          </Step>
        ))}
        <Step n={++n} i={n}>
          <span className="block">Paste it here.</span>
          <form
            className="mt-2 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input
              ref={input}
              type="password"
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setMessage(null);
              }}
              placeholder={guide.token?.prefix ? `${guide.token.prefix}…` : `Your ${guide.token?.noun ?? 'token'}`}
              aria-label={`${server.name} ${guide.token?.noun ?? 'token'}`}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-full border-[0.8px] border-hairline bg-input px-3.5 py-2 font-mono text-xs text-fg transition-[border-color,box-shadow] focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
            <button type="submit" disabled={checking || !token.trim()} className={`${pill} bg-fg text-surface hover:opacity-90`}>
              {checking && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />}
              {checking ? 'Checking' : 'Connect'}
            </button>
          </form>
          {(message || hint) && (
            <p className={`mt-1.5 text-xs leading-relaxed ${message ? 'text-danger-text' : 'text-warning-text'}`} role="status">
              {message || hint}
            </p>
          )}
          <p className="mt-1.5 text-xs text-fg-faint">Kept on this computer only and checked with {server.name} before it is saved.</p>
        </Step>
      </ol>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {guide.browser && (
          <button type="button" className={quiet} onClick={() => void signIn()}>
            Sign in with the browser instead
          </button>
        )}
        {guide.alt && (
          <button type="button" className={quiet} onClick={() => setAltOpen((v) => !v)} aria-expanded={altOpen}>
            {guide.alt.label}
          </button>
        )}
      </div>
      {guide.alt && altOpen && (
        <div className="animate-nimbus-msg-in space-y-2 rounded-2xl bg-hover/60 px-4 py-3">
          <p className="text-xs leading-relaxed text-fg-muted">{guide.alt.hint}</p>
          <button type="button" className={`${pill} border border-hairline bg-surface px-3 py-1.5 text-xs text-fg hover:bg-hover`} onClick={() => void signIn()} disabled={trying}>
            {trying && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />}
            {trying ? 'Looking for it' : 'Try again'}
          </button>
        </div>
      )}
    </section>
  );
}
