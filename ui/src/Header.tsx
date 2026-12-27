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
  const params = new URLSearchParams(location.search);
  const current = params.has('recipes') ? '?recipes' : params.has('tools') ? '?tools' : params.has('investigation')
    ? '?investigation'
    : params.has('check') || params.has('trace')
      ? '?trace'
      : params.has('site')
        ? '?site'
        : params.has('activity')
          ? '?activity'
          : '/';
  const pages = [
    [
      'Home',
      '/',
      'Home',
      'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
    ],
    ['Activity', '?activity', 'Activity', 'M2 12h5l3-8 4 16 3-8h5'],
    [
      'Website check',
      '?site',
      'Web',
      'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5C6.5 8 6.5 16 12 21.5 17.5 16 17.5 8 12 2.5Z',
    ],
    [
      'Local trace',
      '?trace',
      'Trace',
      'M5 8v8M8 5h7a4 4 0 0 1 4 4v7M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    ],
    [
      'Investigations',
      '?investigation',
      'Cases',
      'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5L21 21M8 10.5h5M10.5 8v5',
    ],
    ['Recipes', '?recipes', 'Recipes', 'M5 4h14v17H5zM8 2v4m8-4v4M9 11h6m-6 4h4'],
    ['Toolbox', '?tools', 'Tools', 'M3 8h18v12H3zM8 8V4h8v4M3 13h18m-9-2v4'],
  ];
  const brand = (
    <a className="brand" href="/" aria-label="Mtool home">
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32">
        <path
          fill="currentColor"
          d="M1 27V5l6 3v19zm9 0V9l6 3v15zm9 0V12l6-3v18zm9 0V8l4-2v21z"
        />
      </svg>
      Mtool
    </a>
  );
  const navigation = (
    <nav className="primary-nav" aria-label="Workbench">
      {pages.map(([name, url, short, icon]) => (
        <a
          key={url}
          href={url}
          title={name}
          aria-label={name}
          aria-current={current === url ? 'page' : undefined}
        >
          <svg
            width="18"
            height="18"
            aria-hidden="true"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={icon} />
          </svg>
          <span className="wide-label">{name}</span>
          <span className="compact-label">{short}</span>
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
          <select
            value={theme}
            onChange={(event) => setTheme(event.target.value as Theme)}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </header>
    </>
  );
}
