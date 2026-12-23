import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {RunRepositoryReview} from '../src/RunRepositoryReview';
it('requests explicit approval before submitting an executable review',async()=>{
 const api=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({review_id:'run1'}));
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}; HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
 render(<RunRepositoryReview project="owner/repo"/>);
 fireEvent.click(screen.getByText('Allow runtime checks'));
 expect(api).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText('Approve and run checks'));
 await screen.findByRole('link',{name:'Open runtime report'});
 expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({repository:'https://github.com/owner/repo',allow_runs:true});
});

