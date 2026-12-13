import { AntigravitySetup } from '../AntigravitySetup';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Plug,
  Sparkles,
} from 'lucide-react';
import type {
  AntigravityStatus,
  ModelOption,
  NimbusSettings,
  ProviderId,
} from '../../types';
import type { PlanUsage } from '../../../shared/plan-usage.ts';
import { CloudMascotAvatar } from '../CloudMascotAvatar';
import { PlanUsagePanel } from '../PlanUsageMeter';
import { ChatgptConnect } from '../ChatgptConnect';
import { engineChoices, engineOf, switchEngine } from '../../lib/engines';
import { DetailRow, PaneHeader, Segmented, SelectMenu, SettingRow, Switch, controlClass, groupClass, type SelectMenuOption } from './ui';

export interface SetupChecklistItem {
  label: string;
  /** Why it is worth doing, in a few words. */
  hint: string;
  done: boolean;
  /** What Continue does; guided setup when left out. */
  action?: () => void;
}

export interface AccountPaneProps {
  antigravity: AntigravityStatus | null;
  planUsage?: PlanUsage | null;
  /** The Google account bots run on. */
  accountEmail?: string;
  planConnected?: boolean | null;
  checklist: SetupChecklistItem[];
  provider: ProviderId;
  model: string;
  models: ModelOption[];
  ollamaBaseUrl: string;
  apiKeys: Record<string, string>;
  silentAntigravity: boolean;
  desktopNotifications: boolean;
  onProviderChange: (next: ProviderId) => void;
  onModelChange: (next: string) => void;
  onOllamaBaseUrlChange: (next: string) => void;
  onApiKeyChange: (provider: string, next: string) => void;
  onSilentAntigravityChange: (next: boolean) => void;
  onDesktopNotificationsChange: (next: boolean) => void;
  onPersistSettings: (override?: Partial<NimbusSettings>) => Promise<void>;
  onRegisterAntigravity: () => Promise<void>;
  onRefreshAntigravity: () => Promise<void>;
  onRunGuidedSetup: () => void;
}

const PROVIDER_OPTIONS: SelectMenuOption<ProviderId>[] = [
  { value: 'cli-agy', label: 'Antigravity (background)', hint: 'Runs quietly, no window needed', group: 'On this computer' },
  { value: 'cli-gemini', label: 'Gemini', hint: 'Runs through local Gemini tool', group: 'On this computer' },
  { value: 'cli-codex', label: 'ChatGPT', hint: 'Your ChatGPT plan. The app does not need to be open', group: 'On this computer' },
  { value: 'cli-claude', label: 'Claude', hint: 'Runs through local Claude tool', group: 'On this computer' },
  { value: 'antigravity-pro', label: 'Antigravity', hint: 'Your Google AI plan. The app does not need to be open', group: 'On this computer' },
  { value: 'local', label: 'Nimbus quick mode', hint: 'Fast local actions without cloud', group: 'On this computer' },
  { value: 'ollama', label: 'Ollama', hint: 'Private models on this computer', group: 'On this computer' },
  { value: 'openai', label: 'OpenAI', hint: 'Uses your OpenAI key', group: 'With your own key' },
  { value: 'anthropic', label: 'Anthropic', hint: 'Uses your Anthropic key', group: 'With your own key' },
  { value: 'xai', label: 'xAI', hint: 'Uses your xAI key', group: 'With your own key' },
];

const ANTIGRAVITY_TIER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'fast', label: 'Fast' },
  { value: 'max', label: 'Max' },
];

/** Drops verbose bridge prefixes like "Antigravity App Bridge · " from the visible model label. */
function cleanModelLabel(label: string): string {
  return (label || '').replace(/^Antigravity\s+App\s+Bridge\s*[·•–-]\s*/i, '').trim() || label;
}

