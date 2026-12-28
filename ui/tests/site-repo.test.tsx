import {it,expect,vi} from 'vitest';
import {render,fireEvent,screen} from '@testing-library/react';
import {SiteForm} from '../src/SiteForm';
it('switches GitHub roots to source review without posting website flows',async()=>{
 const start=vi.fn();
 const fetcher=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('{}',{status:409}));
 render(<SiteForm start={start} busy={false}/>);
 const url='https://github.com/mrismail-m/spec-driven';
 fireEvent.change(screen.getByLabelText('Website address'),{target:{value:url}});
 fireEvent.click(screen.getByRole('button',{name:'Check repository'}));
 await screen.findByRole('alert');
 expect(start).not.toHaveBeenCalled();
 expect(fetcher.mock.calls[0][0]).toBe('/api/health-reviews');
 expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({repository:url,allow_runs:false,ai:false});
 fireEvent.change(screen.getByLabelText('Website address'),{target:{value:'https://example.org'}});
 expect(screen.getByText('Start check')).toBeTruthy();
});
