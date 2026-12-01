import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type Preference = 'system' | 'light' | 'dark';
const storageKey = 'system-notebook.appearance';
const systemQuery = '(prefers-color-scheme: dark)';
const Appearance = createContext({ preference: 'system' as Preference, select: (_preference: Preference) => {} });

function readPreference(value: string | null): Preference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

function storedPreference(): Preference {
  try { return readPreference(localStorage.getItem(storageKey)); } catch { return 'system'; }
}

function applyAppearance(preference: Preference, systemDark: boolean) {
  const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === 'dark' ? '#111b20' : '#ffffff';
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(storedPreference);

  useEffect(() => {
    const system = matchMedia(systemQuery);
    const apply = () => applyAppearance(preference, system.matches);
    apply();
    if (preference === 'system') system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [preference]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return;
      try {
        if (event.storageArea === localStorage) setPreference(storedPreference());
      } catch { /* Storage can be unavailable. */ }
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function select(next: Preference) {
    setPreference(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the in-memory selection. */ }
  }

  return <Appearance.Provider value={{ preference, select }}>{children}</Appearance.Provider>;
}

export function AppearanceSelect() {
  const { preference, select } = useContext(Appearance);
  return <select className="appearance-select" aria-label="Appearance" title="Appearance" value={preference}
    onChange={event => select(readPreference(event.currentTarget.value))}>
    <option value="system">System</option>
    <option value="light">Light</option>
    <option value="dark">Dark</option>
  </select>;
}
