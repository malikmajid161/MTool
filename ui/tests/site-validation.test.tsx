import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Site } from '../src/Site';
import { SiteForm } from '../src/SiteForm';

function prepare(url = 'https://example.org', pages = '10') {
  fireEvent.change(screen.getByLabelText('Website address'), { target: { value: url } });
  fireEvent.change(screen.getByLabelText('Pages to check'), { target: { value: pages } });
  fireEvent.click(screen.getByText(/I own/));
}
const submit = () => fireEvent.click(screen.getByText('Start check'));
it.each([
  '',
  ' ',
  'https://',
  'https://bad host',
  'file:///path',
  'ftp://example.org',
  'https://u:p@example.org',
  'https://host:99999',
  'https://example.org/' + 'x'.repeat(1981),
])('blocks invalid address %#', (url) => {
  const start = vi.fn();
  render(<SiteForm start={start} busy={false} />);
  prepare(url);
  submit();
  expect(start).not.toHaveBeenCalled();
});
it.each(['', '0', '-1', '1.5', '51', 'abc'])('blocks invalid page count %s', (pages) => {
  const start = vi.fn();
  render(<SiteForm start={start} busy={false} />);
  prepare(undefined, pages);
  submit();
  expect(start).not.toHaveBeenCalled();
});
it.each([
  ['localhost:3000', '1'],
  ['example.org', '50'],
  ['https://example.org/' + 'x'.repeat(1980), '10'],
])('allows valid boundary %#', (url, pages) => {
  const start = vi.fn();
  render(<SiteForm start={start} busy={false} />);
  prepare(url, pages);
  submit();
  expect(start).toHaveBeenCalledWith({ url, allowed: true, max_pages: Number(pages), flows: [] });
});
it.each([
  ' ',
  'https://elsewhere.test',
  '//other.test',
  'https://user@example.org',
  'file:///path',
  'http://[',
  'https://example.org:8443',
])('blocks invalid go-to target %#', (target) => {
  const start = vi.fn();
  render(<SiteForm start={start} busy={false} />);
  prepare();
  fireEvent.click(screen.getByText('Add flow'));
  fireEvent.change(screen.getByLabelText('Flow name'), { target: { value: 'Visit' } });
  fireEvent.change(screen.getByLabelText('Path or address'), { target: { value: target } });
  submit();
  expect(start).not.toHaveBeenCalled();
});
it.each([400, 403, 409, 500, 202, 0])('handles API failure %s without echoing payload', async (status) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (!status) throw Error('sensitive');
    return new Response('sensitive', { status });
  });
  render(<Site />);
  prepare();
  submit();
  expect(await screen.findByRole('alert')).not.toHaveTextContent('sensitive');
  expect(screen.getByText('Start check')).toBeEnabled();
});
it.each(['counts', 'flows', 'limits', 'findings', 'pages', 'status', 'summary', 'schema_version'])(
  'rejects malformed %s',
  async (key) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        schema_version: 1,
        site_check_id: 'abc',
        status: 'finished',
        url: 'https://example.org',
        started_at: 'now',
        finished_at: 'now',
        error: null,
        max_pages: 1,
        counts: { pages: 1, problems: 0, warnings: 0, notes: 0 },
        summary: 'OK',
        flows: [],
        limits: [],
        pages: [],
        findings: [],
        [key]: {},
      }),
    );
    render(<Site id="abc" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
  },
);

it('sets the requested limit without starting a check',()=>{
  const start=vi.fn();
  render(<SiteForm start={start} busy={false}/>);
  prepare();
  fireEvent.click(screen.getByRole('button',{name:'25 pages'}));
  expect(start).not.toHaveBeenCalled();
  submit();
  expect(start).toHaveBeenCalledWith(expect.objectContaining({max_pages:25}));
});
