import { useCallback, useEffect, useState } from 'react';

/**
 * Studio theme preference, saved per machine in localStorage.
 * 'system' follows the OS (prefers-color-scheme) with no data-theme attribute;
 * 'light' / 'dark' force the matching token set via <html data-theme="…">.
 * The inline script in index.html applies the same logic before first paint.
 */
export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_STORAGE_KEY = 'nimbus.theme';

export function readThemePreference(): ThemePreference {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function applyThemePreference(pref: ThemePreference): void {
  const root = document.documentElement;
  if (pref === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', pref);
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** The theme actually showing: the saved preference, or the OS setting when it is 'system'. */
export function effectiveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref !== 'system') return pref;
  try {
    return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Tells Electron main to recolour the Windows caption buttons. No-op if the bridge lacks it. */
function syncTitleBar(pref: ThemePreference): void {
  try {
    window.nimbus?.setTitleBarTheme?.(effectiveTheme(pref));
  } catch {
    /* older preload without the call */
  }
}

/** Studio: owns the preference, applies it, and keeps the window caption buttons in step. */
export function useTheme() {
  const [theme, setThemeState] = useState<ThemePreference>(readThemePreference);

  useEffect(() => {
    applyThemePreference(theme);
    syncTitleBar(theme);
    if (theme !== 'system') return;
    // 'system' follows the OS live, so the caption buttons must too.
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(DARK_QUERY);
    } catch {
      return;
    }
    const onChange = () => syncTitleBar('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* storage unavailable: still apply for this session */
    }
    setThemeState(next);
  }, []);

  return { theme, setTheme };
}

/**
 * Other windows (the floating mascot): follow whatever Studio saved, live.
 * The `storage` event fires here when Studio's window writes the key.
 */
export function useFollowSavedTheme(): void {
  useEffect(() => {
    applyThemePreference(readThemePreference());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === THEME_STORAGE_KEY) applyThemePreference(readThemePreference());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
}

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'Theme: System (follows your computer)',
  light: 'Theme: Light',
  dark: 'Theme: Dark',
};
