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
  Monitor,
  Sun,
  Moon,
  ExternalLink,
} from 'lucide-react';
import { AntigravityMcpList } from './AntigravityMcpList';
import { McpServerSignIn } from './McpServerSignIn';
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
import { useTheme, type ThemePreference } from '../theme';
import { useDensity, useTitleBarMode, type DensityMode } from '../layoutPrefs';
import { PermissionsPanel } from './PermissionsPanel';
import { ApprovalGateToggle } from './ApprovalGateToggle';
import { BackgroundRunnerToggle } from './BackgroundRunnerToggle';
import { RoutineCard } from './RoutineCard';
import { ConnectorLogo } from './ConnectorLogo';
import { SchedulePicker } from './SchedulePicker';

export type SettingsSection =
  | 'account'
  | 'bots'
  | 'mcp'
  | 'routines'
  | 'appearance'
  | 'permissions'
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
              <div className="space-y-4">
                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Antigravity Pro</div>
                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-fg">Antigravity Connection</div>
                        <p className="text-xs text-fg-muted">Routes directly through your Antigravity Pro account with no API key required.</p>
                      </div>
                      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${antigravity?.ready ? 'bg-success-tint text-success-text' : 'bg-warning-tint text-warning-text'}`}>
                        <Check className="h-3.5 w-3.5 stroke-[2]" />
                        {antigravity?.ready ? 'Connected' : antigravity?.mcpRegistered ? 'MCP Synced' : 'Not running'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={onRegisterAntigravity}
                        className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
                      >
                        <Plug className="h-4 w-4 stroke-[1.75]" />
                        {antigravity?.mcpRegistered ? 'Re-sync OS MCP' : 'Connect OS MCP'}
                      </button>
                      {!antigravity?.ready && (
                        <button
                          type="button"
                          onClick={onLaunchAntigravity}
                          className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-1.5 text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                        >
                          <ExternalLink className="h-4 w-4 stroke-[1.75]" />
                          Open Antigravity
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenOnboarding();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-1.5 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
                      >
                        Run Guided Setup
                      </button>
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl border border-hairline bg-raised p-4">
                  <PlanUsagePanel usage={planUsage} connected={planConnected} />
                </section>

                {/* Setup checklist (U1) */}
                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Setup Checklist</div>
                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-2">
                    {checklist.map((item) => (
                      <div key={item.label} className="flex items-center gap-2.5 text-xs">
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${item.done ? 'bg-success-tint text-success-text' : 'border border-hairline bg-surface text-fg-faint'}`}>
                          {item.done && <Check className="h-3 w-3 stroke-[2.5]" />}
                        </span>
                        <span className={item.done ? 'text-fg-muted line-through' : 'text-fg font-medium'}>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Provider & Model */}
                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Model &amp; Provider</div>
                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-fg-muted">Provider</label>
                        <select
                          value={provider}
                          onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
                          className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                        >
                          <option value="cli-agy">Antigravity Bot (agy CLI · Streaming)</option>
                          <option value="cli-gemini">Gemini Bot (Signed-in CLI · Streaming)</option>
                          <option value="cli-claude">Claude Bot (Signed-in claude CLI · Streaming)</option>
                          <option value="antigravity-pro">Antigravity App Bridge</option>
                          <option value="local">Nimbus Instant OS Router</option>
                          <option value="xai">xAI API</option>
                          <option value="anthropic">Anthropic API</option>
                          <option value="openai">OpenAI API</option>
                          <option value="ollama">Local Ollama</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-fg-muted">Model</label>
                        {models.length > 0 ? (
                          <select
                            value={model}
                            onChange={(e) => setModel(e.target.value)}
                            className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                          >
                            {models.map((m) => (
                              <option key={m.id} value={m.id}>{m.label}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={model}
                            onChange={(e) => setModel(e.target.value)}
                            placeholder="Enter model name…"
                            className="w-full rounded-xl border border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                          />
                        )}
                      </div>
                    </div>

                    {provider === 'antigravity-pro' && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-fg-muted">LS Address (auto-detected)</label>
                          <input
                            value={lsAddress}
                            onChange={(e) => setLsAddress(e.target.value)}
                            placeholder="host:port (optional)"
                            className="w-full rounded-xl border border-hairline bg-input px-3 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-fg-muted">CSRF Token (auto-detected)</label>
                          <input
                            type="password"
                            value={csrfToken}
                            onChange={(e) => setCsrfToken(e.target.value)}
                            placeholder="From session env"
                            className="w-full rounded-xl border border-hairline bg-input px-3 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                          />
                        </div>
                      </div>
                    )}

                    {['xai', 'anthropic', 'openai'].includes(provider) && (
                      <div>
                        <label className="mb-1 block text-xs font-medium uppercase text-fg-muted">{provider} API Key</label>
                        <input
                          type="password"
                          value={apiKeys[provider] || ''}
                          onChange={(e) => setApiKeys({ ...apiKeys, [provider]: e.target.value })}
                          placeholder={`Paste your ${provider} key…`}
                          className="w-full rounded-xl border border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                        />
                      </div>
                    )}

                    {provider === 'ollama' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-fg-muted">Ollama Base URL</label>
                        <input
                          value={ollamaBaseUrl}
                          onChange={(e) => setOllamaBaseUrl(e.target.value)}
                          className="w-full rounded-xl border border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                        />
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void persistSettings()}
                        className="rounded-full bg-accent px-5 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                      >
                        {saving ? 'Saving…' : 'Save Model Settings'}
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {section === 'bots' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-fg">Your Bots ({projects.length})</div>
                    <p className="text-xs text-fg-muted">Each bot has its own threads, memory, and access scope.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenBotLibrary();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
                  >
                    <Plus className="h-4 w-4 stroke-[1.75]" /> Add from Library
                  </button>
                </div>
                <div className="space-y-2">
                  {projects.map((bot) => (
                    <div
                      key={bot.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-hairline bg-raised px-4 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: bot.accent || 'var(--accent)' }}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-fg">{bot.name}</div>
                          {bot.description && <div className="truncate text-xs text-fg-muted">{bot.description}</div>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await onConfigureBot(bot.id);
                          onClose();
                        }}
                        className="shrink-0 rounded-full border border-hairline bg-surface px-3.5 py-1 text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                      >
                        Configure
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {section === 'mcp' && (
              <div className="space-y-4">
                <AntigravityMcpList
                  options={antigravity?.mcpOptions || []}
                  busyId={mcpBusyId}
                  onToggle={(id, connected) => { void onSetAntigravityMcp(id, connected); }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-fg">MCP Servers ({mcp.servers.length})</div>
                    <p className="text-xs text-fg-muted">{mcp.totalTools} tools available across connected servers.</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void onImportMcp('antigravity')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-3.5 py-1.5 text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                    >
                      <Download className="h-4 w-4 stroke-[1.75]" /> Import AGY MCPs
                    </button>
                    <button
                      type="button"
                      onClick={onOpenAddMcp}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
                    >
                      <Plus className="h-4 w-4 stroke-[1.75]" /> Add Server
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {mcp.servers.map((srv) => (
                    <div key={srv.id} className="rounded-2xl border border-hairline bg-raised p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <ConnectorLogo name={srv.name} builtin={srv.builtin} />
                          <span className={`h-2 w-2 shrink-0 rounded-full ${srv.status === 'connected' ? 'bg-success' : srv.status === 'error' ? 'bg-danger' : 'bg-fg-faint'}`} />
                          <span className="truncate text-xs font-semibold text-fg">{srv.name}</span>
                          <span className="font-mono text-xs text-fg-muted">· {srv.toolCount} tools</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void onReconnectServer(srv.id)}
                            title="Reconnect"
                            aria-label={`Reconnect ${srv.name}`}
                            className="rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
                          >
                            <RefreshCw className="h-4 w-4 stroke-[1.75]" />
                          </button>
                          {!srv.builtin && (
                            <button
                              type="button"
                              onClick={() => onRemoveServer(srv.id)}
                              title="Remove server"
                              aria-label={`Remove ${srv.name}`}
                              className="rounded-full p-1.5 text-fg-muted hover:bg-danger-tint hover:text-danger-text transition cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4 stroke-[1.75]" />
                            </button>
                          )}
                          <input
                            type="checkbox"
                            checked={srv.enabled}
                            onChange={(e) => void onToggleServer(srv.id, e.target.checked)}
                            aria-label={`Enable ${srv.name}`}
                            className="accent-accent cursor-pointer"
                          />
                        </div>
                      </div>
                      {srv.error && <div className={`text-xs break-all ${srv.needsSignIn ? 'text-fg-muted' : 'font-mono text-danger-text'}`}>{srv.error}</div>}
                      <McpServerSignIn server={srv} />
                    </div>
                  ))}
                </div>

                {antigravity?.integrations && antigravity.integrations.length > 0 && (
                  <section className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                      Customizations for this bot ({antigravity.integrations.length})
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {antigravity.integrations.map((item) => {
                        const disabled = (activeProject.disabledIntegrationIds || []).includes(item.id);
                        return (
                          <label
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-raised px-3 py-2 cursor-pointer hover:bg-hover transition"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <ConnectorLogo name={item.name} logo={item.logo} builtin={item.id === 'mcp:nimbus-os-control'} />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-fg">{item.name}</div>
                                <div className="truncate text-xs text-fg-muted">{item.category}{item.connected ? '' : ' · not connected'}</div>
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={!disabled}
                              onChange={(e) => {
                                const cur = new Set(activeProject.disabledIntegrationIds || []);
                                if (e.target.checked) cur.delete(item.id);
                                else cur.add(item.id);
                                void onUpdateProject({ disabledIntegrationIds: Array.from(cur) });
                              }}
                              className="accent-accent cursor-pointer shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}

            {section === 'routines' && (
              <div className="space-y-4">
                <div>
                  <div className="text-sm font-semibold text-fg">24/7 Bot Routines ({routines.length})</div>
                  <p className="text-xs text-fg-muted">Automate scheduled checks and folder watchers.</p>
                </div>
                <BackgroundRunnerToggle />
                {routines.length > 0 && (
                  <div className="space-y-2">
                    {routines.map((r) => (
                      <RoutineCard
                        key={r.id}
                        routine={r}
                        onRun={onRunRoutine}
                        onTest={(id) => window.nimbus?.testRoutine(id)}
                        onToggle={onToggleRoutine}
                        onRemove={onRemoveRoutine}
                      />
                    ))}
                  </div>
                )}
                <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Create Routine</div>
                  <div className="space-y-2">
                    <input
                      value={rtnName}
                      onChange={(e) => setRtnName(e.target.value)}
                      placeholder="New routine name (e.g. Morning Check)"
                      className="w-full rounded-2xl border border-hairline bg-input px-3.5 py-2 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                    />
                    <input
                      value={rtnPrompt}
                      onChange={(e) => setRtnPrompt(e.target.value)}
                      placeholder="Command or prompt"
                      className="w-full rounded-2xl border border-hairline bg-input px-3.5 py-2 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                    />
                    <SchedulePicker initialMode="every30" onChange={setRtnSchedule} />
                    <button
                      type="button"
                      disabled={!rtnName.trim() || !rtnPrompt.trim() || !rtnSchedule}
                      onClick={async () => {
                        if (!rtnName.trim() || !rtnPrompt.trim() || !rtnSchedule) return;
                        await onCreateRoutine({
                          name: rtnName.trim(),
                          prompt: rtnPrompt.trim(),
                          schedule: rtnSchedule,
                          enabled: rtnSchedule.kind !== 'manual',
                        });
                        setRtnName('');
                        setRtnPrompt('');
                      }}
                      className="w-full rounded-full bg-accent py-2 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-40 transition cursor-pointer"
                    >
                      + Save Routine
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === 'appearance' && (
              <div className="space-y-4">
                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Theme</div>
                  <div
                    role="radiogroup"
                    aria-label="Theme preference"
                    className="grid grid-cols-3 gap-2 rounded-2xl border border-hairline bg-raised p-2"
                  >
                    {(
                      [
                        { id: 'system', label: 'System', Icon: Monitor },
                        { id: 'light', label: 'Light', Icon: Sun },
                        { id: 'dark', label: 'Dark', Icon: Moon },
                      ] as { id: ThemePreference; label: string; Icon: typeof Sun }[]
                    ).map((opt) => {
                      const Icon = opt.Icon;
                      const active = theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setTheme(opt.id)}
                          className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-medium transition cursor-pointer ${
                            active ? 'bg-surface text-accent-text shadow-xs font-semibold' : 'text-fg-muted hover:text-fg'
                          }`}
                        >
                          <Icon className="h-4 w-4 stroke-[1.75]" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Density</div>
                  <div
                    role="radiogroup"
                    aria-label="Interface density"
                    className="grid grid-cols-2 gap-2 rounded-2xl border border-hairline bg-raised p-2"
                  >
                    {(
                      [
                        { id: 'comfortable', label: 'Comfortable', hint: 'Roomy spacing' },
                        { id: 'compact', label: 'Compact', hint: 'Fit more on screen' },
                      ] as { id: DensityMode; label: string; hint: string }[]
                    ).map((opt) => {
                      const active = density === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setDensity(opt.id)}
                          className={`rounded-xl px-3.5 py-2.5 text-left transition cursor-pointer ${
                            active ? 'bg-surface text-accent-text shadow-xs' : 'text-fg-muted hover:text-fg'
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.label}</div>
                          <div className="text-xs text-fg-muted">{opt.hint}</div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* titleBar:separate */}
                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Window</div>
                  <div className="rounded-2xl border border-hairline bg-raised p-4">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-xs font-semibold text-fg">Separate title bar</div>
                        <div className="text-xs text-fg-muted">Show a dedicated strip across the top for window controls.</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={titleBar === 'separate'}
                        onChange={(e) => setTitleBar(e.target.checked ? 'separate' : 'merged')}
                        className="accent-accent h-4 w-4 cursor-pointer shrink-0"
                      />
                    </label>
                  </div>
                </section>

                <section className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Persona</div>
                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-3">
                    <div className="flex gap-2">
                      <input
                        value={mascotPersona}
                        onChange={(e) => setMascotPersona(e.target.value)}
                        placeholder="System persona…"
                        className="flex-1 rounded-xl border border-hairline bg-input px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void persistSettings()}
                        className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </section>
              </div>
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
