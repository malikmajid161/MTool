import { useState } from 'react';
import { ProjectSetup } from './ProjectSetup';
import { RepositorySetup } from './RepositorySetup';
import './trace-start.css';

export function ChooseProject() {
  const [github, setGithub] = useState(false);
  const [locked, setLocked] = useState(false);
  return (
    <div className="trace-start choose-project">
      <section>
        <span className="eyebrow">Local trace</span>
        <h1>Open a project</h1>
        <p>
          Choose the folder that contains your app. Inspecting a folder does not
          run its commands.
        </p>
        <div
          className="project-source"
          role="group"
          aria-label="Project source"
        >
          <button
            aria-pressed={!github}
            disabled={locked}
            onClick={() => setGithub(false)}
          >
            Local folder
          </button>
          <button
            aria-pressed={github}
            disabled={locked}
            onClick={() => setGithub(true)}
          >
            GitHub
          </button>
        </div>
        {github ? <RepositorySetup /> : <ProjectSetup onLock={setLocked} />}
      </section>
    </div>
  );
}
