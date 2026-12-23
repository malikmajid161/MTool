import type { Examination, ExaminedProblem } from '../../contracts/examination';
import type { HealthProblem } from '../../contracts/health';
function Finding({
  item,
  first,
  all,
}: {
  item: HealthProblem;
  first: boolean;
  all: HealthProblem[];
}) {
  const p = item as Partial<ExaminedProblem>;
  const place = item.place;
  const content = (
    <>
      <div className="proof-strip">
        {p.state && (
          <b className={p.state}>
            {p.state === 'returned' ? 'Returned' : p.state}
          </b>
        )}
        {p.proof && (
          <b className={p.proof}>
            {p.proof === 'ran'
              ? 'Observed during execution'
              : 'Found in source'}
          </b>
        )}
        {p.first_seen && (
          <small>
            First seen {new Date(p.first_seen).toLocaleDateString()}
          </small>
        )}
      </div>
      {place && (
        <div className="reference">
          <code>
            {place.file}:{place.line}
          </code>{' '}
          · {place.certainty === 'exact' ? 'Exact location' : 'Likely location'}
        </div>
      )}
      <div className="reason-pair">
        <div>
          <h4>Why it matters</h4>
          <p>{item.why}</p>
        </div>
        <div>
          <h4>Suggested change</h4>
          <p>{item.fix}</p>
        </div>
      </div>
      {item.evidence?.length > 0 && (
        <details>
          <summary>Supporting evidence</summary>
          {item.evidence.map((line, i) => (
            <pre key={i}>{line}</pre>
          ))}
        </details>
      )}
      {item.more_places?.length > 0 && (
        <details>
          <summary>Other locations</summary>
          {item.more_places.map((loc, i) => (
            <p key={i}>
              {loc.file}:{loc.line}
            </p>
          ))}
        </details>
      )}
      {p.related?.map((id) => (
        <a key={id} href={'#finding-' + encodeURIComponent(id)}>
          {all.find((other) => other.id === id)?.title || id}
        </a>
      ))}
    </>
  );
  const title = (
    <>
      <span className={'severity ' + item.severity}>
        {item.severity} · {item.area}
      </span>
      <strong>{item.title}</strong>
    </>
  );
  return (
    <article
      id={'finding-' + item.id}
      className={first ? 'priority' : 'additional'}
    >
      {first ? (
        <>
          <h3>{title}</h3>
          {content}
        </>
      ) : (
        <details>
          <summary>{title}</summary>
          {content}
        </details>
      )}
    </article>
  );
}
export function Findings({ problems }: { problems: HealthProblem[] }) {
  return (
    <div className="findings">
      {problems.length > 0 && (
        <>
          <h2>Start here</h2>
          <Finding item={problems[0]} first all={problems} />
        </>
      )}
      {problems.length > 1 && <h2>Other findings</h2>}
      {problems.slice(1).map((item) => (
        <Finding key={item.id} item={item} first={false} all={problems} />
      ))}
    </div>
  );
}

export function ReportExport({ data }: { data: Examination }) {
  return (
    <>
      {' '}
      <button onClick={() => window.print()}>Print / Save PDF</button>
      <a
        download="project-report.json"
        href={
          'data:application/json;charset=utf-8,' +
          encodeURIComponent(
            JSON.stringify(
              data,
              (key, value) =>
                key === 'git' && value
                  ? {
                      ...value,
                      remote: null,
                      host: null,
                      last_commit:
                        value.last_commit?.match?.(/^[a-f\d]{7,40}\b/i)?.[0] ??
                        null,
                    }
                  : value,
              2,
            ),
          )
        }
      >
        Export JSON
      </a>
    </>
  );
}
