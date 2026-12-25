import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Transaction } from '../../db/repo';
import { useAppStore } from '../../store/useAppStore';
import { resetApp } from '../../test/helpers';
import SyncSection from './SyncSection';

const keepThisDevice = vi.fn(async () => {});
const openSyncedVault = vi.fn(async () => {});

beforeEach(async () => {
  await resetApp();
  keepThisDevice.mockClear();
  openSyncedVault.mockClear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://sync.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'key');
  useAppStore.setState({
    syncEmail: 'me@example.test',
    syncStatus: 'passphrase',
    syncedCopy: {
      version: 1,
      updatedAt: '2026-07-19T12:00:00Z',
      kdf: { saltB64: 'c2FsdA==', iterations: 1, hash: 'SHA-256' },
    },
    transactions: Array.from({ length: 146 }, () => ({}) as Transaction),
    keepThisDevice,
    openSyncedVault,
  });
});
afterEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});

test('shows what is on each side', () => {
  render(<SyncSection />);
  expect(screen.getByText(/146 transactions/)).toBeInTheDocument();
  expect(screen.getByText(/last changed.*2026/i)).toBeInTheDocument();
});

test('keeps this device’s data once confirmed', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const user = userEvent.setup();
  render(<SyncSection />);
  const keep = screen.getByRole('button', { name: 'Keep this device’s data' });
  await user.click(keep);
  expect(confirm.mock.calls[0][0]).toMatch(/can’t be brought back/);
  expect(keepThisDevice).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(keep);
  expect(keepThisDevice).toHaveBeenCalledOnce();
});

test('says how much would be replaced before using the synced copy', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const user = userEvent.setup();
  render(<SyncSection />);
  await user.type(screen.getByLabelText('Passphrase of the synced copy'), 'the old one');
  await user.click(screen.getByRole('button', { name: 'Use the synced copy' }));
  expect(confirm.mock.calls[0][0]).toMatch(/146 transactions/);
  expect(openSyncedVault).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(screen.getByRole('button', { name: 'Use the synced copy' }));
  expect(openSyncedVault).toHaveBeenCalledWith('the old one');
});
