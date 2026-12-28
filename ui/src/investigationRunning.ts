import type { Investigation } from '../../contracts/investigation';

export function running(d: Investigation) {
  return (
    d.status === 'running' ||
    d.team?.status === 'running' ||
    d.ai.status === 'running' ||
    d.proposals.some((p) => p.status === 'running' || p.applied?.status === 'applying')
  );
}
