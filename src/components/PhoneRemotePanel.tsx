import { copyText } from '../lib/copyText';
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Check, Copy, Mic, RefreshCw } from 'lucide-react';
import type { PhoneRemoteResult, PhoneRemoteStatus } from '../types';
import { AI_STUDIO_KEY_URL } from '../../shared/voice-remote.ts';

/**
 * Settings, Phone: control Nimbus from your phone. Telegram works anywhere (your own bot, paired to
 * one chat); the Wi-Fi page works on the same network by scanning a QR code. Both start off.
 */
export function PhoneRemotePanel() {
  const [status, setStatus] = useState<PhoneRemoteStatus | null>(null);
  const [token, setToken] = useState('');
  const [voiceKey, setVoiceKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'telegram' | 'wifi' | 'voice'>('');
  const [copied, setCopied] = useState(false);
  const api = window.nimbus;

  useEffect(() => {
    if (!api?.remoteStatus) return;
    let live = true;
    const load = () => api.remoteStatus!().then((s) => live && setStatus(s)).catch(() => {});
    load();
    const t = setInterval(load, 2000); // pairing happens on the phone: pick it up here
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [api]);

  const apply = async (which: 'telegram' | 'wifi' | 'voice', run: () => Promise<PhoneRemoteResult> | undefined) => {
    setBusy(which);
    setError('');
    try {
      const r = await run();
      if (!r) return;
      setStatus(r.status);
      if (!r.ok) setError(r.error);
      else if (which === 'telegram') setToken('');
      else if (which === 'voice') setVoiceKey('');
    } finally {
      setBusy('');
    }
  };

  if (!api?.remoteStatus) return <p className="text-[13px] text-fg-muted">The phone remote works in the Nimbus app.</p>;
  const tg = status?.telegram;
  const wifi = status?.wifi;
  const voice = status?.voice;

  const pill = 'shrink-0 rounded-full px-4 py-1.5 text-[13px] font-medium transition disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const black = `${pill} bg-fg text-canvas hover:opacity-90`;
  const quiet = `${pill} text-fg-muted hover:bg-hover hover:text-fg`;

  return (
    <div className="space-y-8">
      <p className="text-[13px] leading-relaxed text-fg-muted">
        Message your bots from your phone. They do the work on this computer and the reply comes back to your phone, with Approve and Deny when a step needs your OK.
      </p>

      {error && <p className="rounded-xl bg-danger-tint px-3 py-2 text-[12.5px] text-danger-text">{error}</p>}

      <section aria-labelledby="tg-h" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 id="tg-h" className="text-[14px] font-semibold text-fg">Telegram</h3>
            <p className="text-[12.5px] text-fg-muted">Works anywhere. Nothing on this computer is opened to the internet.</p>
          </div>
          {tg?.on && (
            <button type="button" className={quiet} disabled={busy !== ''} onClick={() => apply('telegram', () => api.remoteTelegram?.({ off: true }))}>
              Turn off
            </button>
          )}
        </div>

        {!tg?.on && (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-[13px] text-fg">
              <li>
                In Telegram, open{' '}
                <button type="button" className="font-medium underline underline-offset-2 cursor-pointer" onClick={() => api.openExternal?.('https://t.me/BotFather')}>
                  @BotFather
                </button>{' '}
                and send <code className="rounded bg-subtle px-1">/newbot</code>.
              </li>
              <li>Paste the token it gives you here.</li>
            </ol>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void apply('telegram', () => api.remoteTelegram?.({ token: token.trim() }));
              }}
            >
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                aria-label="Telegram bot token"
                placeholder="123456789:AA..."
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-full border-[0.8px] border-hairline bg-surface px-4 py-2 text-[13px] text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button type="submit" className={black} disabled={!token.trim() || busy !== ''}>
                {busy === 'telegram' ? 'Checking…' : 'Connect'}
              </button>
            </form>
          </div>
        )}

        {tg?.on && !tg.paired && (
          <div className="rounded-2xl bg-raised p-4">
            <p className="text-[13px] text-fg">
              Open{' '}
              {tg.botName ? (
                <button type="button" className="font-medium underline underline-offset-2 cursor-pointer" onClick={() => api.openExternal?.(`https://t.me/${tg.botName}`)}>
                  @{tg.botName}
                </button>
              ) : (
                'your bot'
              )}{' '}
              in Telegram and send this code:
            </p>
            <div className="mt-2 font-mono text-[28px] font-semibold tracking-[0.2em] text-fg" aria-label="Pairing code">
              {tg.code}
            </div>
            <p className="mt-1 text-[12px] text-fg-muted">Only the chat that sends it can control Nimbus.</p>
          </div>
        )}

        {tg?.on && tg.paired && (
          <div className="flex items-center gap-3 rounded-2xl bg-raised px-4 py-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-fg text-canvas">
              <Check size={14} aria-hidden />
            </span>
            <div className="min-w-0 text-[13px]">
              <div className="font-medium text-fg">Paired with {tg.chatName}</div>
              <div className="text-fg-muted">
                {tg.botName ? `@${tg.botName}` : 'Your bot'} takes /bots, /use Name, /status, /stop, /approve, /deny, or any message.
              </div>
            </div>
          </div>
        )}
        {tg?.on && tg.error && <p className="text-[12px] text-fg-muted">Telegram: {tg.error}</p>}
      </section>

      <section aria-labelledby="voice-h" className="space-y-3 border-t-[0.8px] border-hairline pt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 id="voice-h" className="text-[14px] font-semibold text-fg">Voice</h3>
            <p className="text-[12.5px] text-fg-muted">Talk to your bots from Telegram, or send voice notes. Runs on the free Gemini Live tier.</p>
          </div>
          {voice?.on && (
            <button type="button" className={quiet} disabled={busy !== ''} onClick={() => apply('voice', () => api.remoteVoice?.({ off: true }))}>
              Disconnect
            </button>
          )}
        </div>

        {!voice?.on && (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-[13px] text-fg">
              <li>
                Get a free API key in{' '}
                <button type="button" className="font-medium underline underline-offset-2 cursor-pointer" onClick={() => api.openExternal?.(AI_STUDIO_KEY_URL)}>
                  Google AI Studio
                </button>{' '}
                (no card needed).
              </li>
              <li>Paste the key here. It stays on this computer and is never sent to your phone.</li>
            </ol>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void apply('voice', () => api.remoteVoice?.({ apiKey: voiceKey.trim() }));
              }}
            >
              <input
                type="password"
                value={voiceKey}
                onChange={(e) => setVoiceKey(e.target.value)}
                aria-label="Google AI Studio API key"
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-full border-[0.8px] border-hairline bg-surface px-4 py-2 text-[13px] text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button type="submit" className={black} disabled={!voiceKey.trim() || busy !== ''}>
                {busy === 'voice' ? 'Checking…' : 'Connect'}
              </button>
            </form>
            <p className="text-[12px] text-fg-muted">
              On the free tier, Google may use your audio to improve its products.
            </p>
          </div>
        )}

        {voice?.on && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 rounded-2xl bg-raised px-4 py-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-fg text-canvas">
                <Mic size={14} aria-hidden />
              </span>
              <div className="min-w-0 text-[13px]">
                <div className="font-medium text-fg">Voice connected ({voice.maskedKey})</div>
                <div className="text-fg-muted">
                  Telegram voice notes are transcribed and run like typed messages.
                  {voice.relayReady ? ' Live voice relay is connected.' : ''}
                </div>
              </div>
            </div>
            <p className="text-[12px] text-fg-muted">
              On the free tier, Google may use your audio to improve its products.
            </p>
          </div>
        )}
        {voice?.on && voice.error && <p className="text-[12px] text-fg-muted">Voice: {voice.error}</p>}
      </section>

      <section aria-labelledby="wifi-h" className="space-y-3 border-t-[0.8px] border-hairline pt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 id="wifi-h" className="text-[14px] font-semibold text-fg">On this Wi-Fi</h3>
            <p className="text-[12.5px] text-fg-muted">Scan a code, chat in your phone's browser. No app or account.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(wifi?.on)}
            aria-label="Phone page on this Wi-Fi"
            disabled={busy !== ''}
            onClick={() => apply('wifi', () => api.remoteWifi?.({ on: !wifi?.on }))}
            className={`relative h-6 w-10 shrink-0 rounded-full transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${wifi?.on ? 'bg-fg' : 'bg-subtle'}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-canvas shadow transition-all ${wifi?.on ? 'left-[18px]' : 'left-0.5'}`} />
          </button>
        </div>

        {wifi?.error && <p className="text-[12.5px] text-danger-text">{wifi.error}</p>}

        {wifi?.on && wifi.url && (
          <div className="flex gap-5 rounded-2xl bg-raised p-4">
            <Qr text={wifi.url} />
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 text-[13px]">
              <p className="text-fg">Scan with your phone's camera.</p>
              <p className="text-[12px] leading-snug text-fg-muted">
                Your phone must be on the same Wi-Fi. Wi-Fi traffic here isn't encrypted, so use it on networks you trust. The code works until you make a new one.
              </p>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={`${quiet} -ml-3 inline-flex items-center gap-1.5`}
                  onClick={async () => {
                    if (!(await copyText(wifi.url!))) return;
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />} {copied ? 'Copied' : 'Copy link'}
                </button>
                <button type="button" className={`${quiet} inline-flex items-center gap-1.5`} disabled={busy !== ''} onClick={() => apply('wifi', () => api.remoteWifi?.({ rotate: true }))}>
                  <RefreshCw size={13} aria-hidden /> New code
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** A QR code drawn as SVG squares (no HTML injected). */
function Qr({ text }: { text: string }) {
  const cells = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const out: string[] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) out.push(`M${c} ${r}h1v1h-1z`);
    return { n, d: out.join('') };
  }, [text]);
  return (
    <svg role="img" aria-label="QR code for the phone page" viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} className="h-36 w-36 shrink-0 rounded-xl bg-white" shapeRendering="crispEdges">
      <path d={cells.d} fill="#000" />
    </svg>
  );
}
