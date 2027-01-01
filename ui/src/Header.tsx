import {destination, hosted} from './hosted';
import {RunReturn} from './RunReturn';
import {Jump, type Entry} from './Jump';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
const ReportChat = lazy(() => import('./ReportChat').then(m=>({default:m.ReportChat})));
type Theme = 'system' | 'light' | 'dark';
export function Header() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chat,setChat] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('mtool-theme');
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  const [saveFailed, setSaveFailed] = useState(false);
  function chooseTheme(value: Theme) {
    setTheme(value);
    try {
      localStorage.setItem('mtool-theme', value);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  const [wide,setWide] = useState(() => matchMedia('(min-width: 1240px)').matches);
  useEffect(() => {
    const media = matchMedia('(min-width: 1240px)');
    const sync = () => setWide(media.matches);
    media.addEventListener('change',sync);
    return () => media.removeEventListener('change',sync);
  }, []);
  const params = new URLSearchParams(location.search);
  const current = ['projects','review','examination', ...(hosted ? [] : ['site'])].some(k=>params.has(k)) ? '?projects' : params.has('recipes') ? '?recipes' : params.has('tools') ? '?tools' : params.has('investigation')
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
      'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
    ],
    ['Projects', '?projects', 'M2 7q0-2 2-2h5l3 3h8q2 0 2 2v8q0 2-2 2H4q-2 0-2-2zM3 11h18'],
    ['Activity', '?activity', 'M2 12h5l3-8 4 16 3-8h5'],
    [
      'Website check',
      '?site',
      'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5C6.5 8 6.5 16 12 21.5 17.5 16 17.5 8 12 2.5Z',
    ],
    [
      'Local trace',
      '?trace',
      'M5 8v8M8 5h7a4 4 0 0 1 4 4v7M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    ],
    [
      'Investigations',
      '?investigation',
      'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5M7 12l3-3 2 2 2-2',
    ],
    ['Recipes', '?recipes', 'M7 18h12V3H7a3 3 0 0 0-3 3v13a2 2 0 0 0 2 2h13M9 8h6M9 12h4M18 18v3'],
    ['Toolbox', '?tools', 'M4 7h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM8 7V5q0-2 2-2h4q2 0 2 2v2M2 13h20M7 12v3m10-3v3'],
  ];
  const openChat = () => {setChat(true);dialog.current?.showModal()};
  const shown = pages.filter(([, url]) => hosted || url !== '?site');
  const places: Entry[] = [
    ...shown.map(([title, url, icon]) => ({id:'page:'+url, group:'Go to', title, icon, href:destination(url)})),
    ...(hosted ? [] : [{id:'site', group:'Actions', title:'Test steps on a website', icon:pages[3][2], href:'?site'}]),
    {id:'chat', group:'Actions', title:'Ask the Mtool assistant', icon:'M5 4h14q3 0 3 3v8q0 3-3 3H9l-6 4V7q0-3 2-3ZM7 9h11M7 13h7', run:openChat},
    ...(['light','dark','system'] as const).filter(value => value !== theme).map(value => ({id:'theme:'+value, group:'Actions', title:{light:'Use the light theme',dark:'Use the dark theme',system:'Follow the system theme'}[value], icon:'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18', run:()=>chooseTheme(value)})),
  ];
  const brand = (
    <a className="brand" href="/" aria-label="Mtool home">
        <img src="/mtool.svg" width="32" height="32" alt="" />
      Mtool
    </a>
  );
  const navigation = (
    <nav id="destinations" popover={wide ? undefined : 'auto'} className="destinations" aria-label="Workbench">
      {/* On this computer a website is checked from Projects, like a folder or a repository. */}
      {shown.map(([name, url, icon]) => (
        <a
          key={url}
          href={destination(url)}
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
          <span>{name}</span>
        </a>
      ))}
    </nav>
  );
  return (
    <>
      <header className="app-bar">
        {wide && brand}
        {!wide && <button type="button" className="nav-trigger" aria-label="Navigation"
          popoverTarget="destinations" aria-controls="destinations">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>
          </svg>
        </button>}
        {navigation}
        {!wide && brand}
        <Jump places={places}/>
        <button className="chat-launch" type="button" aria-label="Mtool assistant" title="Mtool assistant"
          onClick={openChat}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M5 4h14q3 0 3 3v8q0 3-3 3H9l-6 4V7q0-3 2-3ZM7 9h11M7 13h7"/>
          </svg>
        </button>
        <dialog className="report-chat" aria-labelledby="chat-title" ref={dialog} onClose={()=>setChat(false)}>
          <div className="chat-title"><h2 id="chat-title"><span className="signal-dots" aria-hidden="true"><i/><i/><i/></span>Mtool assistant</h2>
            <button aria-label="Close assistant" onClick={()=>dialog.current?.close()}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M6 18L18 6"/></svg></button>
          </div>
          {chat && <Suspense fallback={<p role="status">Opening assistant…</p>}><ReportChat guide/></Suspense>}
        </dialog>
        <fieldset className="appearance">
          <legend>Theme</legend>
          <div>
            {(['system','light','dark'] as const).map((value, index) => {
              const name = ['System','Light','Dark'][index];
              return (
                <label key={value} title={name}>
                  <input type="radio" name="appearance" value={value}
                    checked={theme === value} onChange={() => chooseTheme(value)} />
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
                    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
                    <path d={[
                      'M3 4h18v13H3zM12 17v4m-4 0h8',
                      'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
                      'M20 15A9 9 0 0 1 9 3a9.3 9.3 0 1 0 11 12Z'
                    ][index]} />
                  </svg>
                  <span>{name}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </header>
      {saveFailed && <div className="theme-warning" role="alert">
        We could not save your theme. It may reset when you reload.
        <button type="button" onClick={() => chooseTheme(theme)}>Try again</button>
      </div>}
      {!hosted && <RunReturn/>}
    </>
  );
}
