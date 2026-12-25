import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { db } from '../db/db';
import { addAccount, addRecurringRule, addTransaction } from '../db/repo';
import { todayISO } from '../lib/dates';
import { useAppStore } from '../store/useAppStore';
import {
  openTab,
  PASSPHRASE,
  renderApp,
  resetApp,
  resetToLocked,
  unlockVault,
} from '../test/helpers';

beforeEach(resetApp);

/** One account that started at ₱1,000 and is now at ₱750. */
async function seed() {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 100000 });
  await addTransaction({ date: todayISO(), accountId, amount: -25000, note: 'lunch' });
  return accountId;
}

/** Hold every read of the transactions table until `release` is called. */
async function holdTransactions() {
  const rows = await db.transactions.toArray();
  let release!: () => void;
  const held = new Promise((resolve) => (release = () => resolve(rows)));
  vi.spyOn(db.transactions, 'toArray').mockReturnValue(held as never);
  return release;
}

describe('while the history is still loading', () => {
  test('Home shows no balance rather than the starting one', async () => {
    await seed();
    const release = await holdTransactions();
    await renderApp();
    expect(await screen.findByText('Wallet')).toBeInTheDocument();
    expect(screen.queryByText('₱1,000.00')).not.toBeInTheDocument();

    await act(async () => release());
    expect(await screen.findAllByText('₱750.00')).toHaveLength(2); // the total and the account
  });

  test('Accounts shows no balance rather than the starting one', async () => {
    await seed();
    const release = await holdTransactions();
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Accounts');
    expect(await screen.findByText('Wallet')).toBeInTheDocument();
    expect(screen.queryByText('₱1,000.00')).not.toBeInTheDocument();

    await act(async () => release());
    expect(await screen.findByText('₱750.00')).toBeInTheDocument();
  });

  test('locking in the middle of it leaves nothing decrypted behind', async () => {
    await seed();
    const release = await holdTransactions();
    await renderApp();
    await act(async () => {
      useAppStore.getState().lockNow();
      release();
    });
    await screen.findByRole('heading', { name: 'Unlock' });
    expect(useAppStore.getState().transactions).toBeNull();
  });
});

describe('once the history is loaded', () => {
  test('moving between screens decrypts nothing again', async () => {
    await seed();
    const user = userEvent.setup();
    await renderApp();
    await screen.findAllByText('₱750.00');

    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    await openTab(user, 'Transactions');
    expect(await screen.findByText('lunch')).toBeInTheDocument();
    await openTab(user, 'Accounts');
    expect(await screen.findByText('₱750.00')).toBeInTheDocument();
    await openTab(user, 'Dashboard');
    expect(await screen.findAllByText('₱750.00')).toHaveLength(2);
    expect(decrypt).not.toHaveBeenCalled();
  });

  test('a new transaction shows up, and only it is decrypted', async () => {
    const accountId = await seed();
    await renderApp();
    await screen.findAllByText('₱750.00');

    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    await addTransaction({ date: todayISO(), accountId, amount: -5000, note: 'jeepney' });
    expect(await screen.findByText('jeepney')).toBeInTheDocument();
    expect(screen.getAllByText('₱700.00')).toHaveLength(2);
    expect(decrypt).toHaveBeenCalledTimes(2); // its amount and its note
  });

  test('locking wipes it', async () => {
    await seed();
    await renderApp();
    await waitFor(() => expect(useAppStore.getState().transactions).toHaveLength(1));
    act(() => useAppStore.getState().lockNow());
    expect(useAppStore.getState().transactions).toBeNull();
  });
});

test('a recurring transaction logged by unlocking is on Home straight away', async () => {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  await addRecurringRule({
    accountId, categoryId: null, amount: -9900, note: 'Rent', freq: 'monthly', interval: 1,
    startDate: todayISO(), nextRunDate: todayISO(), endDate: null,
  });
  await resetToLocked();
  const user = userEvent.setup();
  render(<App />);
  await user.type(await screen.findByLabelText('Passphrase'), PASSPHRASE);
  await user.click(screen.getByRole('button', { name: 'Unlock' }));

  const today = await screen.findByRole('list', { name: 'Spent this day' });
  expect(await within(today).findByText('Rent')).toBeInTheDocument();
});
