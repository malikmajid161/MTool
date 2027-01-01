import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it} from 'vitest';
import {SourceList, SourceCoverage} from '../src/SourceList';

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

it('makes a gap visible before opening file details and keeps evidence as text',()=>{
  const receipt={seen:10,read:['app.py'],excluded:0,limited:false,unity:false,partial:true,
    omissions:[{reason:'type' as const,count:9,examples:['<demo>.future']}]};
  render(<SourceCoverage receipt={receipt}/>);
  const heading=screen.getByText(/Partial source coverage/);
  expect(heading).toBeVisible();
  fireEvent.click(heading);
  expect(screen.getByText('<demo>.future')).toBeVisible();
  expect(screen.getByText(/Unsupported file type/)).toBeVisible();
  expect(screen.getByText(/9 files/)).toBeVisible();
  expect(screen.getByText(/language/)).toBeVisible();
});
