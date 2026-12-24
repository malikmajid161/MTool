import {render,screen,fireEvent} from '@testing-library/react';
import {it,vi,expect} from 'vitest';
import {ContextGraph} from '../src/ContextGraph';
it('rejects malformed graph evidence without crashing the report',async()=>{
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({nodes:[5],edges:[],externals:[],unresolved:[],dynamic:[],orphans:[],cycles:[],hubs:[],truncated:false}));
 render(<ContextGraph folder="/fixture"/>);
 fireEvent.click(screen.getByText('Read file relationships'));
 expect(await screen.findByRole('alert')).toHaveTextContent('Could not read');
});
