import {render,screen,act} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ToolProgress} from '../src/ToolProgress';
import {EventStream} from './setup';

it('shows elapsed time, safe progress, and does not invent a percentage',()=>{
  vi.useFakeTimers();
  try {
    const start=new Date(Date.now()-65000).toISOString();
    const app=render(<ToolProgress id="r1" start={start}/>);
    expect(screen.getByRole('timer')).toHaveTextContent('1:05');
    act(()=>vi.advanceTimersByTime(1000));
    expect(screen.getByRole('timer')).toHaveTextContent('1:06');
    const stream=EventStream.instances.at(-1)!;
    expect(stream.url).toBe('/api/tool-runs/r1/events');
    const emit=(step:string)=>act(()=>stream.onmessage?.({data:JSON.stringify({type:'progress',step,at:start})}));
    emit('Running the tests');
    expect(screen.getByText('Running the tests')).toBeVisible();
    emit('GET https://example.test/?key=private');
    expect(screen.queryByText(/private/)).toBeNull();
    expect(screen.queryByText(/%/)).toBeNull();
    emit('Step 2 of 5: private');
    expect(screen.getByLabelText('Current step')).toHaveAttribute('aria-valuenow','2');
    expect(screen.queryByText(/private/)).toBeNull();
    emit('Installing DuckDB');
    expect(screen.queryByLabelText('Current step')).toBeNull();
    expect(screen.getByText('Installing the tool')).toBeVisible();
    app.unmount();
    expect(stream.close).toHaveBeenCalled();
  } finally {vi.useRealTimers()}
});
