import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {RepositorySetup} from '../src/RepositorySetup';
import userEvent from '@testing-library/user-event';
it('checks a short GitHub address on Enter and starts a fresh run on retry',async()=>{
 const ids=['first','second'];
 const api=vi.spyOn(globalThis,'fetch').mockImplementation(async (_,o)=>Response.json(o?.method==='POST'?{review_id:ids.shift()}:{
   review_id:ids.length?'first':'second',status:'finished',project:'owner/repo',areas:[],problems:[],limits:[],experts:[],summary:'Complete'
 }));
 render(<RepositorySetup/>);
 await userEvent.type(screen.getByLabelText('GitHub repository'),'github.com/owner/repo{Enter}');
 await screen.findByText('Review finished');
 await userEvent.click(screen.getByText('Check repository'));
 expect(await screen.findByText('Open repository report')).toHaveAttribute('href','?review=second');
 expect(api.mock.calls.filter(([,o])=>o?.method==='POST')).toHaveLength(2);
});
it('starts a read-only repository review and links the report',async()=>{
 const api=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({review_id:'review1'}));
 render(<RepositorySetup/>);
 fireEvent.change(screen.getByLabelText('GitHub repository'),{target:{value:'https://github.com/owner/project'}});
 fireEvent.click(screen.getByText('Check repository'));
 const link=await screen.findByRole('link',{name:'Open repository report'});
 expect(link).toHaveAttribute('href','?review=review1');
 expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({repository:'https://github.com/owner/project',allow_runs:false});
});
