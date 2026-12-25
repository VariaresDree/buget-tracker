import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  addAccount, addCategory, addTransaction, commitImport, listTransactions,
} from '../../db/repo';
import { addDays, todayISO } from '../../lib/dates';
import { useAppStore } from '../../store/useAppStore';
import { openTab, renderApp, resetApp, scrollPage, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function seed() {
  await unlockVault();
  const wallet = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 100000 });
  const bank = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
  return { wallet, bank };
}

async function start() {
  const user = userEvent.setup();
  await renderApp();
  await screen.findByRole('button', { name: 'Quick add transaction' });
  await waitFor(() => expect(useAppStore.getState().transactions).not.toBeNull());
  return user;
}

const openForm = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Quick add transaction' }));

describe('quick add', () => {
  test('is ready to type the amount', async () => {
    await seed();
    const user = await start();
    await openForm(user);
    expect(await screen.findByLabelText('Amount')).toHaveFocus();
  });

  test('from Home, saving returns to Home with the new balance', async () => {
    await seed();
    const user = await start();
    await openForm(user);
    await user.type(await screen.findByLabelText('Amount'), '50');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(await screen.findAllByText('₱950.00')).toHaveLength(2);
    expect(useAppStore.getState().activeTab).toBe('dashboard');
    await waitFor(() => expect(history.state).toEqual({ tab: 'dashboard' }));
  });

  test('on Transactions, the filters are still set afterwards', async () => {
    await seed();
    const user = await start();
    await openTab(user, 'Transactions');
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'lunch');
    await openForm(user);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('searchbox', { name: 'Search' })).toHaveValue('lunch');
  });

  test('what you typed survives a look at another tab, but not Cancel', async () => {
    await seed();
    const user = await start();
    await openForm(user);
    await user.type(await screen.findByLabelText('Amount'), '123');
    await user.type(screen.getByLabelText('Note'), 'lunch');

    await openTab(user, 'Accounts');
    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
    await openForm(user);
    expect(await screen.findByLabelText('Amount')).toHaveValue('123');
    expect(screen.getByLabelText('Note')).toHaveValue('lunch');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await openForm(user);
    expect(await screen.findByLabelText('Amount')).toHaveValue('');
  });

  test('tapping the tab you are on closes the form', async () => {
    await seed();
    const user = await start();
    await openForm(user);
    await screen.findByLabelText('Amount');
    await openTab(user, 'Dashboard');
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
  });

  test('opens at its top, and Cancel returns to the same place on the screen', async () => {
    await seed();
    const user = await start();
    scrollPage(800);
    await openForm(user);
    await screen.findByLabelText('Amount');
    expect(document.documentElement.scrollTop).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.documentElement.scrollTop).toBe(800);
  });

  test('another tab starts at its top, also from an open form', async () => {
    await seed();
    const user = await start();
    scrollPage(800);
    await openTab(user, 'Accounts');
    expect(document.documentElement.scrollTop).toBe(0);
    scrollPage(500);
    await openForm(user);
    await openTab(user, 'Categories');
    expect(document.documentElement.scrollTop).toBe(0);
  });

  test('locking wipes what was typed', async () => {
    await seed();
    const user = await start();
    await openForm(user);
    await user.type(await screen.findByLabelText('Amount'), '123');
    act(() => useAppStore.getState().lockNow());
    await screen.findByRole('heading', { name: 'Unlock' });
    expect(useAppStore.getState().txDraft).toBeNull();
    expect(useAppStore.getState().quickAddOpen).toBe(false);
  });

  test('starts on the account you last used, ignoring imports', async () => {
    const { wallet, bank } = await seed();
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000).mockReturnValue(3000);
    await addTransaction({ date: todayISO(), accountId: wallet, amount: -100 });
    // Used last, though it is dated earlier.
    await addTransaction({ date: addDays(todayISO(), -3), accountId: bank, amount: -100 });
    await commitImport(wallet, [
      { date: todayISO(), amount: -100, note: 'from the bank', importHash: 'h1' },
    ]);
    vi.restoreAllMocks();
    const user = await start();
    await openForm(user);
    expect(await screen.findByLabelText('Account')).toHaveDisplayValue('Bank');
  });
});

describe('the account on each row', () => {
  test('is shown while several accounts are listed together', async () => {
    const { wallet, bank } = await seed();
    await addTransaction({ date: todayISO(), accountId: wallet, amount: -100, note: 'coffee' });
    await addTransaction({ date: todayISO(), accountId: bank, amount: -200, note: 'rent' });
    const user = await start();
    await openTab(user, 'Transactions');

    const row = (await screen.findByText('rent')).closest('li')!;
    expect(within(row).getByText('Bank')).toBeInTheDocument();

    const filter = screen.getByLabelText('Account');
    await user.selectOptions(filter, within(filter).getByRole('option', { name: 'Bank' }));
    const only = (await screen.findByText('rent')).closest('li')!;
    expect(within(only).queryByText('Bank')).not.toBeInTheDocument();
  });
});

describe('frequent categories', () => {
  const base = { type: 'expense', monthlyCap: null, color: '#f97316' } as const;

  test('most used first, and one tap picks one', async () => {
    const { wallet } = await seed();
    await addCategory({ ...base, name: 'Bills' });
    const food = await addCategory({ ...base, name: 'Food' });
    await addCategory({ ...base, name: 'Salary', type: 'income' });
    for (const n of [1, 2]) {
      await addTransaction({ date: todayISO(), accountId: wallet, amount: -n, categoryId: food });
    }
    const user = await start();
    await openForm(user);
    const group = await screen.findByRole('group', { name: 'Frequent categories' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Food', 'Bills']);

    await user.type(screen.getByLabelText('Amount'), '50');
    await user.click(within(group).getByRole('button', { name: 'Food' }));
    expect(within(group).getByRole('button', { name: 'Food' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Category')).toHaveValue(String(food));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await listTransactions()).toHaveLength(3));
    expect((await listTransactions())[0]).toMatchObject({ amount: -5000, categoryId: food });
  });
});

test('the amount says which currency it is in, when that is not the main one', async () => {
  await unlockVault();
  await addAccount({ name: 'Wise', type: 'bank', startingBalance: 0, currency: 'USD' });
  const user = await start();
  await openForm(user);
  expect(await screen.findByLabelText('Amount ($)')).toBeInTheDocument();
});
