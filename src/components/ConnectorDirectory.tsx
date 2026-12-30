import { Skeleton } from './Skeleton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Info,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import type {
  AntigravityIntegration,
  AntigravityMcpOption,
  McpServerStatus,
  McpSnapshot,
  Project,
} from '../types';
import { ConnectorLogo } from './ConnectorLogo';
import { McpServerSignIn } from './McpServerSignIn';
import { McpServerSetup } from './McpServerSetup';
import { isGithubServer } from './GithubConnect';
import { PaneHeader, controlClass } from './settings/ui';
import { GoogleAppAccounts, WebAppAccounts } from './ConnectorAccounts';
import { createPortal } from 'react-dom';
import { showToast } from './Toast';
import { GiveAppsDialog, type GiveableApp } from './GiveAppsDialog';
import { appIsOn } from '../../shared/bot-app-access';

/**
 * Matches section 28 C3's ConnectorCatalogEntry contract (plus optional author if present).
 */
export interface CatalogEntry {
  id: string;
  name: string;
  description: string;
  details?: string;
  logo?: string;
  section: string;
  keywords: string[];
  source: 'antigravity' | 'mcp' | 'builtin';
  status: 'connected' | 'off' | 'available' | 'needs-sign-in' | 'error';
  connectable: boolean;
  homepage?: string;
  author?: string;
  /** Its servers in Nimbus, once added (some apps have several). */
  serverIds?: string[];
}

interface ConnectorCatalogBridge {
  getConnectorCatalog?: () => Promise<CatalogEntry[]>;
  connectConnector?: (id: string) => Promise<{ ok: boolean; error?: string; needsRestart?: boolean; reloaded?: boolean }>;
  disconnectConnector?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  signInConnector?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onConnectorsUpdated?: (cb: () => void) => () => void;
  openExternal?: (url: string) => Promise<unknown> | void;
}

