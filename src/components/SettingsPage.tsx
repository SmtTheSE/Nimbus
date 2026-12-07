/// <reference types="vite/client" />
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  User,
  Users,
  Plug,
  Clock,
  Palette,
  Shield,
  Sparkles,
  Smartphone,
  Mic,
} from 'lucide-react';
import { ConnectorDirectory } from './ConnectorDirectory';
import type {
  AntigravityStatus,
  InstallStatus,
  McpSnapshot,
  ModelOption,
  NimbusSettings,
  PermissionsStatus,
  Project,
  ProviderId,
  Routine,
  SafetyMode,
} from '../types';
import type { PlanUsage } from '../../shared/plan-usage.ts';
import type { Schedule } from '../../shared/schedule.ts';
import { useTheme } from '../theme';
import { useDensity, useTitleBarMode } from '../layoutPrefs';
import { PermissionsPanel } from './PermissionsPanel';
import { AutonomyToggle } from './AutonomyToggle';
import { ApprovalGateToggle } from './ApprovalGateToggle';
import { RoutinesPane } from './settings/RoutinesPane';
import { AppearancePane } from './settings/AppearancePane';
import { AccountPane } from './settings/AccountPane';
import { BotsPane } from './settings/BotsPane';
import { VoicePane } from './settings/VoicePane';
import { PhoneRemotePanel } from './PhoneRemotePanel';

export type SettingsSection =
  | 'account'
  | 'bots'
  | 'mcp'
  | 'routines'
  | 'appearance'
  | 'permissions'
  | 'phone'
  | 'voice'
  | 'mascot';

interface SectionDef {
  id: SettingsSection;
  label: string;
  keywords: string;
  Icon: typeof User;
}

const SECTIONS: SectionDef[] = [
  { id: 'account', label: 'Account', keywords: 'antigravity pro provider model api key ollama login setup checklist', Icon: User },
  { id: 'bots', label: 'Bots', keywords: 'bots library projects agents configure add create', Icon: Users },
  { id: 'mcp', label: 'Connected apps', keywords: 'mcp servers integrations google docs gmail calendar tools import apps', Icon: Plug },
  { id: 'routines', label: 'Routines', keywords: 'routines schedule background runner daily cron automation', Icon: Clock },
  { id: 'appearance', label: 'Appearance', keywords: 'theme light dark system density compact comfortable voice persona', Icon: Palette },
  { id: 'permissions', label: 'Permissions', keywords: 'permissions safety guard approval always ask never lock', Icon: Shield },
  { id: 'voice', label: 'Voice', keywords: 'voice speech dictation microphone mic whisper offline transcribe language model', Icon: Mic },
  { id: 'phone', label: 'Phone', keywords: 'phone remote telegram mobile wifi qr control away voice mic audio gemini live talk speech', Icon: Smartphone },
  { id: 'mascot', label: 'Mascot', keywords: 'mascot cloud avatar customize look accessories', Icon: Sparkles },
];

