import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it} from 'vitest';
import {SourceList} from '../src/SourceList';

it('filters read files and announces matches with a clear empty state',()=>{
  render(<SourceList folder="org/app" receipt={{seen:3,read:['public/app.js','run.py'],excluded:1,limited:false,unity:false}}/>);
  fireEvent.click(screen.getByText(/Files read ·/));
  const input=screen.getByLabelText('Filter files read');
  expect(screen.getByText(/1 entry excluded/)).toBeVisible();
  fireEvent.change(input,{target:{value:'PY'}});
  expect(screen.getByText('1 / 2')).toBeVisible();
  fireEvent.change(input,{target:{value:'missing'}});
  expect(screen.getByText('No matching files.')).toBeVisible();
  fireEvent.change(input,{target:{value:''}});
  expect(screen.getByText('2 / 2')).toBeVisible();
});