/**
 * Resolves which model option to highlight without mutating the saved setting.
 * For `antigravity-pro`, backend/orchestrator.ts routes on 'auto' | 'fast' | 'max'
 * (defaulting legacy/unknown values to 'auto'), while backend/llm-providers.ts still
 * lists legacy flash_lite/flash/pro IDs. For other engines, falls back to the first
 * matching or default option when the saved model belongs to another engine.
 */
function resolveModelPicker(provider: ProviderId, savedModel: string, models: ModelOption[]): {
  options: Array<{ value: string; label: string }>;
  selectedValue: string;
} {
  if (provider === 'antigravity-pro' || provider === 'cli-codex') {
    const selectedValue = savedModel === 'fast' || savedModel === 'max' ? savedModel : 'auto';
    return { options: ANTIGRAVITY_TIER_OPTIONS, selectedValue };
  }
  const options = models.map((m) => ({ value: m.id, label: cleanModelLabel(m.label) }));
  if (!options.length) return { options, selectedValue: savedModel };
  const exact = options.find((o) => o.value === savedModel);
  if (exact) return { options, selectedValue: exact.value };
  const lower = (savedModel || '').trim().toLowerCase();
  const ci = options.find((o) => o.value.toLowerCase() === lower || o.label.toLowerCase() === lower);
  if (ci) return { options, selectedValue: ci.value };
  const def = options.find((o) => o.value === 'default' || o.value === 'auto');
  return { options, selectedValue: def ? def.value : options[0].value };
}

const compactMonoInputClass =
  'w-48 rounded-xl border border-hairline bg-input px-3 py-1.5 font-mono text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint';

