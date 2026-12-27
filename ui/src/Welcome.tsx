import {Header} from './Header';
import {ProjectGuide} from './ProjectGuide';

export function Welcome(){
  return <div className="workbench welcome">
    <a href="#main" className="skip-link">Skip to content</a>
    <Header/>
    <main id="main">
      <section className="welcome-hero">
        <div>
          <span className="journey">Browser <i/> API <i/> Database</span>
          <h1>Find the failure.<br/>Test the fix.</h1>
          <p>Check a website, inspect a codebase or trace a failed request back through your app.</p>
          <div className="start-actions">
            <a href="?projects"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 5h7l3 3h8v12H3zM3 11h18"/></svg>Open projects</a>
            <a href="?site"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3Q3 12 12 21Q21 12 12 3"/></svg>Check a website</a>
          </div>
        </div>
      </section>
      <div className="welcome-content">
        <h2>What would you like to check?</h2>
        <nav className="quick-actions" aria-label="Start a check">
          <a href="?projects">
            <svg aria-hidden="true" viewBox="0 0 84 72"><path d="M9 57V14h25l8 9h32v34zM9 30h65"/><g><path d="M35 37l-7 7 7 7m15-14 7 7-7 7m-6-14-4 14"/></g></svg>
            <span><strong>Review source code</strong>Analyze a folder or public GitHub repository.</span>
          </a>
          <a href="?site#live-watch">
            <svg aria-hidden="true" viewBox="0 0 84 72"><rect x="8" y="10" width="68" height="48" rx="10"/><path d="M32 64h20m-10-6v6"/><path className="pulse-line" d="M15 36h12l7-14 9 25 7-17 5 6h14"/></svg>
            <span><strong>Watch a local page</strong>Follow browser events as they happen.</span>
          </a>
          <a href="?tools">
            <svg aria-hidden="true" viewBox="0 0 84 72"><rect x="10" y="16" width="64" height="44" rx="8"/><path d="M30 16v-6h24v6M10 34h64"/><g><rect x="35" y="29" width="14" height="12" rx="3"/></g></svg>
            <span><strong>Run a specific tool</strong>Explore tests, API checks and database tools.</span>
          </a>
        </nav>
        <ProjectGuide/>
      </div>
    </main>
  </div>;
}
