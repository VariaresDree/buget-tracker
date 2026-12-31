import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { useAppStore } from '../../store/useAppStore';
import { resetApp } from '../../test/helpers';
import BackupNudge from '../dashboard/BackupNudge';
import SyncSection from './SyncSection';

beforeEach(resetApp);

test('Home asks for a backup when sync is failing, and not while it works', () => {
  useAppStore.setState({ syncEmail: 'me@example.test', syncFailing: false });
  const { rerender } = render(<BackupNudge />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  useAppStore.setState({ syncFailing: true });
  rerender(<BackupNudge />);
  expect(screen.getByRole('status')).toHaveTextContent(/sync isn’t working/i);
  expect(screen.getByRole('button', { name: 'Back up' })).toBeInTheDocument();
});

test('Settings explains the sign-in form that appears when the server is unreachable', () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://sync.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'key');
  useAppStore.setState({ syncEmail: null, syncFailing: true });
  render(<SyncSection />);
  expect(screen.getByText(/couldn’t reach the sync server/i)).toBeInTheDocument();
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});

test('Settings numbers the synced copy, so two devices can be compared', () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://sync.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'key');
  useAppStore.setState({
    syncEmail: 'me@example.test', lastSyncedAt: Date.now(), syncVersion: 14,
  });
  render(<SyncSection />);
  expect(screen.getByText(/^Last synced .*, copy 14\.$/)).toBeInTheDocument();
  expect(screen.getByText(/same copy number have the same data/)).toBeInTheDocument();

  act(() => useAppStore.setState({ syncStatus: 'error' }));
  expect(screen.queryByText(/same copy number/)).not.toBeInTheDocument();
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});
