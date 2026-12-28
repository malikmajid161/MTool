import { render, screen, fireEvent, act } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { Command, LiveWatch } from '../src/LocalTools';
afterEach(() => vi.unstubAllGlobals());
for (const risk of ['read', 'write', 'dangerous'])
  it('gates ' + risk, async () => {
    const plan = {
      text: 'example',
      shell: 'powershell',
      risk,
      reason: 'reason',
      allowed: risk !== 'dangerous',
    };
    const post = vi
      .fn()
      .mockResolvedValueOnce(Response.json(plan))
      .mockResolvedValueOnce(
        Response.json({ plan, result: { code: 0, output: 'done' } }),
      );
    vi.stubGlobal('fetch', post);
    render(<Command folder="C:/project" />);
    const field = screen.getByLabelText('Command');
    fireEvent.change(field, { target: { value: 'example' } });
    fireEvent.click(screen.getByText('Check command'));
    await screen.findByText(risk);
    if (risk === 'dangerous') {
      expect(post).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/Approve/)).toBeNull();
      return;
    }
    if (risk === 'write') {
      expect(post).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByText('Approve and run'));
    }
    await screen.findByText('done');
    expect(JSON.parse(post.mock.calls[1][1].body)).toEqual({
      folder: 'C:/project',
      command: 'example',
      shell: 'powershell',
      approved: risk === 'write',
    });
  });
it('shows events as text and disconnects', () => {
  const close = vi.fn();
  let source: any;
  vi.stubGlobal(
    'EventSource',
    class {
      close = close;
      constructor() {
        source = this;
      }
    },
  );
  render(<LiveWatch />);
  fireEvent.change(screen.getByLabelText('Local page URL'), {
    target: { value: 'http://localhost:3000' },
  });
  fireEvent.click(screen.getByText('Start watching'));
  screen.getByText('Connecting to the watcher…');
  act(() => source.onmessage({data:JSON.stringify({kind:'navigated',message:'http://localhost:3000',at:new Date().toISOString()})}));
  screen.getByText('Listening for browser errors');
  act(() =>
    source.onmessage({
      data: JSON.stringify({
        kind: 'console',
        message: '<img>',
        at: new Date().toISOString(),
      }),
    }),
  );
  screen.getByText('<img>');
  fireEvent.click(screen.getByText('Stop watching'));
  expect(screen.queryByText('Listening for browser errors')).toBeNull();
  expect(close).toHaveBeenCalled();
});
