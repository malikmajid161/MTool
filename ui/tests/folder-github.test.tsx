import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ProjectSetup} from '../src/ProjectSetup';
it('recognizes GitHub URLs in the folder entry and starts a read-only review',async()=>{
 const api=vi.spyOn(globalThis,'fetch').mockImplementation(async (_url, init)=>Response.json(init?.method==='POST'?{review_id:'github1'}:[]));
 render(<ProjectSetup onFolder={vi.fn()}/>);
 fireEvent.change(screen.getByPlaceholderText('Paste a folder path'),{target:{value:'https://github.com/owner/repo'}});
 fireEvent.click(screen.getByText('Check repository'));
 expect(await screen.findByRole('link',{name:'Open repository report'})).toHaveAttribute('href','?review=github1');
 expect(JSON.parse(api.mock.calls.find(call=>call[1]?.method==='POST')![1]!.body as string)).toEqual({repository:'https://github.com/owner/repo',allow_runs:false});
 expect(screen.queryByText('Open companion')).toBeNull();
});

