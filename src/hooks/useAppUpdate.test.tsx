import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as otherCopies from '../lib/otherCopies';
import { useAppStore } from '../store/useAppStore';
import { useAppUpdate } from './useAppUpdate';

const initialState = useAppStore.getState();
const reload = vi.fn();
const update = vi.fn(async () => {});
let worker: EventTarget & { controller: object | null };

function start(controller: object | null = {}) {
  worker = Object.assign(new EventTarget(), {
    controller,
    getRegistration: async () => ({ update }),
  });
  vi.stubGlobal('navigator', { serviceWorker: worker, onLine: true });
  return renderHook(() => useAppUpdate());
}
const newVersionTakesOver = () => act(() => void worker.dispatchEvent(new Event('controllerchange')));
const set = (state: Partial<ReturnType<typeof useAppStore.getState>>) =>
  act(() => useAppStore.setState(state));

beforeEach(() => {
  reload.mockClear();
  update.mockClear();
  vi.spyOn(otherCopies, 'reloadApp').mockImplementation(reload);
  useAppStore.setState({ ...initialState, lockStatus: 'locked' }, true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('when a new version has taken over', () => {
  test('starts it at once on the lock screen, where there is nothing to lose', () => {
    start();
    expect(reload).not.toHaveBeenCalled();
    newVersionTakesOver();
    expect(reload).toHaveBeenCalledOnce();
  });

  test('never interrupts someone using the app: it waits for the next lock', () => {
    start();
    set({ lockStatus: 'unlocked' });
    newVersionTakesOver();
    expect(reload).not.toHaveBeenCalled();
    set({ lockStatus: 'locked' });
    expect(reload).toHaveBeenCalledOnce();
  });

  test('leaves a passphrase being typed alone', () => {
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    start();
    newVersionTakesOver();
    expect(reload).not.toHaveBeenCalled();
  });

  test('lets a message on the lock screen be read first', () => {
    start();
    set({ error: 'The app locked before your budgets were saved.' });
    newVersionTakesOver();
    expect(reload).not.toHaveBeenCalled();
    set({ error: null });
    expect(reload).toHaveBeenCalledOnce();
  });

  test('lets the upload that locking starts finish first', () => {
    start();
    set({ lockStatus: 'unlocked', syncEmail: 'me@example.test', dataEpoch: 3, lastSyncedEpoch: 2 });
    newVersionTakesOver();
    set({ lockStatus: 'locked' });
    expect(reload).not.toHaveBeenCalled();
    set({ syncStatus: 'syncing' });
    expect(reload).not.toHaveBeenCalled();
    set({ syncStatus: 'idle', lastSyncedEpoch: 3 });
    expect(reload).toHaveBeenCalledOnce();
  });

  test('an upload that failed does not hold it back: it is sent after the next unlock', () => {
    start();
    set({ syncEmail: 'me@example.test', dataEpoch: 3, lastSyncedEpoch: 2, syncStatus: 'syncing' });
    newVersionTakesOver();
    expect(reload).not.toHaveBeenCalled();
    set({ syncStatus: 'error' });
    expect(reload).toHaveBeenCalledOnce();
  });

  test('the very first visit is not an update; the next change is', () => {
    start(null);
    newVersionTakesOver();
    expect(reload).not.toHaveBeenCalled();
    newVersionTakesOver();
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('looking for a new version', () => {
  const HOUR = 60 * 60_000;
  const comeBack = () =>
    act(async () => void document.dispatchEvent(new Event('visibilitychange')));

  test('on coming back to an app left open, at most once an hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 30, 9) });
    start();
    await comeBack(); // just started: opening it has already looked
    expect(update).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + HOUR);
    await comeBack();
    await comeBack();
    expect(update).toHaveBeenCalledOnce();
  });

  test('being offline is not a problem', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 30, 9) });
    update.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    start();
    vi.setSystemTime(Date.now() + HOUR);
    await comeBack();
    expect(update).toHaveBeenCalledOnce();
  });
});

test('does nothing in a browser without service workers', () => {
  vi.stubGlobal('navigator', {});
  renderHook(() => useAppUpdate());
  expect(reload).not.toHaveBeenCalled();
});
