import {hosted,destination} from './hosted';
import {useState} from 'react';
import {Header} from './Header';
import {ProjectGuide} from './ProjectGuide';

const stages = [
  ['Browser','M3 4h18v16H3zM3 9h18M7 6.5h1','What did the user see?', 'Compare the displayed result with the response from the API.'],
  ['API','M8 6l-6 6 6 6m8-12 6 6-6 6m-3-14-2 16','What did the server return?', 'Check the response fields against the values recorded in the database.'],
  ['Database','M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0','What was saved?', 'Compare the stored value with the request to see where they differ.'],
];

function TraceMap(){
  const [active,select]=useState(0);
  return <section className="trace-map" aria-label="Explore trace stages">
    <div className="trace-core" aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="currentColor"><path d="M1 27V5l6 3v19zm9 0V9l6 3v15zm9 0V12l6-3v18zm9 0V8l4-2v21z"/></svg>
      Mtool
    </div>
    <svg className="trace-wires" viewBox="0 0 600 78" preserveAspectRatio="none" aria-hidden="true">
      {['M300 0C300 48 100 12 100 78','M300 0V78','M300 0C300 48 500 12 500 78'].map((path,i)=>
        <g key={path}><path d={path}/>{i===active&&<><path className="route-line" d={path} pathLength="1"/><path className="route-dot" d={path} pathLength="100"/></>}</g>)}
    </svg>
    <div className="trace-choices">
      {stages.map(([name,icon],index)=><button type="button" key={name} aria-pressed={index===active}
        onClick={()=>select(index)} aria-controls="stage-answer">
        <svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icon}/></svg>
        {name}
      </button>)}
    </div>
    <div id="stage-answer" aria-live="polite" aria-atomic="true">
      <div key={active}><strong>{stages[active][2]}</strong><p>{stages[active][3]}</p></div>
    </div>
  </section>;
}

export function Welcome(){
  return <div className="workbench welcome">
    <a href="#main" className="skip-link">Skip to content</a>
    <Header/>
    <main id="main">
      <section className="welcome-hero">
        <div>
          <span className="journey">Mtool / Developer workbench</span>
          <h1>Find the failure.<br/>Test the fix.</h1>
          <p>{hosted?'Inspect files, check HTML and compare responses on this device.':'Check a website, inspect a codebase or trace a failed request back through your app.'}</p>
          {hosted && <div className="host-note">Run checks right in your browser. <a href="#setup">Browser limits</a></div>}
          <div className="start-actions">
            <a href={destination('?projects')}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 5h7l3 3h8v12H3zM3 11h18"/></svg>Open projects</a>
            <a href={destination(hosted?'?site':'?projects')}><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3Q3 12 12 21Q21 12 12 3"/></svg>Check a website</a>
          </div>
          <a className="guide-jump" href="#assistant">Ask Mtool for help <span aria-hidden="true">↓</span></a>
        </div>
        <TraceMap/>
      </section>
      <div className="welcome-content">
        <h2>What would you like to check?</h2>
        <nav className="quick-actions" aria-label="Start a check">
          <a href={destination('?projects')}>
            <svg aria-hidden="true" viewBox="0 0 84 72"><path d="M9 57V14h25l8 9h32v34zM9 30h65"/><g><path d="M35 37l-7 7 7 7m15-14 7 7-7 7m-6-14-4 14"/></g></svg>
            <span><strong>Review source code</strong>{hosted?'Choose files, a public GitHub repository or a website.':'Analyze a folder or public GitHub repository.'}</span>
          </a>
          <a href={destination('?site#live-watch')}>
            <svg aria-hidden="true" viewBox="0 0 84 72"><rect x="8" y="10" width="68" height="48" rx="10"/><path d="M32 64h20m-10-6v6"/><path className="pulse-line" d="M15 36h12l7-14 9 25 7-17 5 6h14"/></svg>
            <span><strong>{hosted?'Review a page':'Watch a local page'}</strong>{hosted?'Check page markup for accessibility issues.':'Follow browser events as they happen.'}</span>
          </a>
          <a href={destination('?tools')}>
            <svg aria-hidden="true" viewBox="0 0 84 72"><rect x="10" y="16" width="64" height="44" rx="8"/><path d="M30 16v-6h24v6M10 34h64"/><g><rect x="35" y="29" width="14" height="12" rx="3"/></g></svg>
            <span><strong>Run a specific tool</strong>{hosted?'Validate and format JSON.':'Explore tests, API checks and database tools.'}</span>
          </a>
        </nav>
        {hosted && <section id="setup" className="host-setup">
          <div><h2>Where checks run</h2><p>Your browser checks files and public GitHub repositories. Website scans send the URL to Mtool’s hosted scanner. This tab keeps report summaries.</p></div>
          <div><h3>Need full project access?</h3><p>Run npm start in the Mtool folder on your computer. Open the local workbench there for live scans, tests and fixes. Phone pairing is unavailable.</p></div>
        </section>}
        <ProjectGuide/>
        <h2>Pick up where you left off</h2>
        <nav className="quick-actions" aria-label="Saved work">
          <a href={destination('?activity')}>
            <svg aria-hidden="true" viewBox="0 0 84 72"><path d="M21 8h31l12 12v44H21zM52 8v13h12"/><g><path d="M31 32h22M31 42h22M31 52h12"/></g></svg>
            <span><strong>Browse reports</strong>Reopen a past check and review its findings.</span>
          </a>
          <a href={destination('?investigation')}>
            <svg aria-hidden="true" viewBox="0 0 84 72"><circle cx="36" cy="30" r="20"/><path d="M51 45l16 16"/><g><path d="M27 30h18M36 21v18"/></g></svg>
            <span><strong>Open investigations</strong>{hosted?'Inspect findings from this tab.':'Review the evidence behind a failure.'}</span>
          </a>
          <a href={destination('?recipes')}>
            <svg aria-hidden="true" viewBox="0 0 84 72"><path d="M17 13h49v48H17zM26 7v12M56 7v12"/><g><path d="M28 38l9 9 18-20"/></g></svg>
            <span><strong>Explore recipes</strong>{hosted?'Repeat a browser check with new input.':'Find repeatable checks for your project.'}</span>
          </a>
        </nav>
      </div>
    </main>
  </div>;
}
