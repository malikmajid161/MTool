export function ProjectTitle({forTrace=false}:{forTrace?:boolean}){
  return (
      <header className="project-title">
        <div>
          <h1>{forTrace?'Local trace':'Projects'}</h1>
          <p>{forTrace?'Choose your project folder to set up a trace. Inspect the folder first, then review the setup steps.':'Check a folder, a GitHub repository or a website.'}</p>
        </div>

        <a className="tools-link" href="?tools">
          Open toolbox →
        </a>
      </header>
  );
}
