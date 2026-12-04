import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AntigravityStatus,
  McpServerStatus,
  McpSnapshot,
  McpToolInfo,
  Project,
} from '../types';
import { ConnectorLogo } from './ConnectorLogo';
import { McpServerSignIn } from './McpServerSignIn';
import { formatDisplayName } from './ConnectorDirectory';

type FilterTab = 'all' | 'connected' | 'available' | 'servers';

interface UnifiedRow {
  key: string;
  name: string;
  subtitle: string;
  logo?: string;
  builtin?: boolean;
  kind: 'server' | 'app';
  state: 'connected' | 'paused' | 'available' | 'needs-sign-in' | 'error';
  manageable: boolean;
  busy: boolean;
  searchText: string;
  onPrimaryAction?: () => void;
  primaryHint?: string;
  server?: McpServerStatus;
  onReconnect?: () => void;
  onRemove?: () => void;
  onDisconnectGlobal?: () => void;
}

const PREVIEW_CONNECTED = 6;
const PREVIEW_AVAILABLE = 4;

const TIER_INFO: Record<'auto' | 'fast' | 'max', { label: string; caption: string }> = {
  auto: { label: 'Auto', caption: 'Routes each ask to the best Gemini model automatically.' },
  fast: { label: 'Fast', caption: 'Quick everyday replies using Gemini Hydrogen.' },
  max: { label: 'Max', caption: 'Deep reasoning and code with Gemini Neon or better.' },
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\b(mcp|server|plugin|antigravity|whole-os|os)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

function cleanAppName(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'App';
  if (/^nimbus whole-os control$/i.test(trimmed) || /^nimbus-os-control$/i.test(trimmed)) {
    return 'Nimbus OS Control';
  }
  if (/^nimbus hub\b/i.test(trimmed)) return 'Nimbus Hub';
  return formatDisplayName(trimmed.replace(/\s*\(servers added in nimbus\)\s*/i, '').trim());
}

function cleanSubtitle(parts: Array<string | undefined | null | false>): string {
  return parts
    .filter((p): p is string => Boolean(p && p.trim()))
    .map((p) => p.trim())
    .join(' · ');
}

interface Props {
  mcp: McpSnapshot;
  antigravity: AntigravityStatus | null;
  project: Project;
  activeModelTier: string;
  mcpBusyId: string | null;
  onSelectAntigravityTier: (tier: 'auto' | 'fast' | 'max') => Promise<void>;
  onOpenAddMcp: () => void;
  onRegisterAntigravity: () => Promise<void>;
  onImportMcp: (source: 'antigravity' | 'claude') => Promise<void>;
  onSetAntigravityMcp: (id: string, connected: boolean) => Promise<void>;
  onToggleServer: (serverId: string, enabled: boolean) => Promise<void>;
  onReconnectServer: (serverId: string) => Promise<void>;
  onRemoveServer: (serverId: string) => Promise<void>;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
  onCallTool: (serverId: string, toolName: string, args: Record<string, unknown>) => Promise<any>;
  onOpenConnectorsDirectory?: () => void;
}

export const InspectorMcpView: React.FC<Props> = ({
  mcp,
  antigravity,
  project,
  activeModelTier,
  mcpBusyId,
  onSelectAntigravityTier,
  onOpenAddMcp,
  onRegisterAntigravity,
  onImportMcp,
  onSetAntigravityMcp,
  onToggleServer,
  onReconnectServer,
  onRemoveServer,
  onUpdateProject,
  onCallTool,
  onOpenConnectorsDirectory,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [expandConnected, setExpandConnected] = useState(false);
  const [expandAvailable, setExpandAvailable] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenuKey, setRowMenuKey] = useState<string | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);

  const [selectedTool, setSelectedTool] = useState<McpToolInfo | null>(null);
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen && !rowMenuKey) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setRowMenuKey(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setRowMenuKey(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, rowMenuKey]);

  const currentTier: 'auto' | 'fast' | 'max' =
    activeModelTier === 'fast' || activeModelTier === 'max' ? activeModelTier : 'auto';

  const disabledSet = useMemo(
    () => new Set(project.disabledIntegrationIds || []),
    [project.disabledIntegrationIds]
  );

  const toggleBotIntegration = useCallback(
    (integrationId: string, enable: boolean) => {
      const next = new Set(project.disabledIntegrationIds || []);
      if (enable) next.delete(integrationId);
      else next.add(integrationId);
      void onUpdateProject({ disabledIntegrationIds: Array.from(next) });
    },
    [project.disabledIntegrationIds, onUpdateProject]
  );

  // Deduplicate and unify MCP servers, bot integrations, and Antigravity MCP options into one calm list.
  const rows = useMemo<UnifiedRow[]>(() => {
    const integrations = antigravity?.integrations || [];
    const mcpOptions = antigravity?.mcpOptions || [];

    // Index logos & categories from integrations so MCP options inherit crisp icons.
    const integrationByNorm = new Map<string, (typeof integrations)[number]>();
    for (const item of integrations) {
      integrationByNorm.set(norm(item.name), item);
    }

    const out: UnifiedRow[] = [];
    const seenKeys = new Set<string>();
    const markSeen = (id: string, name: string) => {
      seenKeys.add(`id:${id.toLowerCase()}`);
      seenKeys.add(`id:mcp:${id.toLowerCase()}`);
      const n = norm(name);
      if (n) seenKeys.add(`name:${n}`);
    };
    const isSeen = (id: string, name: string) => {
      if (seenKeys.has(`id:${id.toLowerCase()}`)) return true;
      if (seenKeys.has(`id:mcp:${id.toLowerCase()}`)) return true;
      const n = norm(name);
      return Boolean(n && seenKeys.has(`name:${n}`));
    };

    // 1. Local / built-in MCP servers (always surfaced first; built-in OS Control at top)
    const sortedServers = [...mcp.servers].sort(
      (a, b) => Number(Boolean(b.builtin)) - Number(Boolean(a.builtin))
    );
    for (const srv of sortedServers) {
      const displayName = cleanAppName(srv.name);
      const matchedInt = integrationByNorm.get(norm(srv.name));
      markSeen(srv.id, srv.name);
      if (srv.builtin) markSeen('nimbus-os-control', 'Nimbus Whole-OS Control');

      const state: UnifiedRow['state'] = srv.needsSignIn
        ? 'needs-sign-in'
        : srv.status === 'error'
          ? 'error'
          : srv.enabled
            ? 'connected'
            : 'paused';

      const subtitle = srv.needsSignIn
        ? 'Sign-in required'
        : srv.status === 'error'
          ? 'Connection issue'
          : srv.builtin
            ? `Built-in · ${srv.toolCount} tools`
            : cleanSubtitle([
                srv.enabled ? `${srv.toolCount} tools` : 'Paused',
                srv.transport?.toUpperCase(),
              ]);

      out.push({
        key: `srv:${srv.id}`,
        name: displayName,
        subtitle,
        logo: matchedInt?.logo,
        builtin: srv.builtin,
        kind: 'server',
        state,
        manageable: true,
        busy: mcpBusyId === srv.id || srv.status === 'connecting',
        searchText: `${displayName} ${srv.name} ${srv.id} ${srv.transport} server mcp`.toLowerCase(),
        onPrimaryAction: () => {
          if (state === 'error') {
            void onReconnectServer(srv.id);
          } else {
            void onToggleServer(srv.id, !srv.enabled);
          }
        },
        primaryHint: state === 'connected' ? 'Click to pause' : 'Click to enable',
        server: srv,
        onReconnect: () => void onReconnectServer(srv.id),
        onRemove: srv.builtin ? undefined : () => void onRemoveServer(srv.id),
      });
    }

    // 2. Antigravity MCP options (merged with matching integration icon/toggle when present)
    for (const opt of mcpOptions) {
      // Skip Nimbus's internal bridge duplicates if OS Control is already shown
      if (isSeen(opt.id, opt.name)) continue;
      if (/^nimbus-hub$/i.test(opt.id) && !opt.manageable) {
        markSeen(opt.id, opt.name);
        continue;
      }

      const displayName = cleanAppName(opt.name);
      const matchedInt = integrationByNorm.get(norm(opt.name));
      markSeen(opt.id, opt.name);
      if (matchedInt) markSeen(matchedInt.id, matchedInt.name);

      const pausedForBot = Boolean(matchedInt && disabledSet.has(matchedInt.id));
      const state: UnifiedRow['state'] = opt.needsSignIn
        ? 'needs-sign-in'
        : opt.connected
          ? pausedForBot
            ? 'paused'
            : 'connected'
          : 'available';

      const catLabel =
        matchedInt?.category && matchedInt.category !== 'Antigravity Plugin'
          ? matchedInt.category
          : opt.category && opt.category !== 'MCP' && opt.category !== 'Global MCP'
            ? opt.category
            : 'Integration';

      const subtitle = opt.needsSignIn
        ? cleanSubtitle([catLabel, 'Sign-in required'])
        : state === 'paused'
          ? cleanSubtitle([catLabel, 'Off for this bot'])
          : !opt.manageable && !opt.connected
            ? cleanSubtitle([catLabel, 'Sync OS MCP'])
            : catLabel;

      out.push({
        key: `agy:${opt.id}`,
        name: displayName,
        subtitle,
        logo: matchedInt?.logo,
        builtin: opt.id === 'nimbus-os-control',
        kind: 'app',
        state,
        manageable: opt.manageable || Boolean(matchedInt),
        busy: mcpBusyId === opt.id,
        searchText: `${displayName} ${opt.name} ${opt.category} ${matchedInt?.category || ''} ${opt.transport}`.toLowerCase(),
        onPrimaryAction: () => {
          if (!opt.connected) {
            if (opt.manageable) void onSetAntigravityMcp(opt.id, true);
            else void onRegisterAntigravity();
            return;
          }
          if (matchedInt) {
            toggleBotIntegration(matchedInt.id, pausedForBot);
          } else if (opt.manageable) {
            void onSetAntigravityMcp(opt.id, false);
          }
        },
        primaryHint:
          state === 'connected'
            ? matchedInt
              ? 'Click to turn off for this bot'
              : 'Click to disconnect'
            : state === 'paused'
              ? 'Click to enable for this bot'
              : 'Click to connect',
        onDisconnectGlobal:
          opt.connected && opt.manageable && matchedInt
            ? () => void onSetAntigravityMcp(opt.id, false)
            : undefined,
      });
    }

    // 3. Remaining bot plugins / integrations from Antigravity
    for (const item of integrations) {
      if (isSeen(item.id, item.name)) continue;
      markSeen(item.id, item.name);

      const displayName = cleanAppName(item.name);
      const pausedForBot = disabledSet.has(item.id);
      const state: UnifiedRow['state'] = !item.connected
        ? 'available'
        : pausedForBot
          ? 'paused'
          : 'connected';

      const catLabel =
        item.category && item.category !== 'Antigravity Plugin' ? item.category : 'Plugin';
      const subtitle =
        state === 'paused'
          ? cleanSubtitle([catLabel, 'Off for this bot'])
          : !item.connected
            ? cleanSubtitle([catLabel, 'Not connected'])
            : catLabel;

      out.push({
        key: `int:${item.id}`,
        name: displayName,
        subtitle,
        logo: item.logo,
        builtin: item.id === 'mcp:nimbus-os-control',
        kind: 'app',
        state,
        manageable: true,
        busy: false,
        searchText: `${displayName} ${item.name} ${item.category || ''} ${item.cli || ''} plugin`.toLowerCase(),
        onPrimaryAction: () => toggleBotIntegration(item.id, pausedForBot),
        primaryHint: state === 'connected' ? 'Click to turn off for this bot' : 'Click to enable',
      });
    }

    return out;
  }, [
    mcp.servers,
    antigravity?.integrations,
    antigravity?.mcpOptions,
    disabledSet,
    mcpBusyId,
    onReconnectServer,
    onToggleServer,
    onRemoveServer,
    onSetAntigravityMcp,
    onRegisterAntigravity,
    toggleBotIntegration,
  ]);

  const connectedRows = useMemo(
    () => rows.filter((r) => r.state === 'connected' || r.state === 'needs-sign-in' || r.state === 'error'),
    [rows]
  );
  const availableRows = useMemo(
    () => rows.filter((r) => r.state === 'available' || r.state === 'paused'),
    [rows]
  );
  const serverRows = useMemo(() => rows.filter((r) => r.kind === 'server'), [rows]);

  const trimmedQuery = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    const match = (r: UnifiedRow) => !trimmedQuery || r.searchText.includes(trimmedQuery);
    if (filter === 'connected') return { connected: connectedRows.filter(match), available: [] as UnifiedRow[] };
    if (filter === 'available') return { connected: [] as UnifiedRow[], available: availableRows.filter(match) };
    if (filter === 'servers') return { connected: serverRows.filter(match), available: [] as UnifiedRow[] };
    return {
      connected: connectedRows.filter(match),
      available: availableRows.filter(match),
    };
  }, [filter, trimmedQuery, connectedRows, availableRows, serverRows]);

  const showGrouped = filter === 'all' && !trimmedQuery;
  const visibleConnected =
    showGrouped && !expandConnected
      ? filtered.connected.slice(0, PREVIEW_CONNECTED)
      : filtered.connected;
  const visibleAvailable =
    showGrouped && !expandAvailable
      ? filtered.available.slice(0, PREVIEW_AVAILABLE)
      : filtered.available;

  const previewLogos = useMemo(() => connectedRows.slice(0, 4), [connectedRows]);
  const allTools = useMemo(() => mcp.servers.flatMap((s) => s.tools || []), [mcp.servers]);

  const runDirectTool = async () => {
    if (!selectedTool) return;
    setToolBusy(true);
    setToolOutput(null);
    try {
      const parsedArgs = toolArgsJson.trim() ? JSON.parse(toolArgsJson) : {};
      const res = await onCallTool(selectedTool.serverId, selectedTool.name, parsedArgs);
      setToolOutput(res?.text || JSON.stringify(res, null, 2));
    } catch (e: any) {
      setToolOutput(`Error: ${e?.message || String(e)}`);
    } finally {
      setToolBusy(false);
    }
  };

  const renderRow = (row: UnifiedRow) => {
    const hasMenu = Boolean(row.onReconnect || row.onRemove || row.onDisconnectGlobal);
    const isMenuOpen = rowMenuKey === row.key;

    return (
      <div key={row.key} className="relative">
        <div className="group flex items-center justify-between gap-2.5 rounded-xl px-2 py-2 -mx-2 hover:bg-hover/60 transition-colors">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className={row.state === 'available' || row.state === 'paused' ? 'opacity-75 transition-opacity group-hover:opacity-100' : ''}>
              <ConnectorLogo name={row.name} logo={row.logo} builtin={row.builtin} size={32} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-fg leading-snug">
                {row.name}
              </div>
              <div
                className={`truncate text-[11.5px] leading-snug ${
                  row.state === 'error'
                    ? 'text-danger-text'
                    : row.state === 'needs-sign-in'
                      ? 'text-warning-text'
                      : 'text-fg-muted'
                }`}
              >
                {row.subtitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {hasMenu && (
              <div className="relative">
                <button
                  type="button"
                  aria-label={`More actions for ${row.name}`}
                  aria-expanded={isMenuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    setRowMenuKey((cur) => (cur === row.key ? null : row.key));
                  }}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer ${
                    isMenuOpen ? 'opacity-100 bg-hover text-fg' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
                {isMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1 z-30 w-44 rounded-2xl border border-hairline bg-surface p-1 shadow-lg"
                  >
                    {row.onReconnect && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setRowMenuKey(null);
                          row.onReconnect?.();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-fg-muted" />
                        Reconnect
                      </button>
                    )}
                    {row.onDisconnectGlobal && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setRowMenuKey(null);
                          row.onDisconnectGlobal?.();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                      >
                        <Plug className="h-3.5 w-3.5 text-fg-muted" />
                        Disconnect MCP
                      </button>
                    )}
                    {row.onRemove && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setRowMenuKey(null);
                          row.onRemove?.();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-danger-text hover:bg-danger-tint transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {row.busy ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-1 text-[11.5px] font-medium text-fg-muted">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Syncing</span>
              </span>
            ) : row.state === 'connected' ? (
              <button
                type="button"
                disabled={!row.manageable}
                title={row.primaryHint}
                aria-pressed="true"
                onClick={row.onPrimaryAction}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-success-text hover:bg-hover transition cursor-pointer disabled:cursor-default disabled:hover:bg-transparent"
              >
                <Check className="h-3 w-3 stroke-[2.25]" />
                <span>Connected</span>
              </button>
            ) : row.state === 'error' ? (
              <button
                type="button"
                onClick={row.onPrimaryAction}
                className="inline-flex items-center gap-1 rounded-full bg-danger-tint px-3 py-1 text-[11.5px] font-medium text-danger-text hover:opacity-90 transition cursor-pointer"
              >
                Retry
              </button>
            ) : row.state === 'needs-sign-in' ? (
              <button
                type="button"
                onClick={row.onPrimaryAction}
                className="inline-flex items-center gap-1 rounded-full bg-warning-tint px-3 py-1 text-[11.5px] font-medium text-warning-text hover:opacity-90 transition cursor-pointer"
              >
                Sign in
              </button>
            ) : (
              <button
                type="button"
                disabled={!row.manageable}
                title={row.primaryHint}
                aria-pressed="false"
                onClick={row.onPrimaryAction}
                className="inline-flex items-center justify-center rounded-full bg-raised hover:bg-hover px-3 py-1 text-[11.5px] font-medium text-fg transition active:scale-[0.97] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {row.state === 'paused' ? 'Enable' : 'Connect'}
              </button>
            )}
          </div>
        </div>

        {/* Inline sign-in / error details only when a server actually needs attention */}
        {row.server && (row.server.needsSignIn || row.server.error) && (
          <div className="pl-[42px] pb-2 pr-1 space-y-1.5">
            {row.server.error && (
              <div
                className={`text-[11px] leading-snug break-words ${
                  row.server.needsSignIn ? 'text-fg-muted' : 'font-mono text-danger-text'
                }`}
              >
                {row.server.error}
              </div>
            )}
            <McpServerSignIn server={row.server} dense />
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={rootRef} className="space-y-5">
      {/* 1. Calm Model Routing Strip */}
      <section className="space-y-2.5" aria-label="Model routing">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[13px] font-semibold text-fg truncate">Antigravity Pro</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success-text shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              {antigravity?.ready ? 'Active' : 'Synced'}
            </span>
          </div>

          <div className="relative">
            <button
              type="button"
              aria-label="More MCP actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => {
                setRowMenuKey(null);
                setMenuOpen((v) => !v);
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="MCP actions"
                className="absolute right-0 top-full mt-1 z-30 w-52 rounded-2xl border border-hairline bg-surface p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAddMcp();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-fg-muted" />
                  Add MCP server
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void onRegisterAntigravity();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Plug className="h-3.5 w-3.5 text-fg-muted" />
                  {antigravity?.mcpRegistered ? 'Re-sync OS MCP' : 'Sync OS MCP'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void onImportMcp('antigravity');
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-fg-muted" />
                  Import Antigravity MCPs
                </button>
                {onOpenConnectorsDirectory && (
                  <>
                    <div className="my-1 border-t border-hairline" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenConnectorsDirectory();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                    >
                      <span>Open full directory</span>
                      <ExternalLink className="h-3.5 w-3.5 text-fg-muted" />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sleek segmented control */}
        <div className="grid grid-cols-3 rounded-full bg-raised p-0.5" role="radiogroup" aria-label="Model tier">
          {(['auto', 'fast', 'max'] as const).map((tier) => {
            const active = currentTier === tier;
            return (
              <button
                key={tier}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => void onSelectAntigravityTier(tier)}
                className={`rounded-full py-1.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-surface text-fg shadow-xs font-semibold'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                {TIER_INFO[tier].label}
              </button>
            );
          })}
        </div>

        <p className="text-[11.5px] text-fg-muted leading-snug">
          {TIER_INFO[currentTier].caption}
        </p>
      </section>

      <div className="border-t border-hairline/70" />

      {/* 2. Grok-style Apps & Tools Minimal List */}
      <section className="space-y-3" aria-label="Apps and tools">
        {/* Header + overlapping mini logo stack + connected count */}
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold text-fg">Apps &amp; tools</h3>
          <button
            type="button"
            onClick={() => {
              if (onOpenConnectorsDirectory) onOpenConnectorsDirectory();
              else setFilter((f) => (f === 'connected' ? 'all' : 'connected'));
            }}
            className="inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1 pr-1.5 text-[11.5px] font-medium text-fg-muted hover:text-fg hover:bg-hover/60 transition cursor-pointer"
          >
            {previewLogos.length > 0 && (
              <span className="flex items-center -space-x-1.5">
                {previewLogos.map((item) => (
                  <span key={item.key} className="inline-flex rounded-md ring-[1.5px] ring-surface">
                    <ConnectorLogo name={item.name} logo={item.logo} builtin={item.builtin} size={18} />
                  </span>
                ))}
              </span>
            )}
            <span>{connectedRows.length} connected</span>
            <ChevronRight className="h-3 w-3 text-fg-faint" />
          </button>
        </div>

        {/* Clean pill search */}
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-fg-faint" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps and tools…"
            aria-label="Search apps and tools"
            className="w-full rounded-full border border-transparent bg-raised py-2 pl-9 pr-8 text-xs text-fg placeholder:text-fg-faint transition focus:border-hairline focus:bg-surface focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Grok-style crisp category pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto nimbus-no-scrollbar pb-0.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'connected', label: `Connected` },
              { id: 'available', label: `Available` },
              { id: 'servers', label: `Servers` },
            ] as const
          ).map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-medium transition cursor-pointer ${
                  active
                    ? 'bg-fg text-surface'
                    : 'bg-raised text-fg-muted hover:bg-hover hover:text-fg'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenAddMcp}
            title="Add custom MCP server"
            className="ml-auto shrink-0 inline-flex items-center gap-1 rounded-full bg-raised hover:bg-hover px-2.5 py-1 text-[11.5px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Add</span>
          </button>
        </div>

        {/* Connected group */}
        {visibleConnected.length > 0 && (
          <div className="space-y-0.5 pt-1">
            {showGrouped && (
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-semibold text-fg">Active</span>
                {filtered.connected.length > PREVIEW_CONNECTED && (
                  <button
                    type="button"
                    onClick={() => setExpandConnected((v) => !v)}
                    className="text-[11.5px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
                  >
                    {expandConnected ? 'Show less' : `View all (${filtered.connected.length})`}
                  </button>
                )}
              </div>
            )}
            <div className="divide-y divide-hairline/40">
              {visibleConnected.map(renderRow)}
            </div>
          </div>
        )}

        {/* Available group */}
        {visibleAvailable.length > 0 && (
          <div className="space-y-0.5 pt-2">
            {showGrouped && (
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-semibold text-fg">Available</span>
                {filtered.available.length > PREVIEW_AVAILABLE && (
                  <button
                    type="button"
                    onClick={() => setExpandAvailable((v) => !v)}
                    className="text-[11.5px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
                  >
                    {expandAvailable ? 'Show less' : `View all (${filtered.available.length})`}
                  </button>
                )}
              </div>
            )}
            <div className="divide-y divide-hairline/40">
              {visibleAvailable.map(renderRow)}
            </div>
          </div>
        )}

        {/* Empty state */}
        {visibleConnected.length === 0 && visibleAvailable.length === 0 && (
          <div className="py-8 text-center space-y-2">
            <p className="text-xs text-fg-muted">
              {trimmedQuery ? `No apps matching "${query.trim()}".` : 'Nothing in this view yet.'}
            </p>
            {trimmedQuery ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="inline-flex items-center rounded-full bg-raised hover:bg-hover px-3 py-1 text-xs font-medium text-fg transition cursor-pointer"
              >
                Clear search
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAddMcp}
                className="inline-flex items-center gap-1 rounded-full bg-fg px-3.5 py-1.5 text-xs font-medium text-surface hover:opacity-90 transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add MCP server
              </button>
            )}
          </div>
        )}
      </section>

      <div className="border-t border-hairline/70" />

      {/* 3. Progressive-disclosure Developer Tool Console */}
      <section aria-label="Developer tool console">
        <button
          type="button"
          aria-expanded={consoleOpen}
          onClick={() => setConsoleOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-2 -mx-2 text-left hover:bg-hover/60 transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 text-xs font-medium text-fg-muted">
            <Terminal className="h-3.5 w-3.5" />
            <span>Tool console</span>
            <span className="rounded-full bg-raised px-2 py-0.5 font-mono text-[10px] text-fg-muted">
              {allTools.length}
            </span>
          </span>
          {consoleOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-fg-faint" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-fg-faint" />
          )}
        </button>

        {consoleOpen && (
          <div className="mt-2.5 space-y-2.5">
            <select
              value={selectedTool?.fullName || ''}
              aria-label="Choose an MCP tool"
              onChange={(e) => {
                const found = allTools.find((t) => t.fullName === e.target.value) || null;
                setSelectedTool(found);
                setToolArgsJson('{}');
                setToolOutput(null);
              }}
              className="w-full rounded-full border border-hairline bg-raised px-3.5 py-2 font-mono text-xs text-fg transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint cursor-pointer"
            >
              <option value="">Choose an MCP tool…</option>
              {allTools.map((t) => (
                <option key={t.fullName} value={t.fullName}>
                  {t.name} ({t.risk})
                </option>
              ))}
            </select>

            {selectedTool && (
              <div className="space-y-2.5 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs font-semibold text-fg">
                    {selectedTool.name}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                      selectedTool.risk === 'guarded'
                        ? 'bg-warning-tint text-warning-text'
                        : 'bg-success-tint text-success-text'
                    }`}
                  >
                    {selectedTool.risk}
                  </span>
                </div>
                <p className="text-[11.5px] text-fg-muted leading-relaxed">
                  {selectedTool.description}
                </p>
                <textarea
                  value={toolArgsJson}
                  onChange={(e) => setToolArgsJson(e.target.value)}
                  rows={3}
                  spellCheck={false}
                  placeholder="{}"
                  aria-label="Arguments JSON"
                  className="w-full rounded-2xl border border-hairline bg-raised p-3 font-mono text-[11.5px] leading-relaxed text-fg placeholder:text-fg-faint transition focus:outline-none focus:border-accent focus:bg-surface"
                />
                <button
                  type="button"
                  disabled={toolBusy}
                  onClick={runDirectTool}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-fg px-4 py-2 text-xs font-medium text-surface transition hover:opacity-90 active:scale-[0.98] disabled:opacity-40 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  {toolBusy ? 'Running…' : `Run ${selectedTool.name}`}
                </button>
                {toolOutput && (
                  <div
                    className={`overflow-hidden rounded-2xl border ${
                      toolOutput.startsWith('Error:')
                        ? 'border-danger/40 bg-danger-tint'
                        : 'border-hairline bg-raised'
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-hairline px-3 py-1.5">
                      <span
                        className={`text-[10.5px] font-semibold uppercase tracking-wider ${
                          toolOutput.startsWith('Error:') ? 'text-danger-text' : 'text-fg-muted'
                        }`}
                      >
                        {toolOutput.startsWith('Error:') ? 'Error Output' : 'Output'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setToolOutput(null)}
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    <pre className="max-h-56 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-fg whitespace-pre-wrap break-words select-text">
                      {toolOutput}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
