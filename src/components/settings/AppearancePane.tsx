import React, { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemePreference } from '../../theme';
import type { DensityMode, TitleBarMode } from '../../layoutPrefs';
import { useSeasonalEffects } from '../../layoutPrefs';
import { PaneHeader, SettingRow, Switch, Segmented, controlClass, groupClass, inputClass } from './ui';
import { DEFAULT_CLOUD_PERSONA } from '../../../shared/voice.ts';

// Matches the existing Nimbus default; callers can supply a different default without changing the pane.
export const DEFAULT_PERSONA = DEFAULT_CLOUD_PERSONA;
const PRESETS = {
  Cloudy: DEFAULT_CLOUD_PERSONA,
  Friendly: 'Warm and plain. One helpful next step and a clear result.',
  Concise: 'Only what I need to act. No preamble.',
  Formal: 'Professional, precise language and a measured tone.',
  Playful: 'Quick and a little witty when it fits, never at the cost of the answer.',
};

export interface AppearancePaneProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  density: DensityMode;
  onDensityChange: (density: DensityMode) => void;
  titleBar: TitleBarMode;
  onTitleBarChange: (mode: TitleBarMode) => void;
  mascotPersona: string;
  savedPersona: string;
  onPersonaChange: (persona: string) => void;
  onSavePersona: (persona: string) => Promise<void>;
  defaultPersona?: string;
  saving?: boolean;
}

export function AppearancePane({
  theme,
  onThemeChange,
  density,
  onDensityChange,
  titleBar,
  onTitleBarChange,
  mascotPersona,
  savedPersona,
  onPersonaChange,
  onSavePersona,
  defaultPersona = DEFAULT_PERSONA,
  saving = false,
}: AppearancePaneProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = busy || saving;
  const { seasonalEffects, setSeasonalEffects } = useSeasonalEffects();

  return (
    <div className="space-y-6">
      <PaneHeader title="Appearance" hint="" />

      <div className={groupClass}>
        <SettingRow label="Theme">
          <Segmented
            label="Theme preference"
            value={theme}
            onChange={onThemeChange}
            options={[
              { value: 'system', label: 'System', Icon: Monitor },
              { value: 'light', label: 'Light', Icon: Sun },
              { value: 'dark', label: 'Dark', Icon: Moon },
            ]}
          />
        </SettingRow>
        <SettingRow label="Layout">
          <Segmented
            label="Layout"
            value={density}
            onChange={onDensityChange}
            options={[
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'compact', label: 'Compact' },
            ]}
          />
        </SettingRow>
        <SettingRow label="Separate title bar">
          <Switch
            label="Separate title bar"
            checked={titleBar === 'separate'}
            onChange={(checked) => onTitleBarChange(checked ? 'separate' : 'merged')}
          />
        </SettingRow>
        <SettingRow label="Seasonal effects" hint="Snow, petals or leaves by season.">
          <Switch
            label="Seasonal effects"
            checked={seasonalEffects}
            onChange={setSeasonalEffects}
          />
        </SettingRow>
      </div>

      <section aria-labelledby="personality-heading" className="space-y-3">
        <h3 id="personality-heading" className="text-[var(--d-ui-text)] font-medium text-fg">
          Personality
        </h3>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Personality presets">
            {Object.entries(PRESETS).map(([label, persona]) => (
              <button
                key={label}
                type="button"
                disabled={pending}
                aria-pressed={mascotPersona === persona}
                onClick={() => onPersonaChange(persona)}
                className={`${controlClass} cursor-pointer ${
                  mascotPersona === persona ? 'bg-hover text-fg' : 'text-fg-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <textarea
            aria-label="Personality"
            rows={3}
            value={mascotPersona}
            disabled={pending}
            onChange={(event) => onPersonaChange(event.target.value)}
            className={`${inputClass} resize-none`}
          />
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={pending || mascotPersona === defaultPersona}
              onClick={() => onPersonaChange(defaultPersona)}
              className="text-xs text-fg-muted hover:text-fg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              Reset to default
            </button>
            <button
              type="button"
              disabled={pending || mascotPersona === savedPersona}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await onSavePersona(mascotPersona);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not save personality. Try again.');
                } finally {
                  setBusy(false);
                }
              }}
              className={`${controlClass} bg-fg text-canvas cursor-pointer`}
            >
              {pending ? 'Saving…' : 'Save'}
            </button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-danger-text">
              {error}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
