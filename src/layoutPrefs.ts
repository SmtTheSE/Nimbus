import { useEffect, useState } from 'react';
import type { InspectorTab } from './components/RightInspector';

const KEYS = {
  historyOpen: 'nimbus.layout.historyOpen',
  drawerTab: 'nimbus.layout.drawerTab',
  drawerWidth: 'nimbus.layout.drawerWidth',
  lastThreadByBot: 'nimbus.layout.lastThreadByBot',
  density: 'nimbus.density',
  titleBar: 'nimbus.layout.titleBar',
  railExpanded: 'nimbus.layout.railExpanded',
  pinnedBots: 'nimbus.layout.pinnedBots',
  seasonalEffects: 'nimbus.seasonalEffects',
} as const;

export type DensityMode = 'comfortable' | 'compact';
export type TitleBarMode = 'separate' | 'merged';
const TITLEBAR_EVENT = 'nimbus-titlebar-change';
const PINNED_BOTS_EVENT = 'nimbus-pinned-bots-change';
const SEASONAL_EVENT = 'nimbus-seasonal-effects-change';

export const MIN_DRAWER_WIDTH = 300;
export const MAX_DRAWER_WIDTH = 560;
export const DEFAULT_DRAWER_WIDTH = 372;

export function clampDrawerWidth(w: number): number {
  if (!Number.isFinite(w)) return DEFAULT_DRAWER_WIDTH;
  return Math.min(MAX_DRAWER_WIDTH, Math.max(MIN_DRAWER_WIDTH, Math.round(w)));
}

export function loadSavedHistoryOpen(): boolean {
  try {
    return localStorage.getItem(KEYS.historyOpen) === 'true';
  } catch {
    return false;
  }
}

export function saveHistoryOpen(open: boolean): void {
  try {
    localStorage.setItem(KEYS.historyOpen, String(open));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedRailExpanded(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.railExpanded);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveRailExpanded(expanded: boolean): void {
  try {
    localStorage.setItem(KEYS.railExpanded, String(expanded));
  } catch {
    // ignore storage errors
  }
}

export function loadPinnedBotIds(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.pinnedBots);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function savePinnedBotIds(ids: string[]): void {
  try {
    const unique = Array.from(new Set(ids));
    localStorage.setItem(KEYS.pinnedBots, JSON.stringify(unique));
    window.dispatchEvent(new Event(PINNED_BOTS_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function togglePinnedBotId(botId: string): string[] {
  const current = loadPinnedBotIds();
  const next = current.includes(botId) ? current.filter((id) => id !== botId) : [...current, botId];
  savePinnedBotIds(next);
  return next;
}

export function usePinnedBotIds() {
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedBotIds());

  useEffect(() => {
    const sync = () => setPinnedIds(loadPinnedBotIds());
    window.addEventListener(PINNED_BOTS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(PINNED_BOTS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const togglePin = (botId: string) => {
    setPinnedIds(togglePinnedBotId(botId));
  };

  return { pinnedIds, togglePin };
}

export function loadSavedSeasonalEffects(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.seasonalEffects);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveSeasonalEffects(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.seasonalEffects, String(enabled));
    window.dispatchEvent(new Event(SEASONAL_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function useSeasonalEffects() {
  const [seasonalEffects, setState] = useState<boolean>(() => loadSavedSeasonalEffects());

  useEffect(() => {
    const sync = () => setState(loadSavedSeasonalEffects());
    window.addEventListener(SEASONAL_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SEASONAL_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setSeasonalEffects = (enabled: boolean) => {
    saveSeasonalEffects(enabled);
    setState(enabled);
  };

  return { seasonalEffects, setSeasonalEffects };
}

export function loadSavedDrawerTab(): InspectorTab | null {
  try {
    const raw = localStorage.getItem(KEYS.drawerTab);
    if (raw === 'mcp' || raw === 'explorer' || raw === 'agents' || raw === 'brain') return raw;
    return null;
  } catch {
    return null;
  }
}

export function saveDrawerTab(tab: InspectorTab | null): void {
  try {
    if (tab) localStorage.setItem(KEYS.drawerTab, tab);
    else localStorage.removeItem(KEYS.drawerTab);
  } catch {
    // ignore storage errors
  }
}

export function loadSavedDrawerWidth(): number {
  try {
    const raw = Number(localStorage.getItem(KEYS.drawerWidth));
    return raw ? clampDrawerWidth(raw) : DEFAULT_DRAWER_WIDTH;
  } catch {
    return DEFAULT_DRAWER_WIDTH;
  }
}

export function saveDrawerWidth(width: number): void {
  try {
    localStorage.setItem(KEYS.drawerWidth, String(clampDrawerWidth(width)));
  } catch {
    // ignore storage errors
  }
}

export function loadLastThreadsByBot(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEYS.lastThreadByBot);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLastThreadForBot(botId: string, threadId: string): void {
  if (!botId || !threadId) return;
  try {
    const map = loadLastThreadsByBot();
    if (map[botId] === threadId) return;
    map[botId] = threadId;
    localStorage.setItem(KEYS.lastThreadByBot, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function loadDensity(): DensityMode {
  try {
    return localStorage.getItem(KEYS.density) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export function applyDensity(mode: DensityMode): void {
  if (typeof document === 'undefined') return;
  if (mode === 'compact') document.documentElement.dataset.density = 'compact';
  else delete document.documentElement.dataset.density;
}

export function useDensity() {
  const [density, setDensityState] = useState<DensityMode>(() => loadDensity());

  useEffect(() => {
    applyDensity(density);
  }, [density]);

  const setDensity = (next: DensityMode) => {
    setDensityState(next);
    applyDensity(next);
    try {
      localStorage.setItem(KEYS.density, next);
    } catch {
      // ignore storage errors
    }
  };

  return { density, setDensity };
}

export function loadTitleBarMode(): TitleBarMode {
  try {
    return localStorage.getItem(KEYS.titleBar) === 'merged' ? 'merged' : 'separate';
  } catch {
    return 'separate';
  }
}

export function saveTitleBarMode(mode: TitleBarMode): void {
  try {
    localStorage.setItem(KEYS.titleBar, mode);
    window.dispatchEvent(new Event(TITLEBAR_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function useTitleBarMode() {
  const [titleBar, setTitleBarState] = useState<TitleBarMode>(() => loadTitleBarMode());

  useEffect(() => {
    const sync = () => setTitleBarState(loadTitleBarMode());
    window.addEventListener(TITLEBAR_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TITLEBAR_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setTitleBar = (next: TitleBarMode) => {
    setTitleBarState(next);
    saveTitleBarMode(next);
  };

  return { titleBar, setTitleBar };
}
