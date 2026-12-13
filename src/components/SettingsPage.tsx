import { MascotCustomizer } from './MascotCustomizer';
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
  KeyRound,
  Shield,
  Sparkles,
  Smartphone,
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
import { usePresence } from '../lib/motion';
import { useDensity, useTitleBarMode } from '../layoutPrefs';
import { PermissionsPane } from './settings/PermissionsPane';
import { VaultPane } from './settings/VaultPane';
import { RoutinesPane } from './settings/RoutinesPane';
import { AppearancePane } from './settings/AppearancePane';
import { DesktopRows } from './settings/DesktopRows';
import { AccountPane } from './settings/AccountPane';
import { PaneHeader } from './settings/ui';
import { BotsPane } from './settings/BotsPane';
import { PhoneRemotePanel } from './PhoneRemotePanel';

export type SettingsSection =
  | 'account'
  | 'bots'
  | 'mcp'
  | 'routines'
  | 'appearance'
  | 'permissions'
  | 'vault'
  | 'phone'
  | 'mascot';

interface SectionDef {
  id: SettingsSection;
  label: string;
  keywords: string;
  Icon: typeof User;
}

const SECTIONS: SectionDef[] = [
  { id: 'account', label: 'General', keywords: 'antigravity pro provider model api key ollama login setup checklist', Icon: User },
  { id: 'bots', label: 'Bots', keywords: 'bots library projects agents configure add create', Icon: Users },
  { id: 'mcp', label: 'Connected apps', keywords: 'mcp servers integrations google docs gmail calendar tools import apps', Icon: Plug },
  { id: 'routines', label: 'Routines', keywords: 'routines schedule background runner daily cron automation', Icon: Clock },
  { id: 'permissions', label: 'Permissions', keywords: 'permissions safety guard approval always ask never lock', Icon: Shield },
  { id: 'vault', label: 'Vault', keywords: 'vault passwords logins cards payments contact info saved sign in', Icon: KeyRound },
  { id: 'phone', label: 'Phone', keywords: 'phone remote telegram mobile wifi qr control away voice mic audio gemini live talk speech', Icon: Smartphone },
  { id: 'appearance', label: 'Appearance', keywords: 'theme light dark system density compact comfortable voice persona', Icon: Palette },
  { id: 'mascot', label: 'Mascot', keywords: 'mascot cloud avatar customize look accessories', Icon: Sparkles },
];

