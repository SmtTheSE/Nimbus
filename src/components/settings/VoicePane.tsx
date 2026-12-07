import React, { useEffect, useState } from 'react';
import { Download, Trash2, X } from 'lucide-react';
import { PaneHeader, Segmented, SelectMenu, SettingRow, controlClass, groupClass, type SelectMenuOption } from './ui';

/** Settings > Voice: which engine turns the prompt box's voice into text, and the offline speech model. */

type EngineChoice = 'auto' | 'local' | 'gemini' | 'system';
type Quality = 'standard' | 'best';

interface VoiceStatus {
  engineInstalled: boolean;
  models: { quality: Quality; label: string; downloaded: boolean; bytes: number }[];
  download: { quality: Quality; received: number; total: number } | null;
  downloadError: string;
  running: boolean;
  settings: { engine: EngineChoice; quality: Quality; language: string; autoDownload: boolean };
  platform: string;
}

interface VoiceApi {
  status: () => Promise<VoiceStatus>;
  updateSettings: (patch: Partial<VoiceStatus['settings']>) => Promise<VoiceStatus>;
  downloadModel: (quality: Quality) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  cancelDownload: () => Promise<unknown>;
  deleteModel: (quality: Quality) => Promise<unknown>;
  onStatus: (handler: (status: VoiceStatus) => void) => () => void;
}