export const AccountPane: React.FC<AccountPaneProps> = ({
  antigravity,
  planUsage = null,
  accountEmail = '',
  planConnected = null,
  checklist,
  provider,
  model,
  models,
  ollamaBaseUrl,
  apiKeys,
  silentAntigravity,
  desktopNotifications,
  onProviderChange,
  onModelChange,
  onOllamaBaseUrlChange,
  onApiKeyChange,
  onSilentAntigravityChange,
  onDesktopNotificationsChange,
  onPersistSettings,
  onRegisterAntigravity,
  onRefreshAntigravity,
  onRunGuidedSetup,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedVisible, setSavedVisible] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const savedFadeRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    if (savedFadeRef.current !== null) window.clearTimeout(savedFadeRef.current);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);

  const flashSaved = () => {
    setSavedVisible(true);
    if (savedFadeRef.current !== null) window.clearTimeout(savedFadeRef.current);
    savedFadeRef.current = window.setTimeout(() => setSavedVisible(false), 1600);
  };

  const scheduleAutoSave = (override?: Partial<NimbusSettings>) => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      await onPersistSettings(override);
      flashSaved();
    }, 180);
  };

  const saveImmediately = async (override?: Partial<NimbusSettings>) => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    await onPersistSettings(override);
    flashSaved();
  };

  const nextStep = checklist.find((item) => !item.done);
  // Away from Antigravity, what runs the bots is the point of the page
  const [more, setMore] = useState(provider !== 'antigravity-pro' && provider !== 'cli-agy');
  const isConnected = Boolean(antigravity?.ready);
  const [chatgptReady, setChatgptReady] = useState(false);
  useEffect(() => {
    void window.nimbus?.chatgptStatus?.().then((s) => setChatgptReady(Boolean(s?.signedIn))).catch(() => {});
  }, [provider]);
  const engines = engineChoices({ antigravity: isConnected, chatgpt: chatgptReady });
  const engine = engineOf(provider);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');
  const switchAccount = async () => {
    if (switching || !window.confirm('Switch Google account? You’ll be signed out, then choose another account in your browser.')) return;
    setSwitching(true);
    setSwitchError('');
    const res = await window.nimbus?.switchAntigravityAccount?.().catch(() => null);
    await onRefreshAntigravity().catch(() => {});
    setSwitching(false);
    if (!res?.ok) setSwitchError(res?.error ?? 'Restart Nimbus, then try again.');
  };

  return (
    <div className="space-y-4">
      <PaneHeader title="General" hint="" />

      {/* What is left to set up: one step at a time (gone once all are done) */}
      {nextStep && (
        <ol aria-label="Set up Nimbus" className="space-y-1 pb-2" data-testid="setup-progress-row">
          {checklist.map((item, i) => (
            <li key={item.label} className={`flex items-center gap-3 ${item === nextStep ? 'min-h-[52px]' : 'min-h-[34px]'}`}>
              <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] tabular-nums ${item === nextStep ? 'bg-fg text-canvas' : 'text-fg-faint'}`}>
                {item.done ? <Check className="h-4 w-4 stroke-[2]" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className={`truncate text-sm ${item === nextStep ? 'font-medium text-fg' : 'text-fg-muted'}`}>
                  {item.label}
                  {item.done && <span className="sr-only">, done</span>}
                </div>
                {item === nextStep && <div className="truncate text-xs text-fg-muted">{item.hint}</div>}
              </div>
              {item === nextStep && (
                <button type="button" onClick={item.action ?? onRunGuidedSetup} className={`${controlClass} bg-fg text-canvas cursor-pointer`}>
                  Continue
                </button>
              )}
            </li>
          ))}
        </ol>
      )}

      {/* Group 1: Connection */}
      {checklist[0]?.done !== false && (
      <div className={groupClass}>
        <div className="flex min-h-14 items-center justify-between gap-3 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-hairline bg-raised"
              aria-hidden
            >
              <CloudMascotAvatar bare staticBody size={22} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-fg">Antigravity</div>
              <div className={`truncate text-xs ${switchError || switching ? 'text-fg-muted' : isConnected ? 'text-fg-muted' : 'font-medium text-warning-text'}`}>
                {switching ? 'Finish in your browser' : switchError ? switchError : isConnected ? accountEmail || 'Connected' : antigravity ? 'Not connected' : 'Checking…'}
              </div>
            </div>
          </div>

          <div ref={menuRef} className="relative flex shrink-0 items-center gap-1">
            {isConnected && (
              <button type="button" disabled={switching} onClick={() => void switchAccount()} className="rounded-full px-3 py-1.5 text-xs font-medium text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer disabled:cursor-default">
                {switching ? 'Switching…' : 'Switch account'}
              </button>
            )}
            <button
              type="button"
              aria-label="Connection options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              <MoreHorizontal className="h-4 w-4 stroke-[1.75]" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Connection actions"
                className="[--menu-origin:top_right] absolute right-0 top-full mt-1 z-30 w-52 rounded-2xl border border-hairline bg-surface p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void onRegisterAntigravity();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Plug className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
                  <span>Re-sync connection</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onRunGuidedSetup();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
                  <span>Run guided setup</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {!isConnected && (provider === 'antigravity-pro' || provider === 'cli-agy') && <AntigravitySetup status={antigravity} onRefresh={onRefreshAntigravity} />}

      <div className={groupClass}>
        <ChatgptConnect
          active={provider === 'cli-codex'}
          onUse={() => {
            onProviderChange('cli-codex');
            onModelChange('auto');
            void saveImmediately({ provider: 'cli-codex', model: 'auto' });
          }}
        />
      </div>

      {/* Group 2: Plan usage (slim PlanUsagePanel inside grouped card) */}
      <div className="empty:hidden">
        {(isConnected || planUsage) && <PlanUsagePanel usage={planUsage} connected={planConnected} />}
      </div>

      {/* Group 3: Model, Provider & collapsible Advanced */}
      <div className={groupClass}>
        {engines.length > 1 && engine && (
          <SettingRow label="Runs on" hint="Your bots use this plan. Switch any time.">
            <Segmented
              label="Runs on"
              value={engine}
              options={engines.map((e) => ({ value: e.id, label: e.label }))}
              onChange={(next) => {
                const s = switchEngine(next as ProviderId, model);
                onProviderChange(s.provider);
                onModelChange(s.model);
                void saveImmediately(s);
              }}
            />
          </SettingRow>
        )}
        <SettingRow label="Model">
          <span
            aria-live="polite"
            className={`inline-flex items-center gap-1 text-xs text-success-text transition-opacity duration-200 ${
              savedVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[2]" />
            <span>Saved</span>
          </span>
          {(() => {
            const resolved = resolveModelPicker(provider, model, models);
            if (resolved.options.length > 0 && resolved.options.length <= 4) {
              return (
                <Segmented
                  label="Model"
                  value={resolved.selectedValue}
                  options={resolved.options}
                  onChange={(next) => {
                    onModelChange(next);
                    scheduleAutoSave({ model: next });
                  }}
                />
              );
            }
            if (resolved.options.length > 4) {
              return (
                <SelectMenu
                  label="Model"
                  value={resolved.selectedValue}
                  options={resolved.options}
                  onChange={(next) => {
                    onModelChange(next);
                    scheduleAutoSave({ model: next });
                  }}
                  className="max-w-[240px]"
                />
              );
            }
            return (
              <input
                aria-label="Model"
                value={model}
                onChange={(e) => onModelChange(e.target.value)}
                onBlur={() => void saveImmediately({ model })}
                placeholder="Model name"
                className={compactMonoInputClass}
              />
            );
          })()}
        </SettingRow>

        <SettingRow
          label="Desktop notifications"
          hint="Tell me when a bot finishes."
        >
          <Switch
            checked={desktopNotifications}
            label="Desktop notifications"
            onChange={(next) => {
              onDesktopNotificationsChange(next);
              void saveImmediately({ desktopNotifications: next });
            }}
          />
        </SettingRow>
        <DetailRow label="More options" open={more} onToggle={() => setMore((v) => !v)}>
          <div className={groupClass}>
        {PROVIDER_OPTIONS.length > 1 && (
          <SettingRow label="Runs on">
            <SelectMenu
              label="Runs on"
              value={provider}
              options={PROVIDER_OPTIONS}
              onChange={(next) => {
                onProviderChange(next);
                scheduleAutoSave({ provider: next });
              }}
              className="max-w-[240px]"
              menuWidthClass="min-w-[270px] max-w-[320px]"
            />
          </SettingRow>
        )}

        {['xai', 'anthropic', 'openai'].includes(provider) && (
          <SettingRow label={`${PROVIDER_OPTIONS.find((o) => o.value === provider)?.label || provider} key`}>
            <input
              type="password"
              aria-label={`${PROVIDER_OPTIONS.find((o) => o.value === provider)?.label || provider} key`}
              value={apiKeys[provider] || ''}
              onChange={(e) => onApiKeyChange(provider, e.target.value)}
              onBlur={() => void saveImmediately({ apiKeys })}
              placeholder="Paste key…"
              className={compactMonoInputClass}
            />
          </SettingRow>
        )}

        {provider === 'ollama' && (
          <SettingRow label="Ollama address">
            <input
              aria-label="Ollama address"
              value={ollamaBaseUrl}
              onChange={(e) => onOllamaBaseUrlChange(e.target.value)}
              onBlur={() => void saveImmediately({ ollamaBaseUrl })}
              placeholder="http://localhost:11434"
              className={compactMonoInputClass}
            />
          </SettingRow>
        )}

        {/* Silent background execution & OS notifications */}
        <SettingRow
          label="Run Antigravity quietly"
          hint={
            antigravity?.externalStopHooks && antigravity.externalStopHooks.length > 0
              ? `Keeps Antigravity's window and sounds out of the way. ${antigravity.externalStopHooks.join(', ')} may still play a sound when a reply finishes; turn that off in its own settings.`
              : 'Keeps its window and sounds out of the way.'
          }
        >
          <Switch
            checked={silentAntigravity}
            label="Run Antigravity quietly"
            onChange={(next) => {
              onSilentAntigravityChange(next);
              void saveImmediately({ silentAntigravity: next });
            }}
          />
        </SettingRow>
          </div>
        </DetailRow>
      </div>
    </div>
  );
};
