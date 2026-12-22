import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Site } from '../src/Site';

it('requires permission and clears a secret even on failure', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 400 }));
  render(<Site />);
  fireEvent.change(screen.getByLabelText('Website address'), { target: { value: 'https://example.org' } });
  const start = screen.getByText('Start check');
  fireEvent.click(start);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/I own/));
  fireEvent.click(screen.getByText('Add flow'));
  fireEvent.change(screen.getByLabelText('Flow name'), { target: { value: 'Login' } });
  fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'fill' } });
  fireEvent.change(screen.getByLabelText('Field label'), { target: { value: 'Password' } });
  fireEvent.click(screen.getByText('Secret'));
  const value = screen.getByLabelText('Value');
  expect(value).toHaveAttribute('type', 'password');
  fireEvent.change(value, { target: { value: 'test-value' } });
  fireEvent.click(start);
  await screen.findByRole('alert');
  expect(fetcher).toHaveBeenCalledOnce();
  expect(value).toHaveValue('');
});

it('keeps focus with the edited flow and step', () => {
  render(<Site />);
  fireEvent.click(screen.getByText(/Optional flows/));
  const add = screen.getByText('Add flow');
  fireEvent.click(add);
  expect(screen.getByLabelText('Flow name')).toHaveFocus();
  fireEvent.click(screen.getByText('Add step'));
  const [first, second] = screen.getAllByLabelText('Action');
  expect(second).toHaveFocus();
  fireEvent.click(screen.getAllByText('Move up')[1]);
  expect(screen.getAllByLabelText('Action')[0]).toBe(second);
  expect(second).toHaveFocus();
  fireEvent.click(screen.getAllByText('Remove step')[0]);
  expect(first).toHaveFocus();
  fireEvent.click(screen.getByText('Remove flow'));
  expect(add).toHaveFocus();
});
it('keeps permission and start ahead of optional settings', () => {
  render(<Site />);
  const start = screen.getByText('Start check');
  expect(
    screen.getByText(/I own/).compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    start.compareDocumentPosition(screen.getByText(/Optional flows/)) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
