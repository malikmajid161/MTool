import { useEffect, useState } from 'react';
type Theme = 'system' | 'light' | 'dark';
export function Header({ landing = false }: { landing?: boolean }) {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('mtool-theme');
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    };
    apply();
    media.addEventListener('change', apply);
    try {
      localStorage.setItem('mtool-theme', theme);
    } catch {
      /* Theme remains usable without storage. */
    }
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  const current = location.search.startsWith('?check') ? '?trace' : location.search.split('=')[0] || '/';
  const pages = [
    ['Home', '/', 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z'],
    ['Website check', '?site', 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3q-8 9 0 18q8-9 0-18'],
    ['Local trace', '?trace', 'M3 6h8l4 12h6M3 18h5l2-5m4-3 2-4h5M18 3l3 3-3 3m0 6 3 3-3 3'],
    ['Investigations','?investigation','M16 16l6 6M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M6 10h2l2-3 2 6 2-3h1'],
  ];
  const brand = (
    <a className="brand" href="/" aria-label="Mtool home">
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32">
        <path fill="currentColor" d="M1 27V5l6 3v19zm9 0V9l6 3v15zm9 0V12l6-3v18zm9 0V8l4-2v21z" />
      </svg>
      {landing && 'Mtool'}
    </a>
  );
  const navigation = (
    <nav aria-label="Workbench">
      {pages.map(([name, url, path]) => (
        <a key={url} href={url} title={name} aria-current={current === url ? 'page' : undefined}>
          {!landing && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d={path} />
            </svg>
          )}
          <span>{name}</span>
        </a>
      ))}
    </nav>
  );
  return (
    <>
      {!landing && (
        <aside className="rail">
          {brand}
          {navigation}
        </aside>
      )}
      <header className={landing ? 'topbar' : 'tool-head'}>
        {landing ? (
          <>
            {brand}
            {navigation}
          </>
        ) : (
          <div>
            <a href="/">Mtool</a>
            <span aria-hidden="true"> / </span>
            {pages.find(([, url]) => url === current)?.[0]}
          </div>
        )}
        <label className="theme-control">
          Theme
          <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </header>
    </>
  );
}
