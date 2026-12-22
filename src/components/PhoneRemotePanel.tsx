import { copyText } from '../lib/copyText';
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Check, Copy, Mic, RefreshCw } from 'lucide-react';
import type { PhoneRemoteResult, PhoneRemoteStatus } from '../types';
import { DetailRow, PaneHeader, SettingRow, Switch, groupClass } from './settings/ui';
import { AI_STUDIO_KEY_URL } from '../../shared/voice-remote.ts';

/**
 * Settings, Phone: control Nimbus from your phone. Telegram works anywhere (your own bot, paired to
 * one chat); iMessage works on any Mac signed in to it; the Wi-Fi page works on the same network by
 * scanning a QR code. All start off.
 */
export function PhoneRemotePanel() {
  const [status, setStatus] = useState<PhoneRemoteStatus | null>(null);
  const [token, setToken] = useState('');
  const [voiceKey, setVoiceKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'telegram' | 'imessage' | 'wifi' | 'voice'>('');
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState<'telegram' | 'imessage' | 'voice' | null>(null);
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

  const apply = async (which: 'telegram' | 'imessage' | 'wifi' | 'voice', run: () => Promise<PhoneRemoteResult> | undefined) => {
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
  const toggle = (id: 'telegram' | 'imessage' | 'voice') => setOpen((cur) => (cur === id ? null : id));
  const im = status?.imessage;
  const texting = Boolean(im?.on && !im.paired);
  const pairing = Boolean(tg?.on && !tg.paired);

  const pill = 'shrink-0 rounded-full px-4 py-1.5 text-[13px] font-medium transition disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const black = `${pill} bg-fg text-canvas hover:opacity-90`;
  const quiet = `${pill} text-fg-muted hover:bg-hover hover:text-fg`;

  return (
    <div className="space-y-5">
      <PaneHeader title="Phone" hint="Message your bots from anywhere. They work on this computer." />

      {error && !(im?.needs && open === 'imessage') && <p className="rounded-xl bg-danger-tint px-3 py-2 text-[12.5px] text-danger-text">{error}</p>}

      <div className={groupClass}>
      <DetailRow label="Telegram" status={tg?.paired ? tg.chatName || 'Connected' : pairing ? 'Waiting for your code' : 'Set up'} statusTone={tg?.error ? 'warning' : 'muted'} open={pairing || open === 'telegram'} onToggle={() => toggle('telegram')}>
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
        {tg?.on && tg.error && <p className="text-[12px] text-fg-muted">{tg.error}</p>}
        {tg?.on && (
          <button type="button" className={`${quiet} -ml-4`} disabled={busy !== ''} onClick={() => apply('telegram', () => api.remoteTelegram?.({ off: true }))}>
            Turn off
          </button>
        )}
      </DetailRow>

      {im?.available && (
        <DetailRow label="iMessage" status={im.paired ? im.who || 'Connected' : texting ? 'Waiting for your code' : 'Set up'} statusTone={im.error || im.needs ? 'warning' : 'muted'} open={texting || open === 'imessage'} onToggle={() => toggle('imessage')}>
          {!im.on && (
            <div className="space-y-3">
              {im.needs === 'disk' ? (
                <>
                  <p className="text-[13px] leading-relaxed text-fg">
                    To see your texts, Nimbus needs Full Disk Access. Turn on Nimbus in the list, let it reopen, then come back here.
                  </p>
                  <p className="text-[12px] leading-relaxed text-fg-muted">
                    macOS has no smaller permission for this: it also lets Nimbus read other private files. Nimbus answers only the chat you pair.
                  </p>
                </>
              ) : im.needs === 'automation' ? (
                <p className="text-[13px] leading-relaxed text-fg">To reply, Nimbus needs to use Messages. Turn on Messages under Nimbus, then try again.</p>
              ) : (
                <p className="text-[13px] leading-relaxed text-fg">
                  Text your bots from the Messages app on your iPhone. This Mac must be on and signed in to iMessage. macOS asks for permission the first time.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {im.needs && (
                  <button type="button" className={black} onClick={() => void api.openPrivacyPane?.(im.needs!)}>
                    Open System Settings
                  </button>
                )}
                <button type="button" className={im.needs ? quiet : black} disabled={busy !== ''} onClick={() => apply('imessage', () => api.remoteImessage?.({ on: true }))}>
                  {busy === 'imessage' ? 'Checking…' : im.needs ? 'Try again' : 'Turn on'}
                </button>
              </div>
            </div>
          )}

          {texting && (
            <div className="flex gap-5">
              {im.address && <Qr text={`sms:${im.address}&body=${im.code}`} label="QR code that opens Messages with the code" />}
              <div className="flex min-w-0 flex-1 flex-col justify-center">
                <p className="text-[13px] text-fg">
                  {im.address ? 'Scan with your iPhone and press send, or text this code to' : 'From your iPhone, text this code to the iMessage address of this Mac:'}
                  {im.address && <span className="block truncate font-medium" title={im.address}>{im.address}</span>}
                </p>
                <div className="mt-2 font-mono text-[28px] font-semibold tracking-[0.2em] text-fg" aria-label="Pairing code">
                  {im.code}
                </div>
                <p className="mt-1 text-[12px] leading-snug text-fg-muted">
                  Works for 10 minutes. Only the chat that sends it can control Nimbus.
                  {!im.address && ' Find the address in Messages, Settings, iMessage.'}
                </p>
              </div>
            </div>
          )}

          {im.paired && (
            <div className="flex items-center gap-3 rounded-2xl bg-raised px-4 py-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-fg text-canvas">
                <Check size={14} aria-hidden />
              </span>
              <div className="min-w-0 text-[13px]">
                <div className="truncate font-medium text-fg">Paired with {im.who}</div>
                <div className="text-fg-muted">Text any message, or /help for the list. To show the chat as Nimbus, text /contact.</div>
              </div>
            </div>
          )}
          {im.error && !(im.needs && !im.on) && <p className="text-[12px] text-fg-muted">{im.error}</p>}
          {im.on && im.needs && (
            <button type="button" className={black} onClick={() => void api.openPrivacyPane?.(im.needs!)}>
              Open System Settings
            </button>
          )}
          {im.on && (
            <button type="button" className={`${quiet} -ml-4`} disabled={busy !== ''} onClick={() => apply('imessage', () => api.remoteImessage?.({ on: false }))}>
              Turn off
            </button>
          )}
        </DetailRow>
      )}

      <DetailRow label="Voice" status={voice?.on ? 'Connected' : 'Set up'} statusTone={voice?.on && voice.error ? 'warning' : 'muted'} open={open === 'voice'} onToggle={() => toggle('voice')}>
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
              <li>Paste the key here. It stays on this computer.</li>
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
        {voice?.on && voice.error && <p className="text-[12px] text-fg-muted">{voice.error}</p>}
        {voice?.on && (
          <button type="button" className={`${quiet} -ml-4`} disabled={busy !== ''} onClick={() => apply('voice', () => api.remoteVoice?.({ off: true }))}>
            Disconnect
          </button>
        )}
      </DetailRow>

      <div>
        <SettingRow label="Same Wi-Fi" hint="Scan a code and chat in your phone's browser.">
          <Switch label="Phone page on this Wi-Fi" checked={Boolean(wifi?.on)} disabled={busy !== ''} onChange={(on) => void apply('wifi', () => api.remoteWifi?.({ on }))} />
        </SettingRow>
        {wifi?.error && <p className="text-[12.5px] text-danger-text">{wifi.error}</p>}

        {wifi?.on && wifi.url && (
          <div className="flex gap-5 pb-4">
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
      </div>
      </div>
    </div>
  );
}

/** A QR code drawn as SVG squares (no HTML injected). */
function Qr({ text, label = 'QR code for the phone page' }: { text: string; label?: string }) {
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
    <svg role="img" aria-label={label} viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} className="h-36 w-36 shrink-0 rounded-xl bg-white" shapeRendering="crispEdges">
      <path d={cells.d} fill="#000" />
    </svg>
  );
}
