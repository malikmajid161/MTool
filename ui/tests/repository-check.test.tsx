import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {RepositorySetup} from '../src/RepositorySetup';
it('starts a read-only repository review and links the report',async()=>{
 const api=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({review_id:'review1'}));
 render(<RepositorySetup/>);
 fireEvent.change(screen.getByLabelText('GitHub repository'),{target:{value:'https://github.com/owner/project'}});
 fireEvent.click(screen.getByText('Check repository'));
 const link=await screen.findByRole('link',{name:'Open repository report'});
 expect(link).toHaveAttribute('href','?review=review1');
 expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({repository:'https://github.com/owner/project',allow_runs:false});
});
