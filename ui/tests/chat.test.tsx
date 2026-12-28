import {fireEvent,render,screen} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ReportChat} from '../src/ReportChat';

it('keeps report search local and cites only matching findings', async()=>{
  const get=vi.spyOn(globalThis,'fetch').mockImplementation(async url=>Response.json(
    String(url).endsWith('/r1') ? {review_id:'r1',problems:[{id:'p1',title:'Missing route',area:'api',why:'Cannot load',fix:'Register the route'}]}
      : String(url).endsWith('reviews') ? [{review_id:'r1',project:'example',status:'finished'}] : []));
  render(<ReportChat/>);
  const field=await screen.findByRole('searchbox');
  fireEvent.change(field,{target:{value:'route'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  expect(screen.getByText('route')).toBeVisible();
  expect(screen.getByRole('status').querySelectorAll('i')).toHaveLength(3);
  expect(screen.queryByText(/Missing route/)).toBeNull();
  expect(await screen.findByRole('link',{name:/Missing route/},{timeout:2500})).toHaveAttribute('href','?review=r1#finding-p1');
  expect(screen.getByText('What happened')).toBeVisible();
  expect(screen.getByText('Next step')).toBeVisible();
  fireEvent.change(field,{target:{value:'unknown'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  expect(await screen.findByText(/No matching findings/,{},{timeout:2500})).toBeVisible();
  expect(get.mock.calls.every(([,opts])=>!opts?.method || opts.method==='GET')).toBe(true);
});

it('answers a workflow question without sending the prompt or starting a check',async()=>{
  const get=vi.spyOn(globalThis,'fetch');
  render(<ReportChat guide/>);
  fireEvent.click(screen.getByRole('button',{name:'Check a website'}));
  expect(screen.getByRole('status').querySelectorAll('i')).toHaveLength(3);
  expect(await screen.findByRole('link',{name:/Open website check/},{timeout:2500})).toHaveAttribute('href','?site');
  expect(document.querySelector('.answer-words')?.children.length).toBeGreaterThan(3);
  expect(screen.getByRole('list',{name:'Suggested workflow'}).children).toHaveLength(3);
  expect(get).not.toHaveBeenCalled();
});

it('restarts the dots and explains Mtool on a follow-up',async()=>{
  render(<ReportChat guide/>);
  const send=()=> {
    fireEvent.change(screen.getByLabelText('Ask the guide'),{target:{value:'tell me teh purpose of this M tools'}});
    fireEvent.click(screen.getByLabelText('Send message'));
    expect(screen.getByRole('status').querySelectorAll('i')).toHaveLength(3);
  };
  send();
  await screen.findByRole('link',{name:/Explore Mtool/},{timeout:2400});
  send();
  expect(screen.queryByText('Open toolbox')).toBeNull();
});

it('uses the last topic for a Roman Urdu follow-up and retrieves the manual',async()=>{
  render(<ReportChat guide/>);
  const input=screen.getByLabelText('Ask the guide');
  for(const query of ['m tools kya hai','yr ache se ans do']){
    fireEvent.change(input,{target:{value:query}});
    fireEvent.click(screen.getByLabelText('Send message'));
    await screen.findByRole('link',{name:/Explore Mtool/},{timeout:2500});
  }
  expect((await screen.findAllByText(/working case do dafa/i,{selector:'.chat-turn:last-child blockquote'},{timeout:2500})).at(-1)).toBeVisible();
});
it('keeps a draft when switching to reports',()=>{
  render(<ReportChat guide/>);
  const input=screen.getByLabelText('Ask the guide');
  fireEvent.change(input,{target:{value:'private project'}});
  fireEvent.click(screen.getByRole('button',{name:'Saved reports'}));
  expect(screen.queryByRole('link',{name:/Search Google/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Quick guide'}));
  expect(input).toHaveValue('private project');
});
it('keeps navigation out of the initial guide until explicitly requested',async()=>{
  render(<ReportChat guide/>);
  expect(screen.queryByRole('navigation',{name:'Assistant shortcuts'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Ask the guide'),{target:{value:'show all screens'}});
  fireEvent.click(screen.getByLabelText('Send message'));
  expect(await screen.findByRole('navigation',{name:'Assistant shortcuts'},{timeout:2500})).toBeVisible();
});
it('does not present an upload or Google redirect as live search',async()=>{
  render(<ReportChat guide/>);
  expect(screen.queryByLabelText('Public search terms')).toBeNull();
  fireEvent.change(screen.getByLabelText('Ask the guide'),{target:{value:'still not working private-project'}});
  fireEvent.click(screen.getByLabelText('Send message'));
  expect(await screen.findByText(/Live web search is unavailable/,{},{timeout:2500})).toBeVisible();
  expect(document.querySelector('input[type=file],a[href*=google]')).toBeNull();
});
it('offers the UI skill only for design requests',async()=>{
  render(<ReportChat guide/>);
  expect(screen.queryByText('Download UI skill')).toBeNull();
  fireEvent.change(screen.getByLabelText('Ask the guide'),{target:{value:'UI improve karo'}});
  fireEvent.click(screen.getByLabelText('Send message'));
  expect(await screen.findByText('Download UI skill',{},{timeout:2400})).toHaveAttribute('download');
});
