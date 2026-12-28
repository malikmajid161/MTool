import {expect,it,vi} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import {JsonRepair} from '../src/JsonRepair';

it('previews a single primitive change and checks the draft only on approval',()=>{
  const check=vi.fn();
  const inputs={data:'{"test":123}',schema:'{"type":"object","properties":{"test":{"type":"string"}}}'};
  render(<JsonRepair inputs={inputs} check={check} busy={false}/>);
  fireEvent.click(screen.getByText('Review input change'));
  expect(check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Apply to input and recheck'));
  expect(check).toHaveBeenCalledWith({...inputs,data:'{"test":"123"}'});
});
