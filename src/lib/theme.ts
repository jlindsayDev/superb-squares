import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'bobcats-theme';

function readInitialTheme(): ThemeMode {
  if (typeof document === 'undefined') return 'light';
  if (document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignore storage access issues
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyThemeClass(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', mode === 'dark');
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => readInitialTheme());

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  // Keep synced with OS preference changes unless user explicitly chose a theme,
  // and sync across multiple tabs or components via a custom event.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') return;
      } catch {
        // ignore
      }
      const next: ThemeMode = e.matches ? 'dark' : 'light';
      applyThemeClass(next);
      setTheme(next);
    };

    const handleThemeEvent = (e: Event) => {
      const detail = (e as CustomEvent<ThemeMode>).detail;
      if (detail === 'light' || detail === 'dark') {
        setTheme(detail);
      }
    };

    mediaQuery.addEventListener('change', handleMediaChange);
    window.addEventListener('bobcats-theme-change', handleThemeEvent);
    return () => {
      mediaQuery.removeEventListener('change', handleMediaChange);
      window.removeEventListener('bobcats-theme-change', handleThemeEvent);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyThemeClass(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent<ThemeMode>('bobcats-theme-change', { detail: next }));
      }
      return next;
    });
  }, []);

  return { theme, isDark: theme === 'dark', toggleTheme };
}
