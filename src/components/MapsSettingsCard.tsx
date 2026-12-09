import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import type { MapsKeyStatus } from '../../shared/places.ts';

const DEMO_KEY_DOCS = 'https://developers.google.com/maps/demo-key';
const MAPS_DOCS = 'https://developers.google.com/maps/ai/maps-experience-agent-tools';
const MAPS_TERMS = 'https://www.google.com/intl/en_US/help/terms_maps/';
const GOOGLE_PRIVACY = 'https://policies.google.com/privacy';
const textButton = 'rounded-lg px-2 py-1.5 text-sm font-medium transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50';

export function MapsSettingsCard() {
  const [status, setStatus] = useState<MapsKeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(false);

  useEffect(() => {
    let active = true;
    void window.nimbus?.mapsKeyStatus().then((next) => {
      if (active) setStatus(next);
    }).catch(() => {
      if (active) setStatus({ available: false, configured: false, error: 'Could not check Google Maps settings.' });
    });
    return () => { active = false; };
  }, []);

  const save = async (value: string | null) => {
    if (writing.current || !window.nimbus) return;
    if (value !== null && !/^[A-Za-z0-9_-]{20,200}$/.test(value.trim())) {
      setError('Enter a Google Maps API key.');
      return;
    }
    writing.current = true;
    setBusy(true);
    setError('');
    try {
      setStatus(await window.nimbus.setMapsKey(value));
      setKey('');
    } catch {
      setError('Could not save your Google Maps settings. Try again.');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const link = (url: string, text: string) => (
    <a href={url} onClick={(event) => {
      event.preventDefault();
      void window.nimbus?.openExternal(url).catch(() => setError('Could not open the link in your browser.'));
    }} className="font-medium text-accent-text hover:underline">{text}</a>
  );

  return (
    <section aria-label="Google Maps for Find places" className="mb-4 space-y-2 rounded-2xl border border-hairline bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <MapPin aria-hidden className="h-4 w-4 text-accent-text" />
        <h3 className="text-sm font-semibold"><span translate="no">Google Maps</span> for Find places</h3>
        <span role="status" className="ml-auto text-xs text-fg-muted">
          {!status ? 'Checking…' : status.configured ? 'Key saved' : 'Setup required'}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-fg-muted">Search for places from Studio. A Maps Demo Key can be used for testing. A production key uses your Google Maps Platform project and billing.</p>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {link(DEMO_KEY_DOCS, 'Get a demo key')}
        {link(MAPS_DOCS, 'Production setup')}
        {link(MAPS_TERMS, 'Google Maps terms')}
        {link(GOOGLE_PRIVACY, 'Google privacy policy')}
      </div>
      {status?.available ? (
        <form onSubmit={(event) => { event.preventDefault(); void save(key); }} className="flex flex-wrap items-end gap-2">
          <label className="min-w-48 flex-1 space-y-1 text-xs text-fg-muted">
            <span>Google Maps API key</span>
            <input type="password" value={key} onChange={(event) => setKey(event.target.value)} maxLength={200}
              autoComplete="off" spellCheck={false} placeholder={status.configured ? 'Enter a new key to replace it' : 'Paste your Maps key'}
              className="block w-full rounded-lg border border-hairline bg-input px-2.5 py-1.5 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          </label>
          <button type="submit" disabled={busy || !key.trim()} className={`${textButton} bg-accent text-on-accent`}>Save key</button>
          {(status.configured || status.error) && (
            <button type="button" disabled={busy} onClick={() => void save(null)} className={textButton}>Remove key</button>
          )}
        </form>
      ) : status && !status.error && <p role="status" className="text-xs text-fg-muted">System credential storage is unavailable.</p>}
      {(error || status?.error) && <p role="alert" className="text-xs text-danger-text">{error || status?.error}</p>}
    </section>
  );
}
