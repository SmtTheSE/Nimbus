import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  AntigravityIntegration,
  AntigravityMcpOption,
  McpServerStatus,
  McpSnapshot,
} from '../types';
import { ConnectorLogo } from './ConnectorLogo';
import { McpServerSignIn } from './McpServerSignIn';

interface Props {
  options: AntigravityMcpOption[];
  busyId: string | null;
  dense?: boolean;
  onToggle: (id: string, connected: boolean) => void;
}

/** Compact list used by RightInspector; SettingsPage uses ConnectorsSection below. */
export const AntigravityMcpList: React.FC<Props> = ({ options, busyId, dense = false, onToggle }) => {
  if (!options.length) return null;
  const connected = options.filter((option) => option.connected).length;
  const waiting = options.length - connected;
  return (
    <section className="space-y-2" aria-label="Antigravity MCP servers">
      <div className={dense ? 'text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint' : 'text-xs font-semibold uppercase tracking-wider text-fg-muted'}>
        Antigravity MCP ({connected} connected, {waiting} not connected)
      </div>
      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
        {options.map((option) => {
          const busy = busyId === option.id;
          const detail = [
            option.category,
            option.transport,
            option.installed ? '' : 'not installed',
            option.needsSignIn ? 'needs a sign-in' : '',
            option.manageable ? '' : 'use Sync OS MCP',
          ].filter(Boolean).join(' · ');
          return (
            <label
              key={option.id}
              className={`flex items-center justify-between gap-2 rounded-xl border border-hairline bg-raised ${dense ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-fg">{option.name}</div>
                <div className={`truncate ${dense ? 'text-[10px] text-fg-faint' : 'text-xs text-fg-muted'}`}>{detail}</div>
              </div>
              <input
                type="checkbox"
                role="switch"
                checked={option.connected}
                disabled={!option.manageable || busy}
                aria-label={`${option.connected ? 'Disconnect' : 'Connect'} ${option.name}`}
                onChange={(event) => onToggle(option.id, event.target.checked)}
                className="accent-accent shrink-0 cursor-pointer disabled:cursor-not-allowed"
              />
            </label>
          );
        })}
      </div>
    </section>
  );
};

/** Short, calm display label for a connector tile. */
export function shortConnectorName(name: string): string {
  const raw = (name || '').trim();
  if (!raw) return 'Connector';
  const lower = raw.toLowerCase();
  if (lower === 'nimbus-os-control' || lower === 'nimbus os control') return 'OS Control';
  if (lower === 'google sheets' || lower === 'gsheets') return 'Sheets';
  if (lower === 'google docs' || lower === 'gdocs') return 'Docs';
  if (lower === 'google calendar' || lower === 'gcalendar' || lower === 'gcal') return 'Calendar';
  if (lower === 'google drive' || lower === 'gdrive') return 'Drive';
  if (lower === 'google slides' || lower === 'gslides') return 'Slides';
  if (lower === 'chrome devtools') return 'Chrome';

  let cleaned = raw
    .replace(/\s+(mcp\s+server|mcp|server|plugin)$/i, '')
    .trim();
  if (/^[a-z0-9]+([-_][a-z0-9]+)+$/.test(cleaned)) {
    cleaned = cleaned
      .split(/[-_]+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return cleaned || raw;
}

interface UnifiedConnector {
  key: string;
  fullName: string;
  shortName: string;
  logo?: string;
  builtin?: boolean;
  isOn: boolean;
  hasError: boolean;
  canToggle: boolean;
  busy: boolean;
  category: string;
  toolCount?: number;
  errorText?: string | null;
  needsSignIn?: boolean;
  statusNote?: string;
  onToggle: () => void;
  server?: McpServerStatus;
  onReconnect?: () => void;
  onRemove?: () => void;
}

export interface ConnectorsSectionProps {
  mcp: McpSnapshot;
  integrations: AntigravityIntegration[];
  mcpOptions: AntigravityMcpOption[];
  disabledIntegrationIds: string[];
  busyId: string | null;
  onToggleServer: (serverId: string, enabled: boolean) => Promise<void>;
  onReconnectServer: (serverId: string) => Promise<void>;
  onRemoveServer: (serverId: string) => void;
  onToggleIntegration: (integrationId: string, enabled: boolean) => void;
  onSetAntigravityMcp: (id: string, connected: boolean) => Promise<void>;
  onOpenAddMcp: () => void;
  onImportMcp: (source: 'antigravity' | 'claude') => Promise<void>;
}

/**
 * Grok-style Connectors page for Settings → Tools & MCP:
 * - One quiet "Connected" grid (built-in OS Control, MCP servers, plugins, connected Antigravity MCPs) + "+ Add connector" tile.
 * - Collapsed "Show available (N)" group for off / uninstalled Antigravity MCPs.
 * - Per-tile hover "⋯" details popover with full name, category, tool count, sign-in, reconnect, and remove.
 */
export const ConnectorsSection: React.FC<ConnectorsSectionProps> = ({
  mcp,
  integrations,
  mcpOptions,
  disabledIntegrationIds,
  busyId,
  onToggleServer,
  onReconnectServer,
  onRemoveServer,
  onToggleIntegration,
  onSetAntigravityMcp,
  onOpenAddMcp,
  onImportMcp,
}) => {
  const [availableOpen, setAvailableOpen] = useState(false);
  const [openDetailsKey, setOpenDetailsKey] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [showRestartNote, setShowRestartNote] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openDetailsKey && !addMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenDetailsKey(null);
        setAddMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenDetailsKey(null);
        setAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openDetailsKey, addMenuOpen]);

  const { connectedItems, availableItems } = useMemo(() => {
    const connected: UnifiedConnector[] = [];
    const available: UnifiedConnector[] = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

    // 1. Built-in OS Control + MCP servers
    const sortedServers = [...mcp.servers].sort((a, b) => Number(Boolean(b.builtin)) - Number(Boolean(a.builtin)));
    for (const srv of sortedServers) {
      seenIds.add(srv.id);
      seenIds.add(`mcp:${srv.id}`);
      seenNames.add(norm(srv.name));
      const hasError = srv.status === 'error';
      connected.push({
        key: `srv:${srv.id}`,
        fullName: srv.name,
        shortName: shortConnectorName(srv.name),
        builtin: srv.builtin,
        isOn: srv.enabled && !hasError,
        hasError,
        canToggle: true,
        busy: busyId === srv.id,
        category: srv.builtin ? 'Built-in' : `MCP · ${srv.transport.toUpperCase()}`,
        toolCount: srv.toolCount,
        errorText: srv.error,
        needsSignIn: srv.needsSignIn,
        statusNote: hasError ? 'Connection error' : srv.enabled ? 'Connected' : 'Off',
        onToggle: () => { void onToggleServer(srv.id, !srv.enabled); },
        server: srv,
        onReconnect: () => { void onReconnectServer(srv.id); },
        onRemove: srv.builtin ? undefined : () => {
          setOpenDetailsKey(null);
          onRemoveServer(srv.id);
        },
      });
    }

    // 2. Plugins / integrations for this bot (skip duplicates of MCP servers)
    for (const item of integrations) {
      if (seenIds.has(item.id) || seenNames.has(norm(item.name))) continue;
      seenIds.add(item.id);
      seenNames.add(norm(item.name));
      const disabled = disabledIntegrationIds.includes(item.id);
      connected.push({
        key: `int:${item.id}`,
        fullName: item.name,
        shortName: shortConnectorName(item.name),
        logo: item.logo,
        builtin: item.id === 'mcp:nimbus-os-control',
        isOn: !disabled && item.connected,
        hasError: false,
        canToggle: true,
        busy: false,
        category: item.category || 'Plugin',
        statusNote: !item.connected ? 'Not connected' : disabled ? 'Off for this bot' : 'On for this bot',
        onToggle: () => onToggleIntegration(item.id, disabled),
      });
    }

    // 3. Antigravity MCP options (connected -> Connected grid; off/uninstalled -> Available)
    for (const opt of mcpOptions) {
      if (seenIds.has(opt.id) || seenIds.has(`mcp:${opt.id}`) || seenNames.has(norm(opt.name))) continue;
      seenIds.add(opt.id);
      seenNames.add(norm(opt.name));
      const entry: UnifiedConnector = {
        key: `agy:${opt.id}`,
        fullName: opt.name,
        shortName: shortConnectorName(opt.name),
        isOn: opt.connected,
        hasError: false,
        canToggle: opt.manageable,
        busy: busyId === opt.id,
        category: [opt.category, opt.transport].filter(Boolean).join(' · ') || 'Antigravity MCP',
        needsSignIn: opt.needsSignIn,
        statusNote: opt.connected
          ? 'Connected'
          : !opt.manageable
            ? 'Use Sync OS MCP'
            : opt.installed
              ? 'Installed · off'
              : 'Not installed',
        onToggle: () => {
          if (!opt.manageable) return;
          const next = !opt.connected;
          if (next) setShowRestartNote(true);
          void onSetAntigravityMcp(opt.id, next);
        },
      };
      if (opt.connected) connected.push(entry);
      else available.push(entry);
    }

    return { connectedItems: connected, availableItems: available };
  }, [
    mcp.servers,
    integrations,
    mcpOptions,
    disabledIntegrationIds,
    busyId,
    onToggleServer,
    onReconnectServer,
    onRemoveServer,
    onToggleIntegration,
    onSetAntigravityMcp,
  ]);

  const renderTile = (item: UnifiedConnector, index: number) => {
    const detailsOpen = openDetailsKey === item.key;
    const alignRight = index % 4 >= 2;
    return (
      <div
        key={item.key}
        className="group/tile relative flex flex-col items-center rounded-2xl p-2 transition-colors hover:bg-hover/70"
        data-connector-key={item.key}
        data-connector-on={item.isOn ? 'true' : 'false'}
      >
        {/* Details trigger on hover or focus */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAddMenuOpen(false);
            setOpenDetailsKey((cur) => (cur === item.key ? null : item.key));
          }}
          aria-label={`Details for ${item.fullName}`}
          aria-haspopup="dialog"
          aria-expanded={detailsOpen}
          title="Details"
          className={`absolute right-1.5 top-1.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full text-fg-muted transition hover:bg-surface hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
            detailsOpen ? 'opacity-100 bg-surface text-fg' : 'opacity-0 group-hover/tile:opacity-100'
          }`}
        >
          <MoreHorizontal className="h-3.5 w-3.5 stroke-[1.75]" />
        </button>

        {/* Main tile toggle */}
        <button
          type="button"
          aria-pressed={item.isOn}
          disabled={item.busy || !item.canToggle}
          onClick={() => {
            setOpenDetailsKey(null);
            setAddMenuOpen(false);
            item.onToggle();
          }}
          className="flex w-full flex-col items-center gap-2 rounded-xl py-1 text-center transition-transform duration-100 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer disabled:cursor-not-allowed"
        >
          <span className="relative inline-flex">
            <span className={item.isOn || item.hasError ? 'transition-opacity' : 'opacity-40 grayscale transition-opacity'}>
              <ConnectorLogo name={item.fullName} logo={item.logo} builtin={item.builtin} size={44} />
            </span>
            {item.hasError ? (
              <span
                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-surface"
                aria-label="Error"
              />
            ) : item.isOn ? (
              <span
                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-success ring-2 ring-surface"
                aria-label="Connected"
              />
            ) : null}
          </span>
          <span
            className={`w-full truncate text-xs font-medium leading-tight ${
              item.isOn || item.hasError ? 'text-fg' : 'text-fg-muted'
            }`}
          >
            {item.shortName}
          </span>
        </button>

        {/* Details popover */}
        {detailsOpen && (
          <div
            role="dialog"
            aria-label={`${item.fullName} details`}
            className={`absolute top-9 z-30 w-64 rounded-2xl border border-hairline bg-surface p-3.5 shadow-lg space-y-2.5 text-left ${
              alignRight ? 'right-0' : 'left-0'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5">
              <ConnectorLogo name={item.fullName} logo={item.logo} builtin={item.builtin} size={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-fg">{item.fullName}</div>
                <div className="truncate text-xs text-fg-muted">
                  {item.category}
                  {typeof item.toolCount === 'number' ? ` · ${item.toolCount} tools` : ''}
                </div>
              </div>
            </div>

            {item.errorText && (
              <div className={`text-xs break-words ${item.needsSignIn ? 'text-fg-muted' : 'font-mono text-danger-text'}`}>
                {item.errorText}
              </div>
            )}

            {!item.errorText && item.statusNote && (
              <div className="text-xs text-fg-muted">{item.statusNote}</div>
            )}

            {item.server && <McpServerSignIn server={item.server} dense />}

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {item.onReconnect && (
                <button
                  type="button"
                  onClick={() => {
                    item.onReconnect?.();
                    setOpenDetailsKey(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-3 py-1 text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5 stroke-[1.75]" /> Reconnect
                </button>
              )}
              {!item.server && item.canToggle && (
                <button
                  type="button"
                  disabled={item.busy}
                  onClick={() => {
                    item.onToggle();
                    setOpenDetailsKey(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-3 py-1 text-xs font-medium text-fg hover:bg-hover transition cursor-pointer disabled:opacity-50"
                >
                  {item.isOn ? 'Turn off' : 'Turn on'}
                </button>
              )}
              {item.onRemove && (
                <button
                  type="button"
                  onClick={item.onRemove}
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-3 py-1 text-xs font-medium text-danger-text hover:bg-danger-tint transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5 stroke-[1.75]" /> Remove
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const addTileAlignRight = connectedItems.length % 4 >= 2;

  return (
    <div ref={containerRef} className="space-y-5">
      {/* 1. Connected grid + "+ Add connector" last tile */}
      <section className="space-y-3" aria-label="Connected connectors">
        <div className="text-sm font-semibold text-fg">Connected</div>

        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
          {connectedItems.map((item, idx) => renderTile(item, idx))}

          {/* "+ Add connector" tile */}
          <div className="relative flex flex-col items-center rounded-2xl p-2 transition-colors hover:bg-hover/70">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={addMenuOpen}
              onClick={() => {
                setOpenDetailsKey(null);
                setAddMenuOpen((v) => !v);
              }}
              className="flex w-full flex-col items-center gap-2 rounded-xl py-1 text-center transition-transform duration-100 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
            >
              <span className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-dashed border-hairline bg-raised text-fg-muted transition hover:text-fg">
                <Plus className="h-5 w-5 stroke-[1.75]" />
              </span>
              <span className="w-full truncate text-xs font-medium leading-tight text-fg-muted">
                Add connector
              </span>
            </button>

            {addMenuOpen && (
              <div
                role="menu"
                aria-label="Add connector"
                className={`absolute top-full mt-1 z-30 w-52 rounded-2xl border border-hairline bg-surface p-1.5 shadow-lg ${
                  addTileAlignRight ? 'right-0' : 'left-0'
                }`}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onOpenAddMcp();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
                  <span>Add MCP server</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false);
                    void onImportMcp('antigravity');
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
                  <span>Import from Antigravity</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {showRestartNote && (
          <p className="text-xs text-fg-muted" role="status">
            Restart Antigravity to apply
          </p>
        )}
      </section>

      {/* 2. Available (collapsed by default) */}
      {availableItems.length > 0 && (
        <section className="space-y-3" aria-label="Available connectors">
          <button
            type="button"
            aria-expanded={availableOpen}
            onClick={() => setAvailableOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-xs font-medium text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint transition cursor-pointer"
          >
            {availableOpen ? (
              <ChevronDown className="h-3.5 w-3.5 stroke-[1.75]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 stroke-[1.75]" />
            )}
            <span>{availableOpen ? `Hide available (${availableItems.length})` : `Show available (${availableItems.length})`}</span>
          </button>

          {availableOpen && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {availableItems.map((item, idx) => renderTile(item, idx))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