/** Rows inside each pane, so search can point at the exact setting (label shown, words only matched). */
const SETTING_ROWS: { section: SettingsSection; label: string; words?: string }[] = [
  { section: 'account', label: 'Antigravity connection', words: 'sign in account plan re-sync' },
  { section: 'account', label: 'Finish setup', words: 'checklist guided setup onboarding' },
  { section: 'account', label: 'Plan usage', words: 'quota limit credits' },
  { section: 'account', label: 'Model', words: 'fast max auto smart' },
  { section: 'account', label: 'Runs on', words: 'engine provider gemini claude openai ollama local' },
  { section: 'account', label: 'Your own key', words: 'api key openai anthropic' },
  { section: 'account', label: 'Run Antigravity quietly', words: 'silent background headless' },
  { section: 'account', label: 'Desktop notifications', words: 'banners alerts os' },
  { section: 'account', label: 'Antigravity address', words: 'advanced ls language server csrf access code' },
  { section: 'bots', label: 'Your bots', words: 'add create configure library' },
  { section: 'bots', label: 'On its own', words: 'standing permission send email messages calendar invites daily limit without asking' },
  { section: 'bots', label: 'Done on its own today', words: 'log history sent' },
  { section: 'mcp', label: 'Connected apps', words: 'mcp servers tools gmail docs calendar drive' },
  { section: 'mcp', label: 'Add an app', words: 'mcp server connect import' },
  { section: 'routines', label: 'New routine', words: 'schedule daily weekdays every hour folder' },
  { section: 'routines', label: 'Keep working when Nimbus is closed', words: 'background runner' },
  { section: 'appearance', label: 'Theme', words: 'light dark system' },
  { section: 'appearance', label: 'Separate title bar', words: 'window controls' },
  { section: 'appearance', label: 'Seasonal effects', words: 'snow petals leaves' },
  { section: 'appearance', label: 'Density', words: 'compact comfortable spacing' },
  { section: 'appearance', label: 'Personality', words: 'persona voice tone' },
  { section: 'permissions', label: 'Ask before acting', words: 'autonomous away' },
  { section: 'permissions', label: 'Computer control', words: 'guard safety confirm' },
  { section: 'permissions', label: 'On this computer', words: 'files commands shell mail messages screen always ask never device' },
  { section: 'permissions', label: 'Allow full access', words: 'full desktop' },
  { section: 'permissions', label: 'Ask before sending, sharing or publishing', words: 'approval gate hook' },
  { section: 'permissions', label: 'Push code to GitHub', words: 'git push github' },
  { section: 'permissions', label: 'Recent decisions', words: 'log blocked asked allowed' },
  { section: 'phone', label: 'Telegram', words: 'remote bot token pair' },
  { section: 'phone', label: 'Voice', words: 'mic speech dictation whisper gemini key' },
  { section: 'phone', label: 'Phone page on this Wi-Fi', words: 'qr code mobile' },
  { section: 'mascot', label: 'Mascot look', words: 'shape colour name avatar' },
];

