import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ToolchainSetup} from '../src/ToolchainSetup';
it('does not call a version check a source-code pass',async()=>{
 const plan={plan_id:'p1',folder:'/fixture',note:'Plan',files:[{path:'eslint.config.js',content:'config'}],dev_dependencies:{eslint:'9'},scripts:{lint:'eslint .'},install:['npm','install'],check:['eslint','--version']};
 const api=vi.spyOn(globalThis,'fetch').mockImplementation(async url=>Response.json(String(url).endsWith('/apply')?{status:'done',message:'Installed',check_output:'v9'}:String(url).endsWith('/setup-plans')?plan:{examination_id:'fresh1'}));
 render(<ToolchainSetup id="review1" area="lint"/>);
 fireEvent.change(screen.getByLabelText('Local checkout folder'),{target:{value:'/fixture'}});
 fireEvent.click(screen.getByText('Review setup plan'));
 await screen.findByText('Create eslint.config.js');
 expect(api.mock.calls.some(c=>String(c[0]).endsWith('/apply'))).toBe(false);
 fireEvent.click(screen.getByText('Approve setup and run check'));
 await screen.findByText(/source check not verified/);
 expect(await screen.findByText('Open fresh project report')).toHaveAttribute('href','?examination=fresh1');
});
