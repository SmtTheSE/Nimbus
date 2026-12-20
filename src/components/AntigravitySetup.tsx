import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Download, ExternalLink, Loader2, LogIn, RefreshCw } from 'lucide-react';
import type { AntigravityStatus } from '../types';

const INSTALL_GUIDE = 'https://antigravity.google/docs/cli/install';
const POLL_MS = 4000;

type Busy = 'install' | 'sign-in' | 'start' | 'check' | null;
type Stage = 'checking' | 'engine' | 'sign-in' | 'start' | 'ready';

function stageOf(status: AntigravityStatus | null): Stage {
  if (!status) return 'checking';
  if (status.conversationServiceReady) return 'ready';
  if (!status.agyInstalled && !status.agyPath) return 'engine';
  return status.signedOut ? 'sign-in' : 'start';
}

const primary =
  'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-60 cursor-pointer disabled:cursor-default';
const link = 'rounded font-medium text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer';

/**
 * Gets Antigravity working, one thing at a time: its engine, the Google sign-in, then a check that it
 * answers. Says plainly what is missing and why, with one button for it. Used by setup and Settings.
 */
export const AntigravitySetup: React.FC<{
  status: AntigravityStatus | null;
  onRefresh: () => Promise<void>;
  /** Only the step that is next, big and centred (the welcome). Settings shows the whole list. */
  single?: boolean;
}> = ({ status, onRefresh, single = false }) => {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);
  const [progress, setProgress] = useState<{ phase: 'downloading' | 'checking'; percent: number | null } | null>(null);
  const stage = stageOf(status);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => window.nimbus?.onEngineInstallProgress?.(setProgress), []);

  // Notices by itself when something was finished elsewhere (the browser, Antigravity, a terminal)
  useEffect(() => {
    if (stage === 'ready') return;
    let asking = false;
    const ask = () => {
      if (asking || document.hidden) return;
      asking = true;
      void refreshRef.current().catch(() => {}).finally(() => { asking = false; });
    };
    ask();
    const id = window.setInterval(ask, POLL_MS);
    window.addEventListener('focus', ask);
    return () => { window.clearInterval(id); window.removeEventListener('focus', ask); };
  }, [stage]);

  useEffect(() => { setError(''); }, [stage]);

  const act = async (kind: Exclude<Busy, null>, work: () => Promise<string>) => {
    if (busy) return;
    setBusy(kind); setError(''); setProgress(null);
    let problem = '';
    try { problem = await work(); } catch { problem = 'Something went wrong. Try again.'; }
    await onRefresh().catch(() => {});
    setBusy(null); setError(problem);
  };
  const install = () => act('install', async () => {
    const res = await window.nimbus?.installAntigravityEngine?.();
    return res?.ok ? '' : res?.error || 'Restart Nimbus to finish updating, then try again.';
  });
  const signIn = () => act('sign-in', async () => {
    const res = await window.nimbus?.launchAntigravity();
    return res?.ok ? '' : 'The sign-in did not finish. Try again, and complete it in the browser window that opens.';
  });
  const start = () => act('start', async () => {
    const res = await window.nimbus?.launchAntigravity();
    return res?.ok ? '' : 'Antigravity still did not start. Wait a minute and try again, or restart Nimbus.';
  });
  const check = () => act('check', async () => '');
  const openGuide = () => { void window.nimbus?.openExternal(INSTALL_GUIDE).catch(() => setError(`Open ${INSTALL_GUIDE} in your browser.`)); };

  if (stage === 'checking') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-fg-muted">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking Antigravity…
      </p>
    );
  }

  const working =
    busy === 'install'
      ? progress?.phase === 'checking' ? 'Checking it came from Google…' : `Downloading${progress?.percent != null ? ` ${progress.percent}%` : ''}…`
      : busy === 'sign-in' ? 'Waiting for your browser…'
      : busy === 'start' ? 'Starting…' : '';

  const notice = {
    engine: {
      title: 'Your bots need Antigravity’s engine',
      text: 'A free download from Google, done right here. You don’t need the Antigravity app.',
    },
    'sign-in': {
      title: 'Sign in with Google to continue',
      text: 'Sign in once with your Google account. You don’t need the Antigravity app.',
    },
    start: {
      title: 'Antigravity didn’t start',
      text: 'It’s installed, but Nimbus can’t reach it. Check your internet connection, then try again.',
    },
  };

  const order: Stage[] = ['engine', 'sign-in', 'start'];
  const at = stage === 'ready' ? order.length : order.indexOf(stage);
  const rows = [
    {
      title: 'Install Antigravity’s engine',
      now: 'Free, up to 350 MB. Nimbus checks the download first.',
      done: 'Installed',
      button: <button type="button" disabled={busy !== null} onClick={() => void install()} className={primary}><Download className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />Install engine</button>,
    },
    {
      title: 'Sign in with Google',
      now: busy === 'sign-in' ? 'Finish in your browser, then come back here.' : 'Opens your browser. Use the account with your Antigravity plan.',
      done: 'Signed in',
      button: <button type="button" disabled={busy !== null} onClick={() => void signIn()} className={primary}><LogIn className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />Sign in</button>,
    },
    {
      title: 'Connect to Nimbus',
      now: 'Nimbus starts Antigravity for you.',
      done: 'Connected',
      button: <button type="button" disabled={busy !== null} onClick={() => void start()} className={primary}><RefreshCw className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />Try again</button>,
    },
  ];

  if (single) {
    const go = {
      engine: { label: 'Get the engine', run: install, note: 'A free download from Google, up to 350 MB.' },
      'sign-in': { label: 'Sign in with Google', run: signIn, note: busy === 'sign-in' ? 'Finish in your browser. I’ll notice when you’re done.' : 'Your browser opens. The sign-in stays on this computer.' },
      start: { label: 'Try again', run: start, note: 'It’s installed, but I can’t reach it. Check your internet connection.' },
    };
    // Once connected the welcome says so itself
    if (stage === 'ready') return <span hidden data-antigravity-setup={stage} />;
    const now = go[stage];
    return (
      <div className="flex flex-col items-center gap-4" data-antigravity-setup={stage}>
        <button type="button" disabled={busy !== null} onClick={() => void now.run()} className="nimbus-sky-go">
          {working ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /><span role="status" className="tabular-nums">{working}</span></> : now.label}
        </button>
        {busy === 'install' && progress?.percent != null && progress.phase === 'downloading' && (
          <div role="progressbar" aria-label="Engine download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} className="h-1 w-56 overflow-hidden rounded-full bg-fg/10">
            <div className="h-full origin-left rounded-full bg-fg transition-transform motion-reduce:transition-none" style={{ transform: `scaleX(${progress.percent / 100})` }} />
          </div>
        )}
        <p className="max-w-[40ch] text-[13px] text-fg/70">{now.note}</p>
        {error && <p role="alert" className="max-w-[44ch] text-[13px] text-danger-text">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-antigravity-setup={stage}>
      {stage === 'ready' ? (
        <div role="status" className="flex items-start gap-3 rounded-2xl bg-success-tint px-4 py-3.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 stroke-2 text-success-text" aria-hidden />
          <div><p className="text-sm font-semibold text-success-text">Antigravity is connected</p><p className="mt-0.5 text-xs text-fg-muted">Your bots are ready. You can keep the Antigravity app closed.</p></div>
        </div>
      ) : (
        <div role="status">
          <div><p className="text-sm font-medium text-fg">{notice[stage].title}</p><p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{notice[stage].text}</p></div>
        </div>
      )}

      <ol className="divide-y divide-hairline/60">
        {rows.map((row, i) => {
          const done = i < at;
          const current = i === at;
          return (
            <li key={row.title} aria-current={current ? 'step' : undefined} className="px-4 py-3.5">
              <div className="flex items-center gap-3">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? 'bg-success-tint text-success-text' : current ? 'bg-accent text-on-accent' : 'border border-hairline text-fg-muted'}`}>
                  {done ? <Check className="h-4 w-4 stroke-[2.25]" aria-hidden /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium ${done || current ? 'text-fg' : 'text-fg-muted'}`}>{row.title}</p>
                  {(done || current) && <p className="text-xs text-fg-muted">{done ? row.done : row.now}</p>}
                </div>
                {current && (working
                  ? <span role="status" className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-fg-muted tabular-nums"><Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />{working}</span>
                  : row.button)}
              </div>
              {current && busy === 'install' && progress?.percent != null && progress.phase === 'downloading' && (
                <div role="progressbar" aria-label="Engine download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} className="ml-10 mt-3 h-1.5 overflow-hidden rounded-full bg-hover">
                  <div className="h-full origin-left rounded-full bg-accent transition-transform motion-reduce:transition-none" style={{ transform: `scaleX(${progress.percent / 100})` }} />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {error && <p role="alert" className="rounded-xl bg-danger-tint px-4 py-3 text-xs leading-relaxed text-danger-text">{error}</p>}

      {stage !== 'ready' && (
        <div className="px-1 text-xs text-fg-muted">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" aria-expanded={help} onClick={() => setHelp((v) => !v)} className={link}>Having trouble?</button>
            <button type="button" disabled={busy !== null} onClick={() => void check()} className={link}>{busy === 'check' ? 'Checking…' : 'Check again'}</button>
          </div>
          {help && (
            <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed">
              {stage === 'engine' && <>
                <li>Already have the engine? Nimbus looks for it every few seconds.</li>
                <li>On a work or school network, downloads from Google may be blocked. Try another network.</li>
                <li><button type="button" onClick={openGuide} className={`${link} inline-flex items-center gap-1`}>Install it yourself with Google’s guide<ExternalLink className="h-3 w-3" aria-hidden /></button></li>
              </>}
              {stage === 'sign-in' && <>
                <li>No browser window? Look behind your other windows.</li>
                <li>Signed in with the wrong account? Sign out in the browser, then try again.</li>
                <li>Work or school accounts may need an administrator to allow Antigravity.</li>
              </>}
              {stage === 'start' && <>
                <li>Quit Nimbus completely and open it again.</li>
                <li>If you use a VPN or firewall, turn it off and try again.</li>
                {status?.conversationServiceError && <li className="break-words">Details: {status.conversationServiceError}</li>}
              </>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
