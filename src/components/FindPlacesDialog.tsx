import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, MapPin, Search, X } from 'lucide-react';
import {
  isUnspecifiedPlaceArea, PLACE_AREA_LIMIT, PLACE_QUERY_LIMIT,
  type MapsKeyStatus, type PlaceSearchInput, type PlaceSearchResult,
} from '../../shared/places.ts';

type Result = Extract<PlaceSearchResult, { ok: true }>;

interface Props {
  initial: PlaceSearchInput;
  searchOnOpen: boolean;
  onClose: () => void;
  onOpenSettings: (draft: PlaceSearchInput) => void;
}

const inputStyle = 'w-full rounded-xl border border-hairline bg-input px-3 py-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const buttonStyle = 'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50';

export function FindPlacesDialog({ initial, searchOnOpen, onClose, onOpenSettings }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const queryRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLInputElement>(null);
  const shouldSearch = useRef(searchOnOpen);
  const running = useRef(false);
  const [query, setQuery] = useState(initial.query);
  const [area, setArea] = useState(initial.area);
  const [status, setStatus] = useState<MapsKeyStatus | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    (initial.query && !initial.area ? areaRef : queryRef).current?.focus();
    let active = true;
    void window.nimbus?.mapsKeyStatus().then((next) => {
      if (active) setStatus(next);
    }).catch(() => {
      if (active) setStatus({ available: false, configured: false, error: 'Could not check the Google Maps connection.' });
    });
    return () => {
      active = false;
      dialog?.close();
      previous?.focus();
    };
  }, [initial]);

  const search = useCallback(async (request: PlaceSearchInput) => {
    if (running.current || !window.nimbus) return;
    if (!request.area.trim() || isUnspecifiedPlaceArea(request.area)) {
      setError('Enter a city, neighborhood, or landmark to search around.');
      areaRef.current?.focus();
      return;
    }
    running.current = true;
    setResult(null);
    setError('');
    setBusy(true);
    try {
      const next = await window.nimbus.findPlaces(request);
      if (next.ok) setResult(next);
      else setError(next.error);
    } catch {
      setError('Could not search Google Maps. Try again.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!shouldSearch.current || !status?.configured) return;
    shouldSearch.current = false;
    if (initial.query && initial.area && initial.query.length <= PLACE_QUERY_LIMIT && initial.area.length <= PLACE_AREA_LIMIT) {
      void search(initial);
    }
  }, [initial, search, status]);

  const openLink = (url: string) => {
    void window.nimbus?.openExternal(url).catch(() => setError('Could not open Google Maps in your browser.'));
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 m-auto max-h-[85vh] w-[min(36rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-hairline bg-surface p-0 text-fg shadow-xl backdrop:bg-fg/20"
    >
      <div className="p-5">
        <div className="mb-4 flex items-center gap-2">
          <MapPin aria-hidden className="h-5 w-5 text-accent-text" />
          <h2 id={titleId} className="flex-1 text-base font-semibold">Find places</h2>
          <button type="button" aria-label="Close Find places" onClick={onClose} className={`${buttonStyle} hover:bg-hover`}>
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(event) => { event.preventDefault(); void search({ query, area }); }} className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span>What are you looking for?</span>
            <input ref={queryRef} value={query} onChange={(event) => setQuery(event.target.value)} maxLength={PLACE_QUERY_LIMIT}
              placeholder="Quiet cafés open after 8 pm" className={inputStyle} required />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Search near</span>
            <input ref={areaRef} value={area} onChange={(event) => setArea(event.target.value)} maxLength={PLACE_AREA_LIMIT}
              placeholder="City, neighborhood, or landmark" className={inputStyle} required />
          </label>
          <div className="flex items-center gap-3">
            {status?.configured ? (
              <button type="submit" disabled={busy || !query.trim() || !area.trim()} className={`${buttonStyle} bg-accent text-on-accent`}>
                <Search aria-hidden className="h-4 w-4" /> Search
              </button>
            ) : (
              <button type="button" disabled={!status} onClick={() => onOpenSettings({ query, area })} className={`${buttonStyle} bg-accent text-on-accent`}>
                Set up Google Maps
              </button>
            )}
            <span className="text-xs text-fg-muted">Search terms and the area you enter are sent to <span translate="no">Google Maps</span>.</span>
          </div>
        </form>

        {status?.error && <p role="status" className="mt-3 text-sm text-danger-text">{status.error}</p>}
        {busy && <p role="status" className="mt-4 text-sm text-fg-muted">Searching Google Maps…</p>}
        {error && <p role="alert" className="mt-4 text-sm text-danger-text">{error}</p>}
        {result && (result.sources.length ? (
          <section aria-label="Google Maps results" aria-live="polite" className="mt-5 space-y-3 border-t border-hairline pt-4">
            {result.summary && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{result.summary}</p>}
            <div className="text-xs font-medium text-fg-muted" translate="no">Google Maps</div>
            <ol className="space-y-2">
              {result.sources.map((source, index) => (
                <li key={`${source.url}:${index}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-hairline bg-subtle px-3 py-2 text-sm">
                  <span className="text-xs tabular-nums text-fg-muted">[{index}]</span>
                  <a href={source.url} onClick={(event) => { event.preventDefault(); openLink(source.url); }} className="min-w-0 flex-1 break-words font-medium text-accent-text hover:underline">{source.title}</a>
                  {source.placeUrl && (
                    <a href={source.placeUrl} onClick={(event) => {
                      event.preventDefault();
                      if (source.placeUrl) openLink(source.placeUrl);
                    }} aria-label={`Open ${source.title} in Maps`} className="inline-flex items-center gap-1 text-xs text-accent-text hover:underline">
                      Open in Maps <ExternalLink aria-hidden className="h-3 w-3" />
                    </a>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ) : <p role="status" className="mt-4 text-sm text-fg-muted">Google Maps found no places. Try a broader search or a nearby landmark.</p>)}
      </div>
    </dialog>
  );
}