const matches = (q: string, ...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ').toLowerCase().includes(q);

interface Props {
  open: boolean;
  initialSection?: SettingsSection;
  onClose: () => void;
  platform: string;
  settings: NimbusSettings;
  modelCatalog: Record<string, ModelOption[]>;
  antigravity: AntigravityStatus | null;
  install: InstallStatus | null;
  permissions: PermissionsStatus | null;
  projects: Project[];
  activeProject: Project;
  mcp: McpSnapshot;
  routines: Routine[];
  hasSentMessage: boolean;
  onSaveSettings: (patch: Partial<NimbusSettings>) => Promise<void>;
  onRegisterAntigravity: () => Promise<void>;
  onLaunchAntigravity: () => Promise<void>;
  onOpenOnboarding: () => void;
  onOpenBotLibrary: () => void;
  onOpenBotMascot?: () => void;
  onConfigureBot: (botId: string) => Promise<void>;
  onOpenAddMcp: () => void;
  onImportMcp: (source: 'antigravity' | 'claude') => Promise<void>;
  onSetAntigravityMcp: (id: string, connected: boolean) => Promise<void>;
  mcpBusyId: string | null;
  onToggleServer: (serverId: string, enabled: boolean) => Promise<void>;
  onReconnectServer: (serverId: string) => Promise<void>;
  onRemoveServer: (serverId: string) => void;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
  onCreateRoutine: (payload: { name: string; prompt: string; schedule: Schedule; enabled: boolean }) => Promise<void>;
  onToggleRoutine: (id: string, enabled: boolean) => Promise<void>;
  onRunRoutine: (id: string) => Promise<void>;
  onRemoveRoutine: (id: string) => void;
  planUsage?: PlanUsage | null;
  planConnected?: boolean | null;
}

export const SettingsPage: React.FC<Props> = ({
  open,
  initialSection = 'account',
  onClose,
  platform,
  settings,
  modelCatalog,
  antigravity,
  install,
  permissions,
  projects,
  activeProject,
  mcp,
  routines,
  hasSentMessage,
  onSaveSettings,
  onRegisterAntigravity,
  onLaunchAntigravity,
  onOpenOnboarding,
  onOpenBotLibrary,
  onOpenBotMascot,
  onConfigureBot,
  onOpenAddMcp,
  onImportMcp,
  onSetAntigravityMcp,
  mcpBusyId,
  onToggleServer,
  onReconnectServer,
  onRemoveServer,
  onUpdateProject,
  onCreateRoutine,
  onToggleRoutine,
  onRunRoutine,
  onRemoveRoutine,
  planUsage = null,
  planConnected = null,
}) => {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // Account/Model draft state
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [safetyMode, setSafetyMode] = useState<SafetyMode>(settings.safetyMode);
  const [mascotVoice, setMascotVoice] = useState(settings.mascotVoice);
  const [mascotPersona, setMascotPersona] = useState(settings.mascotPersona);
  const [silentAntigravity, setSilentAntigravity] = useState(settings.silentAntigravity !== false);
  const [desktopNotifications, setDesktopNotifications] = useState(settings.desktopNotifications === true);
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(settings.ollamaBaseUrl);
  const [lsAddress, setLsAddress] = useState(settings.antigravityLsAddress || '');
  const [csrfToken, setCsrfToken] = useState(settings.antigravityCsrfToken || '');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(settings.apiKeys || {});
  const [saving, setSaving] = useState(false);

  // Routine creator state
  const [rtnName, setRtnName] = useState('');
  const [rtnPrompt, setRtnPrompt] = useState('');
  const [rtnSchedule, setRtnSchedule] = useState<Schedule | null>({ kind: 'every', minutes: 30 });

  const { theme, setTheme } = useTheme();
  const { density, setDensity } = useDensity();
  const { titleBar, setTitleBar } = useTitleBarMode();

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setQuery('');
    setProvider(settings.provider);
    setModel(settings.model);
    setSafetyMode(settings.safetyMode);
    setMascotVoice(settings.mascotVoice);
    setMascotPersona(settings.mascotPersona);
    setOllamaBaseUrl(settings.ollamaBaseUrl);
    setLsAddress(settings.antigravityLsAddress || '');
    setCsrfToken(settings.antigravityCsrfToken || '');
    setApiKeys(settings.apiKeys || {});
  }, [open, initialSection, settings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const rowResults = useMemo(() => (q ? SETTING_ROWS.filter((r) => matches(q, r.label, r.words)) : []), [q]);
  const filteredSections = useMemo(() => {
    if (!q) return SECTIONS;
    return SECTIONS.filter((s) => matches(q, s.label, s.keywords) || rowResults.some((r) => r.section === s.id));
  }, [q, rowResults]);
  const goTo = (id: SettingsSection) => {
    setSection(id);
    setQuery('');
  };

  useEffect(() => {
    if (filteredSections.length > 0 && !filteredSections.some((s) => s.id === section)) {
      setSection(filteredSections[0].id);
    }
  }, [filteredSections, section]);

  if (!open) return null;

  const isMac = platform === 'darwin';
  const models = modelCatalog[provider] || [];

  const handleProviderChange = (next: ProviderId) => {
    setProvider(next);
    const first = modelCatalog[next]?.[0]?.id;
    if (first) setModel(first);
  };

  const persistSettings = async (override?: Partial<NimbusSettings>) => {
    setSaving(true);
    try {
      await onSaveSettings({
        provider,
        model,
        safetyMode,
        mascotVoice,
        mascotPersona,
        ollamaBaseUrl,
        antigravityLsAddress: lsAddress.trim(),
        antigravityCsrfToken: csrfToken.trim(),
        apiKeys,
        silentAntigravity,
        desktopNotifications,
        ...override,
      });
    } finally {
      setSaving(false);
    }
  };

  const checklist = [
    { label: 'Connect Antigravity account', done: Boolean(antigravity?.ready || antigravity?.mcpRegistered) },
    { label: isMac ? 'Install Nimbus to Applications' : 'Install Nimbus on Windows', done: Boolean(install?.appInstalled) },
    { label: 'Permissions ready', done: !isMac || Boolean(permissions?.accessibility && permissions?.screenRecording) },
    { label: 'Send your first message', done: hasSentMessage },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-fg/20 backdrop-blur-sm p-3 sm:p-6 animate-nimbus-hud-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[min(86vh,720px)] w-[min(920px,100%)] flex-col overflow-hidden rounded-[26px] border border-hairline bg-surface text-fg shadow-2xl">
        {/* Top bar with search */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-3.5">
          <h2 className="text-base font-semibold tracking-tight text-fg">Settings</h2>
          <div className="flex flex-1 max-w-sm items-center gap-2 rounded-full border border-hairline bg-input px-3.5 py-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint">
            <Search aria-hidden className="h-4 w-4 shrink-0 text-fg-muted stroke-[1.75]" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && q) {
                  e.preventDefault();
                  const first = rowResults[0]?.section || filteredSections[0]?.id;
                  if (first) goTo(first);
                } else if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              placeholder="Search settings…"
              aria-label="Search settings"
              className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="rounded-full p-0.5 text-fg-muted hover:text-fg cursor-pointer"
              >
                <X className="h-3.5 w-3.5 stroke-[1.75]" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
          >
            <X className="h-4 w-4 stroke-[1.75]" />
          </button>
        </div>

        {/* Body: Left section nav + Right content */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-hairline bg-rail p-2.5 sm:w-52 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r"
          >
            {filteredSections.map((s) => {
              const Icon = s.Icon;
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => goTo(s.id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    active
                      ? 'bg-accent-tint text-accent-text font-semibold'
                      : 'text-fg-muted hover:bg-hover hover:text-fg'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 stroke-[1.75]" />
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
            {filteredSections.length === 0 && (
              <p className="px-3 py-4 text-xs text-fg-muted">No matching settings.</p>
            )}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
            {q && (
              <section aria-label="Search results" className="space-y-2">
                <div className="text-xs font-medium text-fg-muted" aria-live="polite">
                  {rowResults.length || filteredSections.length
                    ? `${rowResults.length || filteredSections.length} ${(rowResults.length || filteredSections.length) === 1 ? 'match' : 'matches'}`
                    : `Nothing matches “${query.trim()}”.`}
                </div>
                {(rowResults.length > 0 || filteredSections.length > 0) && (
                  <div className="nimbus-setting-group divide-y divide-hairline">
                    {(rowResults.length
                      ? rowResults
                      : filteredSections.map((sec) => ({ section: sec.id, label: sec.label, words: '' }))
                    ).map((r) => {
                      const sec = SECTIONS.find((x) => x.id === r.section)!;
                      const Icon = sec.Icon;
                      return (
                        <button
                          key={`${r.section}-${r.label}`}
                          type="button"
                          onClick={() => goTo(r.section)}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent cursor-pointer"
                        >
                          <Icon aria-hidden className="h-4 w-4 shrink-0 stroke-[1.75] text-fg-muted" />
                          <span className="min-w-0 flex-1 truncate text-[var(--d-ui-text)] font-medium text-fg">{r.label}</span>
                          <span className="shrink-0 text-xs text-fg-muted">{sec.label} ›</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
            {!q && section === 'account' && (
              <AccountPane
                antigravity={antigravity}
                planUsage={planUsage}
                planConnected={planConnected}
                checklist={checklist}
                provider={provider}
                model={model}
                models={models}
                lsAddress={lsAddress}
                csrfToken={csrfToken}
                ollamaBaseUrl={ollamaBaseUrl}
                apiKeys={apiKeys}
                silentAntigravity={silentAntigravity}
                desktopNotifications={desktopNotifications}
                onProviderChange={handleProviderChange}
                onModelChange={setModel}
                onLsAddressChange={setLsAddress}
                onCsrfTokenChange={setCsrfToken}
                onOllamaBaseUrlChange={setOllamaBaseUrl}
                onApiKeyChange={(p, next) => setApiKeys({ ...apiKeys, [p]: next })}
                onSilentAntigravityChange={setSilentAntigravity}
                onDesktopNotificationsChange={setDesktopNotifications}
                onPersistSettings={(override) => {
                  const nextProvider = override?.provider;
                  const firstModel = nextProvider && !override?.model ? modelCatalog[nextProvider]?.[0]?.id : undefined;
                  return persistSettings({ ...override, ...(firstModel ? { model: firstModel } : {}) });
                }}
                onRegisterAntigravity={onRegisterAntigravity}
                onLaunchAntigravity={onLaunchAntigravity}
                onRunGuidedSetup={() => {
                  onClose();
                  onOpenOnboarding();
                }}
              />
            )}

            {!q && section === 'bots' && (
              <BotsPane
                projects={projects}
                onAddBot={() => {
                  onClose();
                  onOpenBotLibrary();
                }}
                onConfigureBot={async (botId) => {
                  await onConfigureBot(botId);
                  onClose();
                }}
                onCustomizeMascot={
                  onOpenBotMascot
                    ? () => {
                        onClose();
                        onOpenBotMascot();
                      }
                    : undefined
                }
              />
            )}

            {!q && section === 'mcp' && (
              <ConnectorDirectory
                mcp={mcp}
                integrations={antigravity?.integrations || []}
                mcpOptions={antigravity?.mcpOptions || []}
                disabledIntegrationIds={activeProject.disabledIntegrationIds || []}
                busyId={mcpBusyId}
                onToggleServer={onToggleServer}
                onReconnectServer={onReconnectServer}
                onRemoveServer={onRemoveServer}
                onToggleIntegration={(integrationId, enabled) => {
                  const cur = new Set(activeProject.disabledIntegrationIds || []);
                  if (enabled) cur.delete(integrationId);
                  else cur.add(integrationId);
                  void onUpdateProject({ disabledIntegrationIds: Array.from(cur) });
                }}
                onSetAntigravityMcp={onSetAntigravityMcp}
                onOpenAddMcp={onOpenAddMcp}
                onImportMcp={onImportMcp}
              />
            )}

            {!q && section === 'routines' && (
              <RoutinesPane
                routines={routines}
                name={rtnName}
                prompt={rtnPrompt}
                schedule={rtnSchedule}
                onNameChange={setRtnName}
                onPromptChange={setRtnPrompt}
                onScheduleChange={setRtnSchedule}
                onCreateRoutine={onCreateRoutine}
                onUpdateRoutine={(id, patch) => {
                  if (!window.nimbus) throw new Error('Routine editing is unavailable. Reopen Nimbus and try again.');
                  return window.nimbus.updateRoutine(id, patch);
                }}
                onTestRoutine={(id) => {
                  if (!window.nimbus) throw new Error('Routine testing is unavailable. Reopen Nimbus and try again.');
                  return window.nimbus.testRoutine(id);
                }}
                onToggleRoutine={onToggleRoutine}
                onRunRoutine={onRunRoutine}
                onRemoveRoutine={onRemoveRoutine}
              />
            )}

            {!q && section === 'appearance' && (
              <AppearancePane
                theme={theme}
                onThemeChange={setTheme}
                density={density}
                onDensityChange={setDensity}
                titleBar={titleBar}
                onTitleBarChange={setTitleBar}
                mascotPersona={mascotPersona}
                savedPersona={settings.mascotPersona}
                onPersonaChange={setMascotPersona}
                onSavePersona={(persona) => onSaveSettings({ mascotPersona: persona })}
                saving={saving}
              />
            )}

            {!q && section === 'voice' && <VoicePane />}

            {!q && section === 'permissions' && (
              <div className="space-y-4">
                <AutonomyToggle />
                <section className="space-y-2">
                  <div className="text-xs font-semibold text-fg-muted">Computer control</div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'smart', title: 'Ask for changes', sub: 'Asks before it changes files or runs commands' },
                      { id: 'auto', title: "Don't ask", sub: 'Does it all without asking' },
                      { id: 'strict', title: 'Ask for everything', sub: 'Asks before every step' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSafetyMode(opt.id as SafetyMode);
                          void persistSettings({ safetyMode: opt.id as SafetyMode });
                        }}
                        className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                          safetyMode === opt.id
                            ? 'border-accent bg-accent text-on-accent'
                            : 'border-hairline bg-raised text-fg-muted hover:text-fg'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.title}</div>
                        <div className={`text-xs ${safetyMode === opt.id ? 'text-on-accent/80' : 'text-fg-muted'}`}>
                          {opt.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
                <PermissionsPanel />
                <ApprovalGateToggle />
              </div>
            )}

            {!q && section === 'phone' && <PhoneRemotePanel />}

            {!q && section === 'mascot' && (
              <div className="rounded-2xl border border-hairline bg-raised px-4 py-3.5 flex items-center justify-between gap-3">
                <span className="text-xs text-fg-muted">Mascot looks are edited from Bots</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    (onOpenBotMascot || onOpenBotLibrary)();
                  }}
                  className="shrink-0 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  Open Bots → Mascot
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
