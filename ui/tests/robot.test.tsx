import {it} from 'vitest';
import {render,screen} from '@testing-library/react';
import {Robot} from '../src/Robot';

it('follows the active review, including connection loss and completion', async()=>{
  const view=(state:string)=><div className="hub-layout"><div className="hub-main">
    <div hidden><div role="alert">Old error</div></div>
    <div data-review={state} />
  </div><Robot task="GitHub"/></div>;
  const app=render(view('running'));
  await screen.findByText('Review in progress');
  app.rerender(view('offline'));
  await screen.findByText('Waiting for an update');
  app.rerender(view('finished'));
  await screen.findByText('Review finished');
  app.rerender(view('error'));
  await screen.findByText('Review error');
});
