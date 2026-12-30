import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from '../../App';
import { db } from '../../db/db';
import * as otherCopies from '../../lib/otherCopies';
import { useAppStore } from '../../store/useAppStore';
import { addAccount } from '../../db/repo';
import { resetApp, resetToLocked, PASSPHRASE, unlockVault } from '../../test/helpers';

const freed = vi.fn(async () => {});

beforeEach(async () => {
  await resetApp();
  freed.mockClear();
  vi.spyOn(otherCopies, 'freeStorage').mockImplementation(freed);
});
afterEach(() => void vi.useRealTimers());

/** Storage held by another copy: reads wait until it lets go. */
function holdStorage(table: 'meta' | 'transactions') {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const method = table === 'meta' ? 'get' : 'toArray';
  const target = db[table] as unknown as Record<string, (...args: unknown[]) => unknown>;
  const read = target[method].bind(target);
  vi.spyOn(target, method).mockImplementation(((...args: unknown[]) =>
    held.then(() => read(...args))) as never);
  return release;
}

test('says it is opening, asks for the storage, explains, and carries on by itself', async () => {
  await unlockVault();
  useAppStore.setState({ lockStatus: 'loading', sessionKey: null });
  const release = holdStorage('meta');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  render(<App />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening your vault');
  expect(freed).not.toHaveBeenCalled();

  act(() => void vi.advanceTimersByTime(2500));
  expect(freed).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  act(() => void vi.advanceTimersByTime(5000));
  expect(screen.getByText(/another copy of this app/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();

  vi.useRealTimers();
  release();
  expect(await screen.findByRole('heading', { name: 'Unlock' })).toBeInTheDocument();
});

test('also asks when the entries are what is being held, after unlocking', async () => {
  await unlockVault();
  await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  await resetToLocked();
  const release = holdStorage('transactions');
  await useAppStore.getState().unlock(PASSPHRASE);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  render(<App />);
  act(() => void vi.advanceTimersByTime(2500));
  expect(freed).toHaveBeenCalled();
  vi.useRealTimers();
  release();
  await vi.waitFor(() => expect(useAppStore.getState().transactions).not.toBeNull());
});

test('asks for nothing when it opens as usual', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { name: /set up/i })).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 50));
  expect(freed).not.toHaveBeenCalled();
});
