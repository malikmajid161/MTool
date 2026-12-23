import { useEffect, useState } from 'react';
type Theme = 'system' | 'light' | 'dark';
export function Header() {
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
  const current = /^\?(review|examination)=/.test(location.search) ? '/' : location.search.startsWith('?check') ? '?trace' : location.search.split('=')[0] || '/';
  const pages = [
    ['Projects', '/'],
    ['Activity', '?activity'],
    ['Website check', '?site'],
    ['Local trace', '?trace'],
    ['Investigations', '?investigation'],
  ];
  const brand = (
    <a className="brand" href="/" aria-label="Mtool home">
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32">
        <path fill="currentColor" d="M1 27V5l6 3v19zm9 0V9l6 3v15zm9 0V12l6-3v18zm9 0V8l4-2v21z" />
      </svg>
      Mtool
    </a>
  );
  const navigation = (
    <nav aria-label="Workbench">
      {pages.map(([name, url]) => (
        <a key={url} href={url} title={name} aria-current={current === url ? 'page' : undefined}>
          <span>{name}</span>
        </a>
      ))}
    </nav>
  );
  return (
    <>
      <header className="topbar">
        {brand}
        {navigation}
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
