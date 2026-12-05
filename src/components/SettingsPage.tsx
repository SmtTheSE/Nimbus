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
  Check,
  Plus,
  RefreshCw,
  Trash2,
  Download,
  ExternalLink,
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
import { PlanUsagePanel } from './PlanUsageMeter';
import type { Schedule } from '../../shared/schedule.ts';
import { useTheme } from '../theme';
import { useDensity, useTitleBarMode } from '../layoutPrefs';
import { PermissionsPanel } from './PermissionsPanel';
import { ApprovalGateToggle } from './ApprovalGateToggle';
import { ConnectorLogo } from './ConnectorLogo';
import { RoutinesPane } from './settings/RoutinesPane';
import { AppearancePane } from './settings/AppearancePane';
import { AccountPane } from './settings/AccountPane';
import { BotsPane } from './settings/BotsPane';
import { PhoneRemotePanel } from './PhoneRemotePanel';

export type SettingsSection =
  | 'account'
  | 'bots'
  | 'mcp'
  | 'routines'
  | 'appearance'
  | 'permissions'
  | 'phone'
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
  { id: 'mcp', label: 'Tools & MCP', keywords: 'mcp servers integrations google docs gmail calendar tools import', Icon: Plug },
  { id: 'routines', label: 'Routines', keywords: 'routines schedule background runner daily cron automation', Icon: Clock },
  { id: 'appearance', label: 'Appearance', keywords: 'theme light dark system density compact comfortable voice persona', Icon: Palette },
  { id: 'permissions', label: 'Permissions', keywords: 'permissions safety guard approval always ask never lock', Icon: Shield },
  { id: 'phone', label: 'Phone', keywords: 'phone remote telegram mobile wifi qr control away', Icon: Smartphone },
  { id: 'mascot', label: 'Mascot', keywords: 'mascot cloud avatar customize look accessories', Icon: Sparkles },
];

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
    requestAnimationFrame(() => searchRef.current?.focus());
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

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter((s) => `${s.label} ${s.keywords}`.toLowerCase().includes(q));
  }, [query]);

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
                  onClick={() => setSection(s.id)}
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
            {section === 'account' && (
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

            {section === 'bots' && (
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

            {section === 'mcp' && (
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

            {section === 'routines' && (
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

            {section === 'appearance' && (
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

            {section === 'permissions' && (
              <div className="space-y-4">
                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">OS Control Guard</div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'smart', title: 'Smart Guard', sub: 'Confirm writes & shell' },
                      { id: 'auto', title: 'Full Auto', sub: 'No prompts' },
                      { id: 'strict', title: 'Strict', sub: 'Confirm every tool' },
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

            {section === 'phone' && <PhoneRemotePanel />}

            {section === 'mascot' && (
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
