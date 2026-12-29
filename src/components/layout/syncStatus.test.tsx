import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useAppStore } from '../../store/useAppStore';
import { resetApp } from '../../test/helpers';
import SyncBadge from './SyncBadge';

beforeEach(resetApp);

const signedIn = { syncEmail: 'me@example.test', lockStatus: 'unlocked', syncVersion: 1 } as const;

describe('the sync status in the header', () => {
  const badge = () => screen.queryByRole('button', { name: /^Sync/ });
  const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

  test('is not there for someone who does not use sync', () => {
    render(<SyncBadge />);
    expect(badge()).not.toBeInTheDocument();
  });

  test('follows what sync is doing', () => {
    useAppStore.setState(signedIn);
    render(<SyncBadge />);
    expect(badge()).toHaveTextContent('Synced');
    act(() => useAppStore.setState({ syncStatus: 'syncing' }));
    expect(badge()).toHaveTextContent('Syncing');
    act(() => useAppStore.setState({ syncStatus: 'error', syncFailing: true }));
    expect(badge()).toHaveTextContent('Sync problem');
    act(() => useAppStore.setState({ syncStatus: 'idle', syncFailing: false, dataEpoch: 1 }));
    expect(badge()).toHaveTextContent('Syncing'); // an edit is waiting its few seconds
  });

  test('never says synced before the first upload has gone through', () => {
    useAppStore.setState({ ...signedIn, syncVersion: 0 }); // just signed in
    render(<SyncBadge />);
    expect(badge()).toHaveTextContent('Syncing');
    act(() => useAppStore.setState({ syncVersion: 1 }));
    expect(badge()).toHaveTextContent('Synced');
  });

  test('says offline, and recovers when the connection is back', () => {
    useAppStore.setState({ ...signedIn, syncStatus: 'error' });
    online(false);
    render(<SyncBadge />);
    expect(badge()).toHaveTextContent('Offline');
    online(true);
    act(() => useAppStore.setState({ syncStatus: 'idle' }));
    fireEvent(window, new Event('online'));
    expect(badge()).toHaveTextContent('Synced');
  });

  test('opens Settings, where sync is explained', async () => {
    useAppStore.setState(signedIn);
    render(<SyncBadge />);
    await userEvent.setup().click(badge()!);
    expect(useAppStore.getState().activeTab).toBe('settings');
  });
});

describe('automatic sync', () => {
  const runSync = vi.fn(async () => {});
  const refreshSyncEmail = vi.fn(async () => {});
  function Loader() {
    useAutoSync();
    return null;
  }

  beforeEach(() => {
    runSync.mockClear();
    refreshSyncEmail.mockClear();
    vi.useFakeTimers();
    useAppStore.setState({ ...signedIn, runSync, refreshSyncEmail });
  });
  afterEach(() => vi.useRealTimers());

  test('looks for other devices’ changes regularly while the app is on screen', async () => {
    render(<Loader />);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(runSync).toHaveBeenCalledTimes(2);

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(runSync).toHaveBeenCalledTimes(2);
  });

  test('looks at once on coming back to the app, or back online', async () => {
    render(<Loader />);
    fireEvent(document, new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(runSync).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(runSync).toHaveBeenCalledTimes(2);
  });

  test('leaving the app sends what is waiting at once, and nothing if nothing is', async () => {
    render(<Loader />);
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(runSync).not.toHaveBeenCalled();

    act(() => useAppStore.setState({ dataEpoch: 1 })); // an entry was just saved
    fireEvent(document, new Event('visibilitychange'));
    expect(runSync).toHaveBeenCalledOnce();
  });

  test('back online, a sign-in that had run out is renewed first', async () => {
    useAppStore.setState({ syncEmail: null });
    render(<Loader />);
    fireEvent(window, new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshSyncEmail).toHaveBeenCalled();
    expect(runSync).toHaveBeenCalled();
  });

  test('leaves the passphrase form alone while it is needed', async () => {
    useAppStore.setState({ syncStatus: 'passphrase' });
    render(<Loader />);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(runSync).not.toHaveBeenCalled();
  });

  test('stops when locked', async () => {
    useAppStore.setState({ lockStatus: 'locked' });
    render(<Loader />);
    fireEvent(window, new Event('online'));
    await vi.advanceTimersByTimeAsync(61_000);
    expect(runSync).not.toHaveBeenCalled();
  });
});
