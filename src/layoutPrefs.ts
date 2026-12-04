import { useEffect, useState } from 'react';
import type { InspectorTab } from './components/RightInspector';

const KEYS = {
  historyOpen: 'nimbus.layout.historyOpen',
  drawerTab: 'nimbus.layout.drawerTab',
  drawerWidth: 'nimbus.layout.drawerWidth',
  lastThreadByBot: 'nimbus.layout.lastThreadByBot',
  density: 'nimbus.density',
  titleBar: 'nimbus.layout.titleBar',
  font: 'nimbus.font',
} as const;

export type DensityMode = 'comfortable' | 'compact';
export type TitleBarMode = 'separate' | 'merged';
export type FontPreset = 'clean' | 'reading' | 'system';
const TITLEBAR_EVENT = 'nimbus-titlebar-change';
const FONT_EVENT = 'nimbus-font-change';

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

export function loadFontPreset(): FontPreset {
  try {
    const raw = localStorage.getItem(KEYS.font);
    if (raw === 'reading' || raw === 'system') return raw;
    return 'clean';
  } catch {
    return 'clean';
  }
}

export function applyFontPreset(preset: FontPreset): void {
  if (typeof document === 'undefined') return;
  if (preset === 'reading' || preset === 'system') {
    document.documentElement.dataset.font = preset;
  } else {
    delete document.documentElement.dataset.font;
  }
}

export function useFontPreset() {
  const [font, setFontState] = useState<FontPreset>(() => loadFontPreset());

  useEffect(() => {
    applyFontPreset(font);
  }, [font]);

  useEffect(() => {
    const sync = () => {
      const next = loadFontPreset();
      setFontState(next);
      applyFontPreset(next);
    };
    window.addEventListener(FONT_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FONT_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setFont = (next: FontPreset) => {
    setFontState(next);
    applyFontPreset(next);
    try {
      localStorage.setItem(KEYS.font, next);
      window.dispatchEvent(new Event(FONT_EVENT));
    } catch {
      // ignore storage errors
    }
  };

  return { font, setFont };
}

if (typeof document !== 'undefined') applyFontPreset(loadFontPreset());
