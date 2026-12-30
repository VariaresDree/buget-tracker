import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../../App';
import { db } from '../../db/db';
import { addAccount, addTransaction, listTransactions } from '../../db/repo';
import { todayISO } from '../../lib/dates';
import { useAppStore } from '../../store/useAppStore';
import { openTab, renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function seed() {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 100000 });
  await addTransaction({ date: todayISO(), accountId, amount: -25000, note: 'lunch' });
  return accountId;
}

const outOfSpace = () => new DOMException('full', 'QuotaExceededError');

describe('when a save fails', () => {
  test('it says so, keeps the form, and saving again works', async () => {
    await seed();
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    await user.click(await screen.findByRole('button', { name: 'Quick add transaction' }));
    await user.type(screen.getByLabelText('Amount'), '50');
    vi.spyOn(db.transactions, 'add').mockRejectedValueOnce(outOfSpace());
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/out of storage/i);
    expect(screen.getByLabelText('Amount')).toHaveValue('50');
    expect(await listTransactions()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('-₱50.00')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('anything else that fails unnoticed is reported too, until dismissed', async () => {
    await seed();
    const user = userEvent.setup();
    await renderApp();
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('unhandledrejection'), { reason: new Error('nope') }),
      );
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/something went wrong/i);
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('when loading fails', () => {
  test('one unreadable transaction is left out, with a warning', async () => {
    const accountId = await seed();
    const junk = { iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA' };
    await db.transactions.add({
      date: todayISO(), accountId, categoryId: null, amountEnc: junk, noteEnc: junk,
      transferGroupId: null, createdAt: 1,
    });
    await renderApp();
    expect(await screen.findAllByText('₱750.00')).toHaveLength(2);
    expect(screen.getByText(/1 transaction can’t be read/)).toBeInTheDocument();
  });

  test.each([['transactions'], ['accounts'], ['categories']] as const)(
    'failing to read %s is announced and can be tried again',
    async (table) => {
      await seed();
      vi.spyOn(db[table], 'toArray').mockRejectedValueOnce(new Error('read failed'));
      const user = userEvent.setup();
      await renderApp();
      expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t load/i);

      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findAllByText('₱750.00')).toHaveLength(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  test('storage that will not open is explained instead of a blank page', async () => {
    vi.spyOn(db.meta, 'get').mockRejectedValueOnce(new Error('blocked'));
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t load/i);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Set up your passphrase' }),
    ).toBeInTheDocument();
  });

  test('locking while accounts load leaves nothing decrypted behind', async () => {
    await seed();
    const rows = await db.accounts.toArray();
    let release!: () => void;
    vi.spyOn(db.accounts, 'toArray').mockReturnValue(
      new Promise((resolve) => (release = () => resolve(rows))) as never,
    );
    await renderApp();
    await act(async () => {
      useAppStore.getState().lockNow();
      release();
    });
    await screen.findByRole('heading', { name: 'Unlock' });
    expect(useAppStore.getState().accounts).toBeNull();
  });
});

test('a screen that crashes says so, and the other screens still work', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React reports the crash
  await seed();
  const user = userEvent.setup();
  await renderApp();
  act(() => useAppStore.setState({ accounts: [null] as never }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/ran into a problem/i);
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();

  await openTab(user, 'Categories');
  expect(await screen.findByRole('heading', { name: 'Categories' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
