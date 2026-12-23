import type { Project } from '../../contracts/evidence';
import { request } from './api';

export function bundledShop(project: Pick<Project, 'name' | 'builds'>) {
  return (
    project.name === 'Demo shop' &&
    project.builds?.some((build) => build.id === 'buggy')
  );
}

export async function hasBundledShop(signal?: AbortSignal) {
  return bundledShop(await request<Project>('/api/project', { signal }));
}
