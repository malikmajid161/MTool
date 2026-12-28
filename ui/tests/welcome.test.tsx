import {render,screen} from '@testing-library/react';
import {it,expect} from 'vitest';
import {Home} from '../src/Site';
it('opens on a landing page with a separate workspace',()=>{
  window.history.replaceState(null,'','/');
  render(<Home/>);
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Find the failure');
  expect(screen.getByRole('link',{name:'Open projects'})).toHaveAttribute('href','?projects');
  expect(screen.queryByPlaceholderText('Paste a folder path')).toBeNull();
});

it('lets readers explore the trace without starting a check',async()=>{
  const {fireEvent}=await import('@testing-library/react');
  render(<Home/>);
  const database=screen.getByRole('button',{name:'Database'});
  fireEvent.click(database);
  expect(database).toHaveAttribute('aria-pressed','true');
  expect(screen.getByText(/stored value/)).toBeVisible();
  expect(screen.getByRole('button',{name:'Browser'})).toHaveAttribute('aria-pressed','false');
});

it('links to saved work',()=>{
  render(<Home/>);
  expect(screen.getByRole('link',{name:/Browse reports/})).toHaveAttribute('href','?activity');
});
