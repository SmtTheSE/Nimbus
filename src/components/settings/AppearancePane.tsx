import React, { useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import type { ThemePreference } from '../../theme';
import { useFontPreset, type DensityMode, type FontPreset, type TitleBarMode } from '../../layoutPrefs';
import { PaneHeader, SettingRow, Switch, Segmented, controlClass, groupClass, inputClass } from './ui';
import { DEFAULT_CLOUD_PERSONA } from '../../../shared/voice.ts';

// Matches the existing Nimbus default; callers can supply a different default without changing the pane.
export const DEFAULT_PERSONA = DEFAULT_CLOUD_PERSONA;
const PRESETS = {
  Cloudy: DEFAULT_CLOUD_PERSONA,
  Friendly: 'Be a warm little cloud. Plain language, one helpful next step, and a clear result.',
  Concise: 'One cute word, then only what I need to act.',
  Formal: 'Keep the one cute word, then professional, precise language and a measured tone.',
  Playful: 'Extra bouncy. Woopie when it works, Ops when it does not, and a little wonder in the result.',
};

const DENSITY_CARDS: Array<{ value: DensityMode; title: string; subtitle: string }> = [
  { value: 'comfortable', title: 'Comfortable', subtitle: 'Roomy spacing and chat previews' },
  { value: 'compact', title: 'Compact', subtitle: 'Single-line list, inline composer' },
];

const FONT_OPTIONS: Array<{ value: FontPreset; label: string; fontFamily: string }> = [
  { value: 'clean', label: 'Clean', fontFamily: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif' },
  { value: 'reading', label: 'Reading', fontFamily: 'Georgia, "Iowan Old Style", "Palatino Linotype", serif' },
  { value: 'system', label: 'System', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
];

/** Miniature mock Nimbus window showing Comfortable vs Compact side by side (D3). */
function DensityPreview({ mode }: { mode: DensityMode }) {
  const compact = mode === 'compact';
  return (
    <div
      aria-hidden
      className="flex h-[108px] w-full overflow-hidden rounded-xl border border-hairline bg-canvas text-left select-none"
    >
      {/* Mini sidebar */}
      <div className={`flex shrink-0 flex-col border-r border-hairline bg-rail ${compact ? 'w-[34%] p-1.5 gap-1' : 'w-[36%] p-2 gap-1.5'}`}>
        {compact ? (
          <>
            <div className="h-2.5 w-full rounded bg-accent-tint px-1 flex items-center">
              <div className="h-1 w-3/4 rounded-full bg-accent/70" />
            </div>
            <div className="h-2.5 w-full rounded px-1 flex items-center">
              <div className="h-1 w-4/5 rounded-full bg-fg-muted/45" />
            </div>
            <div className="h-2.5 w-full rounded px-1 flex items-center">
              <div className="h-1 w-2/3 rounded-full bg-fg-muted/40" />
            </div>
            <div className="h-2.5 w-full rounded px-1 flex items-center">
              <div className="h-1 w-3/4 rounded-full bg-fg-muted/35" />
            </div>
            <div className="h-2.5 w-full rounded px-1 flex items-center">
              <div className="h-1 w-1/2 rounded-full bg-fg-muted/30" />
            </div>
          </>
        ) : (
          <>
            <div className="rounded-md bg-accent-tint p-1.5 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <div className="h-1.5 w-3/5 rounded-full bg-accent/75" />
                <div className="h-1 w-3 shrink-0 rounded-full bg-accent/45" />
              </div>
              <div className="h-1 w-full rounded-full bg-fg-faint/40" />
            </div>
            <div className="rounded-md p-1.5 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <div className="h-1.5 w-2/3 rounded-full bg-fg-muted/50" />
                <div className="h-1 w-3 shrink-0 rounded-full bg-fg-faint/35" />
              </div>
              <div className="h-1 w-2/3 rounded-full bg-fg-faint/35" />
            </div>
            <div className="rounded-md p-1.5 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <div className="h-1.5 w-1/2 rounded-full bg-fg-muted/40" />
                <div className="h-1 w-3 shrink-0 rounded-full bg-fg-faint/30" />
              </div>
              <div className="h-1 w-4/5 rounded-full bg-fg-faint/30" />
            </div>
          </>
        )}
      </div>

      {/* Mini chat + composer */}
      <div className={`flex min-w-0 flex-1 flex-col justify-between ${compact ? 'p-2' : 'p-2.5'}`}>
        <div className={compact ? 'space-y-1.5' : 'space-y-2.5'}>
          {/* Mini user chip */}
          <div className="flex justify-end">
            <div className={`border border-hairline bg-raised ${compact ? 'h-3 w-1/2 rounded-[5px]' : 'h-4 w-3/5 rounded-[7px]'}`} />
          </div>
          {/* Mini bot reply with avatar */}
          <div className={`flex items-start ${compact ? 'gap-1.5' : 'gap-2'}`}>
            <span className={`shrink-0 rounded-full bg-accent/25 ring-1 ring-accent/40 ${compact ? 'h-3 w-3' : 'h-4 w-4'}`} />
            <div className={`min-w-0 flex-1 ${compact ? 'space-y-1 pt-0.5' : 'space-y-1.5 pt-0.5'}`}>
              <div className={`w-full rounded-full bg-fg-muted/45 ${compact ? 'h-1' : 'h-1.5'}`} />
              <div className={`w-4/5 rounded-full bg-fg-muted/35 ${compact ? 'h-1' : 'h-1.5'}`} />
              {compact && <div className="h-1 w-3/5 rounded-full bg-fg-muted/25" />}
            </div>
          </div>
        </div>

        {/* Mini composer */}
        {compact ? (
          <div className="flex h-4 items-center justify-between gap-1 rounded-md border border-hairline bg-input px-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-fg-faint/50" />
            <span className="h-1 flex-1 rounded-full bg-fg-faint/35" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
          </div>
        ) : (
          <div className="rounded-xl border border-hairline bg-input p-1.5 space-y-1.5">
            <div className="h-1.5 w-1/2 rounded-full bg-fg-faint/40" />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-subtle" />
                <span className="h-2.5 w-8 rounded-full bg-raised border border-hairline" />
              </div>
              <span className="h-3 w-3 rounded-full bg-accent" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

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
  const { font, setFont } = useFontPreset();
  const pending = busy || saving;

  return (
    <div className="space-y-6">
      <PaneHeader title="Appearance" hint="How Nimbus looks on this computer." />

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
        <SettingRow label="Font" hint="Typeface used for Nimbus's replies.">
          <div role="radiogroup" aria-label="Font preference" className="inline-flex rounded-full bg-subtle p-0.5">
            {FONT_OPTIONS.map((option, index) => {
              const selected = font === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  style={{ fontFamily: option.fontFamily }}
                  onClick={() => setFont(option.value)}
                  onKeyDown={(event) => {
                    const offset =
                      event.key === 'ArrowRight' || event.key === 'ArrowDown'
                        ? 1
                        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                          ? -1
                          : 0;
                    if (!offset && event.key !== 'Home' && event.key !== 'End') return;
                    event.preventDefault();
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? FONT_OPTIONS.length - 1
                          : (index + offset + FONT_OPTIONS.length) % FONT_OPTIONS.length;
                    setFont(FONT_OPTIONS[next].value);
                    event.currentTarget.parentElement
                      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                      [next]?.focus();
                  }}
                  className={`inline-flex items-center rounded-full px-3 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    selected ? 'bg-raised text-fg shadow-xs' : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </SettingRow>
        <SettingRow label="Separate title bar" hint="Window controls get their own strip at the top.">
          <Switch
            label="Separate title bar"
            checked={titleBar === 'separate'}
            onChange={(checked) => onTitleBarChange(checked ? 'separate' : 'merged')}
          />
        </SettingRow>
      </div>

      {/* Density preview cards (D3) */}
      <section aria-labelledby="density-heading" className="space-y-2.5">
        <h3 id="density-heading" className="text-sm font-semibold text-fg">
          Density
        </h3>
        <div
          role="radiogroup"
          aria-label="Interface density"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          {DENSITY_CARDS.map((card, index) => {
            const selected = density === card.value;
            return (
              <button
                key={card.value}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                data-density-card={card.value}
                onClick={() => onDensityChange(card.value)}
                onKeyDown={(event) => {
                  const offset =
                    event.key === 'ArrowRight' || event.key === 'ArrowDown'
                      ? 1
                      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                        ? -1
                        : 0;
                  if (!offset && event.key !== 'Home' && event.key !== 'End') return;
                  event.preventDefault();
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? DENSITY_CARDS.length - 1
                        : (index + offset + DENSITY_CARDS.length) % DENSITY_CARDS.length;
                  onDensityChange(DENSITY_CARDS[next].value);
                  event.currentTarget.parentElement
                    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                    [next]?.focus();
                }}
                className={`flex flex-col gap-2.5 rounded-2xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                  selected
                    ? 'border-accent bg-accent-tint/35 ring-2 ring-accent'
                    : 'border-hairline bg-surface hover:bg-hover/60'
                }`}
              >
                <DensityPreview mode={card.value} />
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-fg">{card.title}</div>
                    <div className="truncate text-xs text-fg-muted">{card.subtitle}</div>
                  </div>
                  <span
                    aria-hidden
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                      selected
                        ? 'border-accent bg-accent text-on-accent'
                        : 'border-hairline bg-transparent'
                    }`}
                  >
                    {selected && <Check className="h-3 w-3 stroke-[2.5]" />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="personality-heading" className="space-y-3">
        <h3 id="personality-heading" className="text-sm font-semibold text-fg">
          Personality
        </h3>
        <div className="space-y-3 rounded-[var(--d-radius)] border border-hairline bg-surface p-[var(--d-pad-x)] nimbus-density-transition">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Personality presets">
            {Object.entries(PRESETS).map(([label, persona]) => (
              <button
                key={label}
                type="button"
                disabled={pending}
                aria-pressed={mascotPersona === persona}
                onClick={() => onPersonaChange(persona)}
                className={`${controlClass} border border-hairline cursor-pointer ${
                  mascotPersona === persona ? 'bg-raised text-fg' : 'text-fg-muted'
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
            className={`${inputClass} resize-y`}
          />
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={pending || mascotPersona === defaultPersona}
              onClick={() => onPersonaChange(defaultPersona)}
              className="text-xs text-fg-muted underline underline-offset-4 hover:text-fg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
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
              className={`${controlClass} bg-accent text-on-accent hover:bg-accent/90 cursor-pointer`}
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
