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
  return (
    <header className="topbar">
      <a className="brand" href="/">
        <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32">
          <rect width="32" height="32" rx="4" fill="var(--accent)" />
          <path d="M6 24V9L16 19L26 9V24" fill="none" stroke="var(--on-accent)" strokeWidth="3" />
        </svg>
        Mtool
      </a>
      <nav aria-label="Workbench">
        {[
          ['Home', '/'],
          ['Website', '?site'],
          ['Trace', '?trace'],
        ].map(([name, url]) => (
          <a
            key={url}
            href={url}
            aria-current={
              (location.search.startsWith('?check') ? '?trace' : location.search.split('=')[0] || '/') === url
                ? 'page'
                : undefined
            }
          >
            {name}
          </a>
        ))}
      </nav>
      <label className="theme-control">
        Theme
        <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    </header>
  );
}
