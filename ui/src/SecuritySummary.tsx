import { DisclosureIcon } from './DisclosureIcon';
import type { ExaminedProblem } from '../../contracts/examination';

export function SecuritySummary({problems}:{problems:ExaminedProblem[]}) {
 const findings=problems.filter(p=>p.area==='security');
 return <details className="local-tool">
 <summary><DisclosureIcon name="shield"/>Security findings and coverage</summary>
 <p>These are the security findings recorded by the checks that ran. This does not establish that the project is secure.</p>
 {findings.length ? <ul>{findings.map(p=><li key={p.id}>
 <a href={'#finding-'+p.id}>{p.title}</a>
 {' · '}{p.proof==='ran'?'Observed during execution':'Found in source'}
 </li>)}</ul>:<p>No security findings recorded.</p>}
 <p>Auth and session logic, business logic, stored XSS, brute-force resistance and supply-chain risks beyond known vulnerabilities are outside this examination’s security coverage.</p>
 <p>Check the analysis steps and coverage notes below for skipped or blocked checks.</p>
 </details>;
}
