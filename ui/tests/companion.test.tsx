import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { Companion } from '../src/Companion';
const survey = {
  truncated: false,
  languages: [{ name: 'Rust', lines: 90, files: 2, share: 100 }],
  frameworks: [{ name: 'Cargo', kind: 'build' as const, where: 'Cargo.toml' }],
  structure: [{ path: 'src', files: 2, role: 'source' }],
  duplicates: [{ files: ['a.rs', 'b.rs'], bytes: 120 }],
  extra: [{ file: 'server.log', why: 'log file', bytes: 125 }],
  unreferenced: [{ file: 'other.rs', why: 'No imports' }],
  git: {
    branch: 'main',
    remote: 'https://user:secret@example.org/repo',
    host: 'user',
    uncommitted: 3,
    last_commit: 'abcd123 hidden',
  },
  totals: { files: 7, folders: 3, lines: 90, bytes: 1200 },
};
it('shows the saved project map without requests and filters file groups safely', () => {
  const api = vi.spyOn(globalThis, 'fetch');
  render(<Companion folder="/work" survey={survey} />);
  expect(screen.getByText('Rust')).toBeVisible();
  expect(screen.getByText('Cargo')).toBeVisible();
  expect(screen.getByText('main')).toBeVisible();
  expect(document.body.textContent).not.toContain('secret');
  fireEvent.click(screen.getByText('Identical files'));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter paths' }), {
    target: { value: 'b.rs' },
  });
  expect(screen.getByText('a.rs')).toBeVisible();
  expect(screen.getByText('b.rs')).toBeVisible();
  expect(screen.queryByText('server.log')).toBeNull();
  expect(api).not.toHaveBeenCalled();
});
it('loads a read-only map for older reports, with retry for invalid responses', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json(survey));
  render(<Companion folder="/work" />);
  fireEvent.click(screen.getByText('Open companion'));
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByText('Open companion'));
  expect(await screen.findByText('Rust')).toBeVisible();
  expect(api.mock.calls[1][0]).toBe('/api/survey');
  expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({
    folder: '/work',
  });
});
it('omits git credentials from the JSON report export', async () => {
  const { ExaminationReport } = await import('../src/ExaminationReport');
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      examination_id: 'a',
      status: 'finished',
      folder: '/work',
      project: 'work',
      survey,
      parts: [],
      areas: [],
      steps: [],
      fixed: [],
      limits: [],
      risks: [],
      problems: [],
    }),
  );
  render(<ExaminationReport id="a" open={vi.fn()} />);
  const link = await screen.findByRole('link', { name: 'Export JSON' });
  expect(decodeURIComponent(link.getAttribute('href')!)).not.toContain(
    'secret',
  );
});
it('explains possible omissions at the survey limit', () => {
  const capped = {
    ...survey,
    truncated: undefined,
    totals: { ...survey.totals, files: 8001 },
  };
  render(<Companion folder="/work" survey={JSON.parse(JSON.stringify(capped))} />);
  expect(screen.getByText(/survey limit/i)).toBeVisible();
});
it('uses explicit coverage on new maps even when the limit changes', () => {
  const { rerender } = render(
    <Companion folder="/work" survey={{ ...survey, truncated: true }} />,
  );
  expect(screen.getByText(/survey limit/i)).toBeVisible();
  rerender(
    <Companion
      folder="/work"
      survey={{
        ...survey,
        truncated: false,
        totals: { ...survey.totals, files: 8001 },
      }}
    />,
  );
  expect(screen.queryByText(/survey limit/i)).toBeNull();
});
