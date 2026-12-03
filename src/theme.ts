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

export function useTheme() {
  const [theme, setThemeState] = useState<ThemePreference>(readThemePreference);

  useEffect(() => {
    applyThemePreference(theme);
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

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'Theme: System (follows your computer)',
  light: 'Theme: Light',
  dark: 'Theme: Dark',
};