/** Rows inside each pane, so search can point at the exact setting (label shown, words only matched). */
const SETTING_ROWS: { section: SettingsSection; label: string; words?: string }[] = [
  { section: 'account', label: 'Antigravity connection', words: 'sign in account plan re-sync' },
  { section: 'account', label: 'Finish setup', words: 'checklist guided setup onboarding' },
  { section: 'account', label: 'Plan usage', words: 'quota limit credits' },
  { section: 'account', label: 'Model', words: 'fast max auto smart' },
  { section: 'account', label: 'Ask about highlighted text', words: 'selection shortcut hotkey paste back rewrite explain' },
  { section: 'account', label: 'Show me where to click', words: 'show me shortcut hotkey guide point screen help' },
  { section: 'account', label: 'While you were away', words: 'away recap catch up back summary' },
  { section: 'account', label: 'Runs on', words: 'engine provider gemini claude openai ollama local' },
  { section: 'account', label: 'Your own key', words: 'api key openai anthropic' },
  { section: 'account', label: 'Run Antigravity quietly', words: 'silent background headless' },
  { section: 'account', label: 'Desktop notifications', words: 'banners alerts os' },
  { section: 'account', label: 'More options', words: 'advanced' },
  { section: 'bots', label: 'Your bots', words: 'add create configure library' },
  { section: 'permissions', label: 'Send without asking', words: 'standing permission send email messages calendar invites daily limit without asking' },
  { section: 'permissions', label: 'Sent without asking today', words: 'log history sent' },
  { section: 'mcp', label: 'Connected apps', words: 'mcp servers tools gmail docs calendar drive' },
  { section: 'mcp', label: 'Give apps to bots', words: 'mcp all bots bulk access connect every bot at once turn on' },
  { section: 'mcp', label: 'Accounts for Gmail, Drive and other apps', words: 'gmail drive calendar docs sheets google account sign in multiple second another add' },
  { section: 'mcp', label: 'Add an app', words: 'mcp server connect import' },
  { section: 'routines', label: 'New routine', words: 'schedule daily weekdays every hour folder' },
  { section: 'routines', label: 'Keep working when Nimbus is closed', words: 'background runner' },
  { section: 'appearance', label: 'Theme', words: 'light dark system' },
  { section: 'appearance', label: 'Separate title bar', words: 'window controls' },
  { section: 'appearance', label: 'Seasonal effects', words: 'snow petals leaves' },
  { section: 'appearance', label: 'Layout', words: 'compact comfortable spacing' },
  { section: 'appearance', label: 'Personality', words: 'persona voice tone' },
  { section: 'permissions', label: 'When bots ask you', words: 'autonomous ask before acting' },
  { section: 'permissions', label: 'What bots can do', words: 'files commands shell mail messages screen always ask never device' },
  { section: 'permissions', label: 'Allow everything on this computer', words: 'full desktop' },
  { section: 'permissions', label: 'Ask before sending or sharing', words: 'approval gate hook' },
  { section: 'permissions', label: 'Push code to GitHub', words: 'git push github' },
  { section: 'permissions', label: 'Recent decisions', words: 'log blocked asked allowed' },
  { section: 'vault', label: 'Saved logins', words: 'password username vault sign in two-factor authenticator' },
  { section: 'vault', label: 'Saved cards', words: 'credit debit payment' },
  { section: 'vault', label: 'Contact info', words: 'address phone email shipping' },
  { section: 'vault', label: 'Import passwords', words: 'csv chrome safari 1password bitwarden lastpass firefox' },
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
  onRefreshAntigravity: () => Promise<void>;
  onOpenOnboarding: () => void;
  onInstallApp: () => Promise<void>;
  onCheckPermissions: () => Promise<void>;
  onOpenBotLibrary: () => void;
  onOpenBotMascot?: () => void;
  onConfigureBot: (botId: string) => Promise<void>;
  onDeleteBot?: (botId: string) => Promise<void>;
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
  accountEmail?: string;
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
  onRefreshAntigravity,
  onOpenOnboarding,
  onInstallApp,
  onCheckPermissions,
  onOpenBotLibrary,
  onOpenBotMascot,
  onConfigureBot,
  onDeleteBot,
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
  accountEmail = '',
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
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(settings.apiKeys || {});
  const [saving, setSaving] = useState(false);

  // Routine creator state
  const [rtnName, setRtnName] = useState('');
  const [rtnPrompt, setRtnPrompt] = useState('');
  const [rtnSchedule, setRtnSchedule] = useState<Schedule | null>({ kind: 'every', minutes: 30 });

  const presence = usePresence(open);
  const { theme, setTheme } = useTheme();
  const { density, setDensity } = useDensity();
  const { titleBar, setTitleBar } = useTitleBarMode();

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setQuery('');
  }, [open, initialSection]);

  // Every app update brings a new settings object: only a real change refills the fields
  const settingsKey = JSON.stringify(settings);
  useEffect(() => {
    if (!open) return;
    setProvider(settings.provider);
    setModel(settings.model);
    setSafetyMode(settings.safetyMode);
    setMascotVoice(settings.mascotVoice);
    setMascotPersona(settings.mascotPersona);
    setOllamaBaseUrl(settings.ollamaBaseUrl);
    setApiKeys(settings.apiKeys || {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settingsKey]);

  // Coming back from System Settings: tick off what was just turned on
  const checkRef = useRef(onCheckPermissions);
  checkRef.current = onCheckPermissions;
  useEffect(() => {
    if (!open) return;
    const check = () => void checkRef.current().catch(() => {});
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [open]);

  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const sheet = sheetRef.current;
    const getFocusable = () =>
      sheet
        ? Array.from(
            sheet.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => el.offsetParent !== null)
        : [];
    const focusTimer = requestAnimationFrame(() => {
      const first = getFocusable()[0];
      if (first && sheet && !sheet.contains(document.activeElement)) {
        first.focus();
      }
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && sheet) {
        const focusable = getFocusable();
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || !sheet.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !sheet.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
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

  if (!presence.mounted) return null;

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
    { label: 'Connect Antigravity', hint: 'It runs your bots, with your Google account.', done: Boolean(antigravity?.ready || antigravity?.mcpRegistered) },
    { label: isMac ? 'Move Nimbus to Applications' : 'Install Nimbus', hint: 'So it opens and updates like any other app.', done: Boolean(install?.appInstalled), action: () => void onInstallApp() },
    { label: 'Let bots use this computer', hint: permissions?.accessibility ? 'Turn on Nimbus under Screen Recording.' : 'Turn on Nimbus under Accessibility.', done: !isMac || Boolean(permissions?.accessibility && permissions?.screenRecording), action: () => void window.nimbus?.openPrivacyPane(permissions?.accessibility ? 'screen' : 'accessibility') },
    { label: 'Send your first message', hint: 'Ask a bot for anything.', done: hasSentMessage, action: onClose },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      data-state={presence.closing ? 'closing' : 'open'}
      className="nimbus-overlay fixed inset-0 z-50 flex items-center justify-center bg-fg/20 backdrop-blur-sm p-3 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={sheetRef} className="nimbus-sheet relative flex h-[min(86vh,720px)] w-[min(920px,100%)] flex-col overflow-hidden rounded-[26px] border border-hairline bg-surface text-fg shadow-2xl">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="absolute right-4 top-4 z-30 flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
          >
            <X className="h-4 w-4 stroke-[1.75]" />
          </button>
        {/* Left: search and sections. Right: one page */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 overflow-x-auto bg-rail p-3 pr-14 sm:w-52 sm:flex-col sm:overflow-y-auto sm:pr-3"
          >
          <div className="mb-2 flex min-w-[150px] items-center gap-2 rounded-xl bg-hover px-3 py-2 focus-within:ring-2 focus-within:ring-accent-tint">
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
              placeholder="Search"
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
            {filteredSections.map((s) => {
              const Icon = s.Icon;
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => goTo(s.id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    active
                      ? 'bg-hover font-medium text-fg'
                      : 'text-fg-muted hover:text-fg'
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

          {/* Switching sections cross-fades the pane (and starts it at the top) */}
          <div key={q ? 'search' : section} className="nimbus-enter-fade min-h-0 flex-1 space-y-6 overflow-y-auto px-8 pb-10 pt-1 sm:mt-12">
            {q && (
              <section aria-label="Search results" className="space-y-2">
                <div className="pr-10 text-[13px] text-fg-muted" aria-live="polite">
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
                          className="flex w-full items-center gap-3 rounded-xl py-2.5 text-left transition hover:bg-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent cursor-pointer"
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
                accountEmail={accountEmail}
                planConnected={planConnected}
                checklist={checklist}
                provider={provider}
                model={model}
                models={models}
                ollamaBaseUrl={ollamaBaseUrl}
                apiKeys={apiKeys}
                silentAntigravity={silentAntigravity}
                desktopNotifications={desktopNotifications}
                onProviderChange={handleProviderChange}
                onModelChange={setModel}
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
                onRefreshAntigravity={onRefreshAntigravity}
                onRunGuidedSetup={() => {
                  onClose();
                  onOpenOnboarding();
                }}
              />
            )}
            {!q && section === 'account' && <DesktopRows settings={settings} isMac={isMac} save={onSaveSettings} />}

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
                onCustomizeMascot={() => { setQuery(''); setSection('mascot'); }}
                onDeleteBot={projects.length > 1 ? onDeleteBot : undefined}
              />
            )}

            {!q && section === 'mcp' && (
              <ConnectorDirectory
                mcp={mcp}
                integrations={antigravity?.integrations || []}
                mcpOptions={antigravity?.mcpOptions || []}
                bots={projects}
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
                onTestRoutine={(id, sample) => {
                  if (!window.nimbus) throw new Error('Routine testing is unavailable. Reopen Nimbus and try again.');
                  return window.nimbus.testRoutine(id, sample);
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

            {!q && section === 'permissions' && (
              <PermissionsPane
                projects={projects}
                safetyMode={safetyMode}
                onSafetyModeChange={(mode) => {
                  setSafetyMode(mode);
                  return persistSettings({ safetyMode: mode });
                }}
              />
            )}

            {!q && section === 'vault' && <VaultPane bots={projects} />}

            {!q && section === 'phone' && <PhoneRemotePanel />}

            {!q && section === 'mascot' && <PaneHeader title="Mascot" hint="How each bot looks." />}
            {!q && section === 'mascot' && <MascotCustomizer key={activeProject.id} botId={activeProject.id} bots={projects} layout="wide" showBotPicker />}

          </div>
        </div>
      </div>
    </div>
  );
};