const SECTION_ORDER = ['Google', 'Developer tools', 'Partners', 'Science'];
const SECTION_PREVIEW_COUNT = 6;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Format display names so raw slug ids ("i-have-adhd", "nimbus-hub") are always title-cased. */
export function formatDisplayName(rawName: string): string {
  const trimmed = (rawName || '').replace(/\bMCP\b/gi, 'apps').trim();
  if (!trimmed) return 'Connector';
  const lower = trimmed.toLowerCase();
  if (lower === 'nimbus-os-control') return 'Nimbus OS Control';
  if (/^[a-z0-9]+([-_][a-z0-9]+)+$/.test(trimmed)) {
    return trimmed
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return trimmed;
}

/** True only for actual Google products (author is Google LLC, or id/name starts with google/gmail). */
function isGoogleProduct(entry: CatalogEntry): boolean {
  if (entry.author && /^google\b/i.test(entry.author.trim())) return true;
  const strippedId = entry.id.replace(/^(agy:|mcp:|plugin:|builtin:)/i, '').trim().toLowerCase();
  const lowerName = entry.name.trim().toLowerCase();
  if (/^(google|gmail|gdocs|gsheets|gdrive|gcal|gcalendar|gslides)\b/.test(strippedId)) return true;
  if (/^(google|gmail)\b/.test(lowerName)) return true;
  return false;
}

/** Keep non-Google entries (e.g. "Adspirer Marketing Analytics") out of the Google section. */
function normalizeSection(entry: CatalogEntry): string {
  if (entry.status !== 'available') return 'Connected';
  const rawSection = (entry.section || '').trim();
  if (rawSection === 'Google') {
    if (isGoogleProduct(entry)) return 'Google';
    const hay = `${entry.name} ${entry.description} ${(entry.keywords || []).join(' ')}`.toLowerCase();
    if (/\b(dev|developer|code|cloud|database|api|sdk|cli|git|docker|terminal|postman|kubernetes|terraform|ci\/cd)\b/.test(hay)) {
      return 'Developer tools';
    }
    return 'Partners';
  }
  return rawSection || 'Partners';
}

function mapFallbackSection(category?: string, name?: string, id?: string): string {
  const probe: CatalogEntry = {
    id: id || '',
    name: name || '',
    description: category || '',
    section: '',
    keywords: [],
    source: 'antigravity',
    status: 'available',
    connectable: false,
  };
  if (isGoogleProduct(probe)) return 'Google';
  const hay = `${category || ''} ${name || ''}`.toLowerCase();
  if (/science|bio|literature|arxiv|pubmed|clinical/.test(hay)) return 'Science';
  if (/dev|tool|code|cloud|database|observ|git|terminal|postman|docker|supabase|cloudflare|netlify|arize|harness/.test(hay)) {
    return 'Developer tools';
  }
  return 'Partners';
}

function buildFallbackCatalog(
  mcp: McpSnapshot,
  integrations: AntigravityIntegration[],
  mcpOptions: AntigravityMcpOption[],
): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  const sortedServers = [...mcp.servers].sort((a, b) => Number(Boolean(b.builtin)) - Number(Boolean(a.builtin)));
  for (const srv of sortedServers) {
    const id = srv.builtin ? 'builtin:nimbus-os-control' : `mcp:${srv.id}`;
    seenIds.add(id);
    seenIds.add(srv.id);
    seenIds.add(`mcp:${srv.id}`);
    seenNames.add(norm(srv.name));
    const status: CatalogEntry['status'] = srv.needsSignIn
      ? 'needs-sign-in'
      : srv.status === 'error'
        ? 'error'
        : srv.enabled
          ? srv.status === 'disconnected' ? 'error' : 'connected'
          : 'off';
    const desc = srv.builtin
      ? 'Control apps, files, clipboard, and desktop actions'
      : srv.description || `${srv.toolCount} app actions`;
    entries.push({
      id,
      name: formatDisplayName(srv.name),
      description: desc,
      details: srv.error || desc,
      section: 'Connected',
      keywords: [srv.name, srv.id, srv.transport, srv.builtin ? 'os desktop builtin' : 'mcp server'],
      source: srv.builtin ? 'builtin' : 'mcp',
      status,
      connectable: true,
    });
  }

  for (const item of integrations) {
    if (seenIds.has(item.id) || seenNames.has(norm(item.name))) continue;
    seenIds.add(item.id);
    seenNames.add(norm(item.name));
    const desc = item.category ? `${item.category} integration` : 'Antigravity plugin';
    entries.push({
      id: item.id,
      name: formatDisplayName(item.name),
      description: desc,
      details: desc,
      logo: item.logo,
      section: 'Connected',
      keywords: [item.name, item.category || '', item.cli || '', item.kind],
      source: 'antigravity',
      status: item.connected ? 'connected' : 'off',
      connectable: true,
    });
  }

  for (const opt of mcpOptions) {
    if (seenIds.has(opt.id) || seenIds.has(`mcp:${opt.id}`) || seenNames.has(norm(opt.name))) continue;
    seenIds.add(opt.id);
    seenNames.add(norm(opt.name));
    const status: CatalogEntry['status'] = opt.connected
      ? 'connected'
      : opt.needsSignIn
        ? 'needs-sign-in'
        : 'available';
    const desc = [opt.category?.replace(/\bMCP\b/gi, 'apps')]
      .filter(Boolean)
      .join(' · ') || 'Antigravity connector';
    entries.push({
      id: `agy:${opt.id}`,
      name: formatDisplayName(opt.name),
      description: desc,
      details: desc,
      section: status === 'available' ? mapFallbackSection(opt.category, opt.name, opt.id) : 'Connected',
      keywords: [opt.name, opt.id, opt.category || '', opt.transport || ''],
      source: 'antigravity',
      status,
      connectable: opt.manageable,
    });
  }

  return entries;
}

