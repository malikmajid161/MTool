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