function voiceApi(): VoiceApi | undefined {
  return (window as unknown as { nimbus?: { voice?: VoiceApi } }).nimbus?.voice;
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

const LANGUAGES: SelectMenuOption<string>[] = [
  { value: 'auto', label: 'Detect automatically' },
  { value: 'en', label: 'English' },
  { value: 'my', label: 'Burmese' },
  { value: 'th', label: 'Thai' },
  { value: 'zh', label: 'Chinese' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'vi', label: 'Vietnamese' },
  { value: 'id', label: 'Indonesian' },
  { value: 'ms', label: 'Malay' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ar', label: 'Arabic' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'it', label: 'Italian' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ru', label: 'Russian' },
];

export function VoicePane() {
  const api = voiceApi();
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    void api.status().then((s) => alive && setStatus(s));
    const off = api.onStatus((s) => setStatus(s));
    return () => {
      alive = false;
      off();
    };
  }, [api]);

  if (!api) {
    return (
      <div className="space-y-4">
        <PaneHeader title="Voice" hint="How Nimbus turns what you say into text." />
        <p className="text-sm text-fg-muted">Voice settings are available in the Nimbus desktop app.</p>
      </div>
    );
  }
  if (!status) {
    return (
      <div className="space-y-4">
        <PaneHeader title="Voice" hint="How Nimbus turns what you say into text." />
      </div>
    );
  }

  const systemName = status.platform === 'darwin' ? 'Mac speech' : 'Windows speech';
  const engineOptions: SelectMenuOption<EngineChoice>[] = [
    { value: 'auto', label: 'Auto', hint: 'This computer first, then Gemini, then ' + systemName },
    {
      value: 'local',
      label: 'On this computer',
      hint: status.engineInstalled ? 'Private and works offline' : 'Not included in this build',
      disabled: !status.engineInstalled,
    },
    { value: 'gemini', label: 'Gemini', hint: 'Uses your free Gemini key (Settings > Phone)' },
    { value: 'system', label: systemName, hint: 'Built into your computer, less accurate' },
  ];
  if (status.platform !== 'win32' && status.platform !== 'darwin') engineOptions.pop();

  const update = async (patch: Partial<VoiceStatus['settings']>) => {
    setStatus((s) => (s ? { ...s, settings: { ...s.settings, ...patch } } : s));
    setStatus(await api.updateSettings(patch));
  };
  const download = async (quality: Quality) => {
    setBusy(true);
    try {
      await api.downloadModel(quality);
    } finally {
      setBusy(false);
      setStatus(await api.status());
    }
  };
  const remove = async (quality: Quality) => {
    setBusy(true);
    try {
      await api.deleteModel(quality);
    } finally {
      setBusy(false);
      setStatus(await api.status());
    }
  };

  const usesLocal = status.settings.engine === 'auto' || status.settings.engine === 'local';
  const chosen = status.models.find((m) => m.quality === status.settings.quality);
  const needsModel = usesLocal && status.engineInstalled && chosen && !chosen.downloaded;

  return (
    <div className="space-y-4">
      <PaneHeader title="Voice" hint="How Nimbus turns what you say in the message box into text." />

      <section className={groupClass}>
        <SettingRow label="Voice engine" hint="Auto uses the most accurate one you have.">
          <SelectMenu
            label="Voice engine"
            value={status.settings.engine}
            options={engineOptions}
            onChange={(engine) => void update({ engine })}
          />
        </SettingRow>
        <SettingRow
          label="Quality"
          hint={`Standard is quick (${mb(status.models[0]?.bytes ?? 0)}). Best is more accurate but slower (${mb(status.models[1]?.bytes ?? 0)}).`}
        >
          <Segmented<Quality>
            label="Quality"
            size="compact"
            value={status.settings.quality}
            disabled={!status.engineInstalled}
            options={[
              { value: 'standard', label: 'Standard' },
              { value: 'best', label: 'Best' },
            ]}
            onChange={(quality) => void update({ quality })}
          />
        </SettingRow>
        <SettingRow label="Language" hint="Pick yours if it keeps guessing wrong.">
          <SelectMenu
            label="Language"
            value={status.settings.language}
            options={LANGUAGES}
            searchable
            searchPlaceholder="Find a language…"
            onChange={(language) => void update({ language })}
          />
        </SettingRow>
      </section>

      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">Speech model on this computer</h3>
        {!status.engineInstalled ? (
          <p className="text-sm text-fg-muted">
            Voice on this computer isn’t included in this build, so Nimbus uses Gemini or {systemName} instead.
          </p>
        ) : (
          <div className={groupClass}>
            {status.models.map((m) => {
              const dl = status.download?.quality === m.quality ? status.download : null;
              const pct = dl && dl.total ? Math.min(100, Math.round((dl.received / dl.total) * 100)) : 0;
              return (
                <SettingRow
                  key={m.quality}
                  label={`${m.label} model`}
                  hint={
                    dl
                      ? `Downloading · ${mb(dl.received)} of ${mb(dl.total)}`
                      : m.downloaded
                        ? `Downloaded · ${mb(m.bytes)}`
                        : `Not downloaded · ${mb(m.bytes)}`
                  }
                >
                  {dl ? (
                    <>
                      <div
                        className="h-1.5 w-28 overflow-hidden rounded-full bg-hairline"
                        role="progressbar"
                        aria-label={`Downloading ${m.label} model`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                      >
                        <div className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-9 text-right text-xs tabular-nums text-fg-muted">{pct}%</span>
                      <button
                        type="button"
                        className={`${controlClass} inline-flex items-center gap-1 border border-hairline text-fg cursor-pointer`}
                        onClick={() => void api.cancelDownload()}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                        Cancel
                      </button>
                    </>
                  ) : m.downloaded ? (
                    <button
                      type="button"
                      disabled={busy}
                      className={`${controlClass} inline-flex items-center gap-1 border border-hairline text-danger-text cursor-pointer`}
                      onClick={() => void remove(m.quality)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !!status.download}
                      className={`${controlClass} inline-flex items-center gap-1.5 ${
                        m.quality === status.settings.quality ? 'bg-accent text-on-accent' : 'border border-hairline text-fg'
                      } cursor-pointer`}
                      onClick={() => void download(m.quality)}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      Download
                    </button>
                  )}
                </SettingRow>
              );
            })}
          </div>
        )}
        {status.downloadError && <p className="mt-2 text-xs text-danger-text">{status.downloadError}</p>}
        {status.engineInstalled && usesLocal && (
          <p className="mt-2 text-xs text-fg-muted">
            {needsModel
              ? status.settings.engine === 'auto' && status.settings.autoDownload
                ? 'Nimbus downloads the model the first time you use voice. Until then it uses Gemini or ' + systemName + '.'
                : 'Download the model to use voice on this computer.'
              : 'Your voice is turned into text on this computer. Nothing is sent anywhere.'}
          </p>
        )}
      </section>
    </div>
  );
}