export interface ConnectorDirectoryProps {
  mcp: McpSnapshot;
  integrations: AntigravityIntegration[];
  mcpOptions: AntigravityMcpOption[];
  bots: Project[];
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
 * Polished Connector Directory for Settings → Connected apps (Round 20):
 * - Sticky 40px rounded-xl search bar with subtle bottom fade (`/` focuses, Esc clears).
 * - Calm 52px two-column rows with uniform 36px rounded-[10px] logos, 6px status dots, hover "Add" pill, and hover-revealed ⋯ menus.
 * - Normal-case section headers (no chevrons), hairline divider under Connected, and "Import" link beside Connected.
 */
export const ConnectorDirectory: React.FC<ConnectorDirectoryProps> = ({
  mcp,
  integrations,
  mcpOptions,
  bots,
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
  const bridge =
    typeof window !== 'undefined' ? (window.nimbus as unknown as ConnectorCatalogBridge | undefined) : undefined;
  const hasCatalogApi = typeof bridge?.getConnectorCatalog === 'function';

  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(hasCatalogApi);
  const [query, setQuery] = useState('');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [openPopover, setOpenPopover] = useState<{ id: string; mode: 'menu' | 'details' } | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  /** Give apps to bots, with these apps already chosen. */
  const [giving, setGiving] = useState<string[] | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const fetchCatalog = useCallback(async () => {
    if (!bridge?.getConnectorCatalog) return;
    try {
      const items = await bridge.getConnectorCatalog();
      if (Array.isArray(items)) setCatalog(items);
    } catch {
      // Fall back to existing lists if the catalog call fails.
    } finally {
      setCatalogLoading(false);
    }
  }, [bridge]);

  useEffect(() => {
    if (!hasCatalogApi) return;
    void fetchCatalog();
    const unsub = bridge?.onConnectorsUpdated?.(() => {
      void fetchCatalog();
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [hasCatalogApi, fetchCatalog, bridge]);

  // Global `/` shortcut focuses search; Esc closes popovers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openPopover) {
          e.stopPropagation();
          setOpenPopover(null);
        }
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) return;
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [openPopover]);

  // Close open popover on outside click.
  useEffect(() => {
    if (!openPopover) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      // The app sheet is drawn in a portal: clicks in it are not "outside"; it closes itself
      if (target?.closest?.('[data-connector-sheet-root]')) return;
      if (rootRef.current && !rootRef.current.contains(target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openPopover]);

  const fallbackEntries = useMemo(
    () => buildFallbackCatalog(mcp, integrations, mcpOptions),
    [mcp, integrations, mcpOptions],
  );

  // Normalize display names and sections in UI (P1).
  const entries = useMemo(() => {
    const raw = catalog ?? fallbackEntries;
    return raw.map((entry) => ({
      ...entry,
      name: entry.source === 'builtin' ? 'This computer' : formatDisplayName(entry.name),
      section: normalizeSection(entry),
    }));
  }, [catalog, fallbackEntries]);

  const findServer = useCallback(
    (entry: CatalogEntry): McpServerStatus | undefined => {
      if (entry.id === 'builtin:nimbus-os-control') {
        return mcp.servers.find((s) => s.builtin || s.id === 'nimbus-os-control');
      }
      const stripped = entry.id.replace(/^(mcp:|agy:)/, '');
      return (
        mcp.servers.find((s) => s.id === stripped || `mcp:${s.id}` === entry.id) ||
        mcp.servers.find((s) => norm(s.name) === norm(entry.name))
      );
    },
    [mcp.servers],
  );

  const resolveBotIntegrationId = useCallback(
    (entry: CatalogEntry): string => {
      if (entry.id === 'builtin:nimbus-os-control') return 'mcp:nimbus-os-control';
      const exact = integrations.find((i) => i.id === entry.id);
      if (exact) return exact.id;
      const byName = integrations.find((i) => norm(i.name) === norm(entry.name));
      if (byName) return byName.id;
      const stripped = entry.id.replace(/^agy:/, '');
      const byPlugin = integrations.find((i) => i.id === `plugin:${stripped}` || i.id === `mcp:${stripped}`);
      if (byPlugin) return byPlugin.id;
      return entry.id;
    },
    [integrations],
  );

  /** Connected apps that can be given to bots (this computer's own tools are every bot's already). */
  const giveable = useMemo<GiveableApp[]>(
    () =>
      entries
        .filter((e) => e.source !== 'builtin' && (e.status === 'connected' || e.status === 'needs-sign-in') && !/nimbus-?(hub|os-control)/i.test(`${e.id} ${e.name.replace(/\s+/g, '-')}`))
        .map((e) => {
          const bare = e.id.replace(/^(mcp:|agy:|plugin:)/, '');
          const same = integrations.filter((i) => [e.id, bare, `plugin:${bare}`, `mcp:${bare}`].includes(i.id) || norm(i.name) === norm(e.name));
          const srv = findServer(e);
          // Every signed-in account of a web app is its own server
          const family = srv ? mcp.servers.filter((s) => s.id === srv.id || (srv.url && s.transport === 'http' && s.url === srv.url)) : [];
          return {
            id: e.id,
            name: e.name,
            logo: e.logo,
            needsSignIn: e.status === 'needs-sign-in',
            integrationIds: [...new Set([resolveBotIntegrationId(e), ...same.map((i) => i.id)])],
            serverIds: family.map((s) => s.id),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [entries, integrations, mcp.servers, findServer, resolveBotIntegrationId],
  );

  const handleConnect = async (entry: CatalogEntry) => {
    setConnectingId(entry.id);
    try {
      if (bridge?.connectConnector && catalog !== null) {
        const res = await bridge.connectConnector(entry.id);
        if (!res.ok) {
          showToast({ text: res.error || `Could not connect ${entry.name}`, tone: 'danger' });
        } else {
          if (res.reloaded === false) showToast({ text: `Bots can use ${entry.name} once the current job ends` });
          await fetchCatalog();
          // Not ready yet (a sign-in, an address, a key, a missing program): go straight to its sheet, where that is done
          const now = (await bridge.getConnectorCatalog?.().catch(() => null))?.find((e) => e.id === entry.id);
          if (now?.status === 'needs-sign-in' || now?.status === 'error') setOpenPopover({ id: entry.id, mode: 'details' });
        }
        return;
      }
      const srv = findServer(entry);
      if (srv) {
        await onToggleServer(srv.id, true);
        return;
      }
      const rawId = entry.id.replace(/^agy:/, '');
      await onSetAntigravityMcp(rawId, true);
      showToast({ text: 'Restart Antigravity to finish' });
    } finally {
      setConnectingId(null);
    }
  };

  // Antigravity plugins (Google Slides, Gmail...) sign in on the provider's own page in the browser
  const handleSignIn = async (entry: CatalogEntry) => {
    setConnectingId(entry.id);
    try {
      const res = await bridge?.signInConnector?.(entry.id);
      if (!res?.ok) showToast({ text: res?.error || `Could not open sign-in for ${entry.name}`, tone: 'danger' });
      else showToast({ text: `Finish signing in to ${entry.name} in your browser` });
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async (entry: CatalogEntry) => {
    setConnectingId(entry.id);
    setOpenPopover(null);
    try {
      if (bridge?.disconnectConnector && catalog !== null) {
        const res = await bridge.disconnectConnector(entry.id);
        if (!res.ok) {
          showToast({ text: res.error || `Could not disconnect ${entry.name}`, tone: 'danger' });
        } else {
          await fetchCatalog();
        }
        return;
      }
      const srv = findServer(entry);
      if (srv) {
        await onToggleServer(srv.id, false);
        return;
      }
      const rawId = entry.id.replace(/^agy:/, '');
      const opt = mcpOptions.find((o) => o.id === rawId);
      if (opt) {
        await onSetAntigravityMcp(opt.id, false);
        return;
      }
      const intId = resolveBotIntegrationId(entry);
      onToggleIntegration(intId, false);
    } finally {
      setConnectingId(null);
    }
  };

  const handleOpenExternal = (entry: CatalogEntry) => {
    if (entry.homepage && bridge?.openExternal) {
      void bridge.openExternal(entry.homepage);
      return;
    }
    showToast({ text: `Install ${entry.name} in Antigravity to use it here.` });
  };

  const closeGiving = useCallback(() => setGiving(null), []);
  const trimmedQuery = query.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!trimmedQuery) return [];
    return entries.filter((entry) => {
      const hay = [entry.name, entry.description, entry.details || '', entry.section, ...(entry.keywords || [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(trimmedQuery);
    });
  }, [entries, trimmedQuery]);

  const { connectedEntries, catalogSections } = useMemo(() => {
    const conn: CatalogEntry[] = [];
    const bySection = new Map<string, CatalogEntry[]>();

    for (const entry of entries) {
      if (/nimbus-?hub/i.test(entry.id)) continue; // how bots reach Nimbus, not an app
      if (entry.status !== 'available') {
        conn.push(entry);
      } else {
        const sec = entry.section || 'Partners';
        const list = bySection.get(sec) || [];
        list.push(entry);
        bySection.set(sec, list);
      }
    }

    const orderedKeys = [
      ...SECTION_ORDER.filter((s) => bySection.has(s)),
      ...Array.from(bySection.keys())
        .filter((s) => !SECTION_ORDER.includes(s))
        .sort((a, b) => a.localeCompare(b)),
    ];

    return {
      connectedEntries: conn,
      catalogSections: orderedKeys.map((name) => ({ name, items: bySection.get(name)! })),
    };
  }, [entries]);

  const renderRow = (entry: CatalogEntry, index: number) => {
    const srv = findServer(entry);
    const botIntegrationId = resolveBotIntegrationId(entry);
    const offForBot = entry.status !== 'available' && disabledIntegrationIds.includes(botIntegrationId);
    const isBusy =
      connectingId === entry.id || busyId === entry.id || busyId === entry.id.replace(/^(agy:|mcp:)/, '');
    const isNeedsAttention = entry.status === 'needs-sign-in' || entry.status === 'error';
    const isAvailable = entry.status === 'available';
    const isOpen = openPopover?.id === entry.id;
    const isDetailsMode = isOpen && openPopover?.mode === 'details';
    const alignRight = index % 2 === 1;

    const subtitle = offForBot ? 'Off for this bot' : srv?.needsSetup ? 'Needs your details' : entry.status === 'needs-sign-in' ? 'Needs a sign-in' : entry.status === 'error' ? 'Not working right now' : entry.description.replace(/\bMCP\b/gi, 'apps');

    // 6px status dot shown before the name on Connected rows (P2)
    const statusDotClass =
      entry.status === 'error'
        ? 'bg-danger'
        : entry.status === 'needs-sign-in'
          ? 'bg-warning'
          : offForBot || entry.status === 'off'
            ? 'bg-fg-faint'
            : 'bg-success';

    const renderPopoverActions = (inSheet = false) => (
      <div className="space-y-2.5">
        {isNeedsAttention && !(inSheet && entry.status === 'needs-sign-in') && (
          <div
            className={`rounded-xl px-2.5 py-2 text-xs ${
              entry.status === 'error'
                ? 'bg-danger-tint text-danger-text'
                : 'bg-warning-tint text-warning-text'
            }`}
          >
            {srv?.error || (entry.status === 'needs-sign-in' ? 'Sign in required to use this connector.' : 'Connection error.')}
          </div>
        )}

        {srv && !(inSheet && (srv.setup?.length || (srv.transport === 'http' && !srv.builtin))) && <McpServerSignIn server={srv} dense />}

        {!srv && !entry.serverIds?.length && entry.source === 'antigravity' && entry.status === 'needs-sign-in' && bridge?.signInConnector && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setOpenPopover(null);
              void handleSignIn(entry);
            }}
            className="w-full rounded-xl border border-hairline bg-raised px-2.5 py-1.5 text-xs font-medium text-fg transition hover:bg-hover disabled:opacity-50 cursor-pointer"
          >
            Sign in
          </button>
        )}

        <div className="flex flex-col gap-0.5">
          {!isAvailable && (
            <button
              type="button"
              onClick={() => {
                onToggleIntegration(botIntegrationId, offForBot);
                setOpenPopover(null);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
            >
              <span>{offForBot ? 'Turn on for this bot' : 'Turn off for this bot'}</span>
            </button>
          )}

          {isAvailable && entry.connectable && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setOpenPopover(null);
                void handleConnect(entry);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-accent-text hover:bg-hover transition cursor-pointer disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5 stroke-[1.75]" />
              <span>Add</span>
            </button>
          )}

          {isAvailable && !entry.connectable && (
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                handleOpenExternal(entry);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
              <span>{entry.homepage ? 'Open in Antigravity' : 'Install in Antigravity'}</span>
            </button>
          )}

          {srv && (
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                void onReconnectServer(srv.id);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
              <span>Reconnect</span>
            </button>
          )}

          {inSheet && entry.homepage && (
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                handleOpenExternal(entry);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
              <span>Open website</span>
            </button>
          )}

          {!isAvailable && entry.source !== 'builtin' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDisconnect(entry)}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer disabled:opacity-50"
            >
              <Unplug className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
              <span>Disconnect</span>
            </button>
          )}

          {/* GitHub is there for everyone: it can be disconnected, not removed */}
          {srv && !srv.builtin && !(isGithubServer(srv) && !srv.account) && (
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                onRemoveServer(srv.id);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-danger-text hover:bg-danger-tint transition cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5 stroke-[1.75]" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </div>
    );

    return (
      <div
        key={entry.id}
        className="group/row relative flex min-h-[52px] items-center rounded-xl -mx-2 transition hover:bg-hover"
        data-connector-id={entry.id}
        data-connector-status={entry.status}
      >
        {/* Full-row touch box opens details popover */}
        <button
          type="button"
          onClick={() => {
            setOpenPopover((cur) =>
              cur?.id === entry.id && cur.mode === 'details' ? null : { id: entry.id, mode: 'details' },
            );
          }}
          className="flex min-h-[52px] min-w-0 flex-1 items-center gap-3 rounded-xl py-2 pl-2 pr-12 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
        >
          <span className={`shrink-0 transition-opacity ${offForBot ? 'opacity-50' : ''}`}>
            <ConnectorLogo
              name={entry.name}
              logo={entry.logo}
              builtin={entry.source === 'builtin'}
              size={36}
            />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {isNeedsAttention && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`} aria-hidden />}
              <span className="truncate text-sm font-medium leading-snug text-fg">{entry.name}</span>
            </div>
            <div className="truncate text-xs leading-snug text-fg-muted">{subtitle}</div>
          </div>
        </button>

        {/* Right action */}
        <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 shrink-0 [&>button]:pointer-events-auto">
          {isAvailable && entry.connectable ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={(e) => {
                e.stopPropagation();
                setOpenPopover(null);
                void handleConnect(entry);
              }}
              aria-label={`Add ${entry.name}`}
              title={`Add ${entry.name}`}
              className="inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-fg-muted transition-all group-hover/row:bg-accent-tint group-hover/row:px-2.5 group-hover/row:text-accent-text focus-visible:bg-accent-tint focus-visible:px-2.5 focus-visible:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer disabled:opacity-50"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin stroke-[1.75]" />
              ) : (
                <>
                  <Plus className="h-4 w-4 stroke-[1.75] group-hover/row:hidden group-focus-within/row:hidden" />
                  <span className="hidden text-xs font-medium group-hover/row:inline group-focus-within/row:inline">
                    Add
                  </span>
                </>
              )}
            </button>
          ) : isAvailable && !entry.connectable ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenPopover(null);
                handleOpenExternal(entry);
              }}
              aria-label={`Open ${entry.name} in Antigravity`}
              title={entry.homepage ? `Open ${entry.name}` : `Install ${entry.name} in Antigravity`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-fg-muted opacity-70 transition hover:bg-surface hover:text-fg hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5 stroke-[1.75]" />
            </button>
          ) : isNeedsAttention ? (
            <button
              type="button"
              aria-label={`${entry.name} needs attention`}
              aria-haspopup="menu"
              aria-expanded={isOpen}
              title={srv?.needsSetup ? 'Needs your details' : entry.status === 'needs-sign-in' ? 'Sign in required' : 'Connection issue'}
              onClick={(e) => {
                e.stopPropagation();
                if (srv?.needsSetup || entry.status === 'needs-sign-in' || !srv) {
                  setOpenPopover({ id: entry.id, mode: 'details' });
                  return;
                }
                setOpenPopover((cur) =>
                  cur?.id === entry.id && cur.mode === 'menu' ? null : { id: entry.id, mode: 'menu' },
                );
              }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
                entry.status === 'error' ? 'text-danger-text' : 'text-warning-text'
              }`}
            >
              <Info className="h-4 w-4 stroke-[1.75]" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Options for ${entry.name}`}
              aria-haspopup="menu"
              aria-expanded={isOpen}
              title="Options"
              onClick={(e) => {
                e.stopPropagation();
                setOpenPopover((cur) =>
                  cur?.id === entry.id && cur.mode === 'menu' ? null : { id: entry.id, mode: 'menu' },
                );
              }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-fg-muted transition hover:bg-surface hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
                isOpen ? 'opacity-100 bg-surface text-fg' : 'opacity-0 group-hover/row:opacity-100'
              }`}
            >
              <MoreHorizontal className="h-4 w-4 stroke-[1.75]" />
            </button>
          )}
        </div>

        {/* An app's sheet: what it is, its accounts, and what you can do with it */}
        {isDetailsMode &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${entry.name} details`}
              data-connector-sheet-root
              className="nimbus-overlay app-no-drag fixed inset-0 z-[70] flex items-center justify-center bg-fg/20 p-4 backdrop-blur-sm"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setOpenPopover(null);
              }}
            >
              <div data-connector-sheet className="nimbus-sheet flex max-h-[min(80vh,640px)] w-[min(460px,100%)] flex-col overflow-hidden rounded-[22px] border border-hairline bg-surface text-fg shadow-2xl">
                <div className="flex items-start gap-3 px-6 pb-2 pt-6">
                  <ConnectorLogo name={entry.name} logo={entry.logo} builtin={entry.source === 'builtin'} size={36} />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[15px] font-semibold text-fg">{entry.name}</h2>
                    <p className="mt-1 text-xs leading-relaxed text-fg-muted whitespace-pre-line">
                      {(entry.details || entry.description).replace(/\bMCP\b/gi, 'apps')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenPopover(null)}
                    aria-label="Close"
                    autoFocus
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X className="h-4 w-4 stroke-[1.75]" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-6 pb-5 pt-2">
                  {entry.source !== 'builtin' && <GoogleAppAccounts appId={entry.id.replace(/^(agy:|plugin:)/, '')} label={entry.name} bots={bots} />}
                  {srv?.setup?.length && !isAvailable ? <McpServerSetup key={srv.id} server={srv} /> : null}
                  {srv && srv.transport === 'http' && !srv.builtin && !srv.needsSetup && <WebAppAccounts server={srv} servers={mcp.servers} bots={bots} />}
                  {/* An app with several servers: each one that still needs something from the person */}
                  {!srv && !isAvailable && mcp.servers.filter((s) => entry.serverIds?.includes(s.id)).map((s) => (
                    <div key={s.id} className="space-y-1 pt-1">
                      <h3 className="text-[13px] font-medium text-fg">{s.name.split(' · ').pop()}</h3>
                      {s.needsSetup ? <McpServerSetup server={s} /> : s.transport === 'http' ? <WebAppAccounts server={s} servers={mcp.servers} bots={bots} /> : null}
                      {s.status === 'error' && !s.needsSignIn && !s.needsSetup && (
                        <div className="flex items-start justify-between gap-3 text-xs leading-relaxed text-fg-muted">
                          <span>{s.error}</span>
                          <button type="button" onClick={() => void onReconnectServer(s.id)} className="shrink-0 rounded-md text-fg cursor-pointer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Reconnect</button>
                        </div>
                      )}
                    </div>
                  ))}
                  {(() => {
                    const app = giveable.find((a) => a.id === entry.id);
                    if (!app || !bots.length) return null;
                    const on = bots.filter((b) => appIsOn(b, app)).length;
                    // Accounts choose their own bots; this says only what they do not
                    const perAccount = srv?.transport === 'http' || /^(agy:|plugin:)?(gmail|gdrive|gdocs|gsheets|gslides|gcalendar)$/.test(entry.id);
                    if (perAccount && on === bots.length) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenPopover(null);
                          setGiving([app.id]);
                        }}
                        className="-mx-3 flex min-h-[44px] w-[calc(100%+1.5rem)] items-center justify-between gap-3 rounded-xl px-3 text-left text-sm text-fg transition-colors hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                      >
                        <span>{perAccount ? `Turned off for ${bots.length - on} ${bots.length - on === 1 ? 'bot' : 'bots'}` : 'Bots'}</span>
                        <span className="text-[13px] text-fg-muted">{perAccount ? 'Change' : on === bots.length ? 'Every bot' : `${on} of ${bots.length}`}</span>
                      </button>
                    );
                  })()}
                  {isAvailable && entry.connectable ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setOpenPopover(null);
                        void handleConnect(entry);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent transition hover:opacity-90 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[2]" /> Add {entry.name}
                    </button>
                  ) : !isAvailable ? (
                    <div className="-mx-2.5 border-t border-hairline pt-2 [&_button]:text-[13px]">{renderPopoverActions(true)}</div>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Action menu */}
        {isOpen && !isDetailsMode && (
          <div
            role={isDetailsMode ? 'dialog' : 'menu'}
            aria-label={isDetailsMode ? `${entry.name} details` : `${entry.name} options`}
            className={`absolute top-full mt-1 z-30 rounded-2xl border border-hairline bg-surface p-3 shadow-lg ${
              isDetailsMode ? 'w-72' : 'w-60'
            } ${alignRight ? 'right-0' : 'left-0'}`}
            onClick={(e) => e.stopPropagation()}
          >
            {isDetailsMode && (
              <div className="mb-2.5 space-y-2 border-b border-hairline pb-2.5">
                <div className="flex items-start gap-2.5">
                  <ConnectorLogo
                    name={entry.name}
                    logo={entry.logo}
                    builtin={entry.source === 'builtin'}
                    size={36}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-fg">{entry.name}</div>
                    <div className="truncate text-xs text-fg-muted">
                      {entry.section}
                      {srv ? ` · ${srv.toolCount} tools` : ''}
                    </div>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-fg-muted">
                  {(entry.details || entry.description).replace(/\bMCP\b/gi, 'apps')}
                </p>
                {entry.homepage && (
                  <button
                    type="button"
                    onClick={() => handleOpenExternal(entry)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent-text hover:underline cursor-pointer"
                  >
                    <span>Homepage</span>
                    <ExternalLink className="h-3 w-3 stroke-[1.75]" />
                  </button>
                )}
              </div>
            )}

            {renderPopoverActions()}
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={rootRef} className="space-y-4" data-catalog-source={catalog !== null ? 'api' : 'fallback'}>
      <PaneHeader title="Connected apps" hint="Press an app to add accounts and choose its bots.">
        <button
          type="button"
          onClick={() => {
            setOpenPopover(null);
            onOpenAddMcp();
          }}
          className={`${controlClass} inline-flex items-center gap-1.5 bg-fg text-canvas cursor-pointer`}
        >
          <Plus className="h-3.5 w-3.5 stroke-[2]" aria-hidden /> Add app
        </button>
      </PaneHeader>
      {giving && <GiveAppsDialog apps={giveable} bots={bots} initialApps={giving} onClose={closeGiving} />}
      {catalogLoading && catalog === null && fallbackEntries.length === 0 && <Skeleton avatar lines={4} label="Loading connected apps" />}
      {/* Sticky 40px rounded-xl search bar with subtle bottom fade (P3) */}
      {entries.length > 12 && <div className="sticky top-0 z-20 -mx-2 bg-surface px-2 pt-0.5 pb-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 stroke-[1.75] text-fg-faint" />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation();
                setQuery('');
              }
            }}
            placeholder="Search apps"
            aria-label="Search apps"
            className="h-10 w-full rounded-xl border border-transparent bg-hover pl-9 pr-9 text-sm text-fg placeholder:text-fg-faint transition focus:border-accent focus:bg-input focus:outline-none focus:ring-2 focus:ring-accent-tint"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-fg-muted hover:bg-surface hover:text-fg transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5 stroke-[1.75]" />
            </button>
          )}
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -bottom-4 h-4 bg-gradient-to-b from-surface to-transparent"
        />
      </div>}

      {/* Search mode: flat two-column list */}
      {trimmedQuery ? (
        searchResults.length === 0 ? (
          <div className="py-10 text-center text-sm text-fg-muted">
            No apps match “{query.trim()}”
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 min-[640px]:grid-cols-2">
            {searchResults.map((entry, idx) => renderRow(entry, idx))}
          </div>
        )
      ) : (
        <div className="space-y-7">
          {/* Connected section + Import link + Add connected app row + hairline divider */}
          <section className="space-y-3" aria-label="Connected apps">
            <div className="grid grid-cols-1 gap-x-6 gap-y-2 min-[640px]:grid-cols-2">
              {connectedEntries.map((entry, idx) => renderRow(entry, idx))}

            </div>
            <div className="flex gap-5 text-[13px] text-fg-muted">
              {giveable.length > 0 && bots.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    setGiving([]);
                  }}
                  className="rounded-md transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  Give apps to bots
                </button>
              )}
              <button type="button" onClick={() => void onImportMcp('antigravity')} className="rounded-md transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer">
                Import from Antigravity
              </button>
            </div>
          </section>

          {/* Catalog sections (Google, Developer tools, Partners, Science, …) */}
          {catalogSections.map(({ name, items }) => {
            const expanded = Boolean(expandedSections[name]);
            const canExpand = items.length > SECTION_PREVIEW_COUNT;
            const visibleItems = expanded || !canExpand ? items : items.slice(0, SECTION_PREVIEW_COUNT);
            const toggle = () => setExpandedSections((cur) => ({ ...cur, [name]: !cur[name] }));
            return (
              <section key={name} className="space-y-3" aria-label={name}>
                <div className="flex items-center justify-between gap-2">
                  {canExpand ? (
                    <button
                      type="button"
                      onClick={toggle}
                      aria-expanded={expanded}
                      className="rounded-md text-[13px] font-semibold text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint transition cursor-pointer"
                    >
                      {name}
                    </button>
                  ) : (
                    <div className="text-[13px] font-semibold text-fg-muted">{name}</div>
                  )}

                  {canExpand && (
                    <button
                      type="button"
                      onClick={toggle}
                      className="rounded-md px-1.5 py-0.5 text-xs text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint transition cursor-pointer"
                    >
                      {expanded ? 'Show less' : `Show all (${items.length})`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-x-6 gap-y-2 min-[640px]:grid-cols-2">
                  {visibleItems.map((entry, idx) => renderRow(entry, idx))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
