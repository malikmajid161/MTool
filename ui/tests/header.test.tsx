import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Header } from '../src/Header';

it.each([
  ['/?recipes', 'Recipes'],
  ['/?tools', 'Toolbox'],
  ['/', 'Home'],
  ['/?activity', 'Activity'],
  ['/?site=report', 'Projects'],
  ['/?check=saved', 'Local trace'],
  ['/?investigation=case', 'Investigations'],
  ['/?examination=report', 'Projects'],
])(
  'shows Home first and marks the current destination for %s',
  (path, name) => {
    window.history.replaceState(null, '', path);
    render(<Header />);
    const nav = within(screen.getByRole('navigation', { name: 'Workbench' }));
    const links = nav.getAllByRole('link');
    expect(links[0]).toHaveAccessibleName('Home');
    expect(links[0]).toHaveAttribute('aria-label','Home');
    expect(links[0]).toHaveAttribute('href', '/');
    expect(nav.getByRole('link', { current: 'page' })).toHaveAccessibleName(
      name,
    );
    for (const link of links)
      expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  },
);

it('offers a single named theme choice and remembers it across pages', () => {
  const view = render(<Header />);
  const group = within(screen.getByRole('group', { name: 'Theme' }));
  expect(group.getByRole('radio', { name: 'System' })).toBeChecked();
  fireEvent.click(group.getByRole('radio', { name: 'Dark' }));
  view.unmount();
  render(<Header />);
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(document.documentElement.dataset.theme).toBe('dark');
  localStorage.removeItem('mtool-theme');
});

it('keeps navigation in a dismissible popover instead of reserving a rail',()=>{
  render(<Header/>);
  const trigger=screen.getByRole('button',{name:'Navigation'});
  const nav=screen.getByRole('navigation',{name:'Workbench'});
  expect(trigger).toHaveAttribute('popovertarget',nav.id);
  expect(nav).toHaveAttribute('popover','auto');
});

it('uses the Mtool app mark on the home link', () => {
  render(<Header />);
  expect(screen.getByRole('link',{name:'Mtool home'}).querySelector('img')).toHaveAttribute('src','/mtool.svg');
});
