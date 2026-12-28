import { repository } from './RepositorySetup';

export type Target =
  | { kind: 'folder'; value: string }
  | { kind: 'github'; value: string }
  | { kind: 'website'; value: string }
  | { kind: 'invalid'; value: string; message: string };

const LOCAL = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i;

/** Tells what a person pasted: a folder on this computer, a GitHub repository or a website. */
export function targetOf(input: string): Target {
  const value = input.trim();
  const scheme = /^https?:\/\//i.test(value);
  if (!scheme && !LOCAL.test(value) && !DOMAIN.test(value)) return { kind: 'folder', value };
  const address = scheme ? value : (LOCAL.test(value) ? 'http://' : 'https://') + value;
  let url: URL;
  try { url = new URL(address); } catch { return { kind: 'invalid', value, message: 'This address is not valid.' }; }
  if (url.username || url.password) return { kind: 'invalid', value, message: 'Remove the user name and password from the address.' };
  if (/^(?:www\.)?github\.com$/i.test(url.hostname)) {
    const [owner, name] = url.pathname.split('/').filter(Boolean);
    const repo = owner && name && repository(`https://github.com/${owner}/${name}`);
    return repo ? { kind: 'github', value: repo } : { kind: 'invalid', value, message: 'Use a GitHub repository URL such as https://github.com/owner/repo.' };
  }
  return { kind: 'website', value: address };
}
