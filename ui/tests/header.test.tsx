import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Header } from '../src/Header';

it.each([
  ['/?recipes', 'Recipes'],
  ['/?tools', 'Toolbox'],
  ['/', 'Home'],
  ['/?activity', 'Activity'],
  ['/?site=report', 'Website check'],
  ['/?check=saved', 'Local trace'],
  ['/?investigation=case', 'Investigations'],
  ['/?examination=report', 'Home'],
])(
  'shows Home first and marks the current destination for %s',
  (path, name) => {
    window.history.replaceState(null, '', path);
    render(<Header />);
    const nav = within(screen.getByRole('navigation', { name: 'Workbench' }));
    const links = nav.getAllByRole('link');
    expect(links[0]).toHaveAccessibleName('Home');
    expect(links[0]).toHaveAttribute('href', '/');
    expect(nav.getByRole('link', { current: 'page' })).toHaveAccessibleName(
      name,
    );
    for (const link of links)
      expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  },
);
