import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  addAccount, addCategory, addTransaction, addTransfer, commitImport, listTransactions,
} from '../../db/repo';
import { addDays, formatDay, todayISO } from '../../lib/dates';
import { openTab, renderApp, resetApp, scrollPage, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function openTransactionsTab(user: ReturnType<typeof userEvent.setup>) {
  await openTab(user, 'Transactions');
}

describe('TransactionsScreen', () => {
  test('adds an expense through the form', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    await user.click(screen.getByRole('button', { name: 'Quick add transaction' }));
    await user.type(screen.getByLabelText('Amount'), '250');
    await user.type(screen.getByLabelText('Note'), 'lunch');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('-₱250.00')).toBeInTheDocument();
    expect(screen.getByText('lunch')).toBeInTheDocument();

    const [tx] = await listTransactions();
    expect(tx.amount).toBe(-25000);
  });

  test('adds income when the income toggle is selected', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    await user.click(screen.getByRole('button', { name: 'Quick add transaction' }));
    await user.click(screen.getByLabelText('Income'));
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('₱500.00')).toBeInTheDocument();
    const [tx] = await listTransactions();
    expect(tx.amount).toBe(50000);
  });

  test('records a transfer as two linked legs', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addAccount({ name: 'GCash', type: 'ewallet', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    await user.click(screen.getByRole('button', { name: 'Transfer' }));
    const from = screen.getByLabelText('From');
    await user.selectOptions(from, within(from).getByRole('option', { name: 'Wallet' }));
    const to = screen.getByLabelText('To');
    await user.selectOptions(to, within(to).getByRole('option', { name: 'GCash' }));
    await user.type(screen.getByLabelText('Amount'), '300');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Wallet → GCash')).toBeInTheDocument();

    const txs = await listTransactions();
    expect(txs).toHaveLength(2);
    expect(txs[0].transferGroupId).toBe(txs[1].transferGroupId);
  });

  test('filters the list by account', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'BPI', type: 'bank', startingBalance: 0 });
    await addTransaction({ date: '2026-07-01', accountId: a1, amount: -11100, note: 'wallet spend' });
    await addTransaction({ date: '2026-07-02', accountId: a2, amount: -22200, note: 'bank spend' });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    expect(await screen.findByText('wallet spend')).toBeInTheDocument();
    const filter = screen.getByLabelText('Account');
    await user.selectOptions(filter, within(filter).getByRole('option', { name: 'BPI' }));

    expect(await screen.findByText('bank spend')).toBeInTheDocument();
    expect(screen.queryByText('wallet spend')).not.toBeInTheDocument();
  });

  test('edits a transaction amount', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addTransaction({ date: '2026-07-01', accountId: a1, amount: -25000, note: 'groceries' });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    const row = (await screen.findByText('groceries')).closest('li')!;
    await user.click(within(row).getByRole('button'));
    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '400');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('-₱400.00')).toBeInTheDocument();
  });

  test('assigns a category to an expense', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    await addCategory({ name: 'Salary', type: 'income', monthlyCap: null, color: '#4ade80' });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    await user.click(screen.getByRole('button', { name: 'Quick add transaction' }));
    const category = screen.getByLabelText('Category');
    await user.selectOptions(category, within(category).getByRole('option', { name: 'Food' }));
    await user.type(screen.getByLabelText('Amount'), '250');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Match the row title only — a bare findByText('Food') can grab the form's
    // <option> just before the form unmounts, leaving a detached element.
    expect(
      await screen.findByText('Food', { selector: 'strong' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    const [tx] = await listTransactions();
    expect(tx.categoryId).toBe(food);
  });

  test('category options follow the expense/income toggle', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    await addCategory({ name: 'Salary', type: 'income', monthlyCap: null, color: '#4ade80' });
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    await user.click(screen.getByRole('button', { name: 'Quick add transaction' }));
    const category = screen.getByLabelText('Category');
    expect(within(category).getByRole('option', { name: 'Food' })).toBeInTheDocument();
    expect(within(category).queryByRole('option', { name: 'Salary' })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Income'));
    expect(within(category).getByRole('option', { name: 'Salary' })).toBeInTheDocument();
    expect(within(category).queryByRole('option', { name: 'Food' })).not.toBeInTheDocument();
  });

  test('deletes a transaction after confirmation', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addTransaction({ date: '2026-07-01', accountId: a1, amount: -25000, note: 'groceries' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    await renderApp();
    await openTransactionsTab(user);

    const row = (await screen.findByText('groceries')).closest('li')!;
    await user.click(within(row).getByRole('button'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/no transactions/i)).toBeInTheDocument();
    expect(await listTransactions()).toHaveLength(0);
  });

  test('groups transactions under a heading per day, newest first', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -100, note: 'coffee' });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -200, note: 'lunch' });
    await addTransaction({ date: '2020-03-05', accountId: acct, amount: -300, note: 'old one' });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');

    const today = await screen.findByRole('heading', { name: 'Today' });
    const older = screen.getByRole('heading', { name: formatDay('2020-03-05') });
    expect(today.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const todaySection = today.closest('section')!;
    expect(within(todaySection).getByText('coffee')).toBeInTheDocument();
    expect(within(todaySection).getByText('lunch')).toBeInTheDocument();
    expect(within(todaySection).queryByText('old one')).not.toBeInTheDocument();
    // The raw ISO date is no longer shown.
    expect(screen.queryByText(/2020-03-05/)).not.toBeInTheDocument();
  });

  test('search narrows the list and can be cleared from the no-match state', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -12550, note: 'lunch', categoryId: food });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -4500, note: 'jeepney' });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    await screen.findByText('lunch');

    const search = screen.getByRole('searchbox', { name: 'Search' });
    await user.type(search, 'food');
    expect(screen.getByText('lunch')).toBeInTheDocument();
    expect(screen.queryByText('jeepney')).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, '45.00');
    expect(screen.getByText('jeepney')).toBeInTheDocument();
    expect(screen.queryByText('lunch')).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'nothing like this');
    expect(screen.getByRole('heading', { name: 'No matching transactions' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No transactions yet' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(search).toHaveValue('');
    expect(screen.getByText('lunch')).toBeInTheDocument();
    expect(screen.getByText('jeepney')).toBeInTheDocument();
  });

  test('logs to a specific category and finds it by its group name', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const base = { type: 'expense', monthlyCap: null, color: '#f97316' } as const;
    const food = await addCategory({ ...base, name: 'Food' });
    const groceries = await addCategory({ ...base, name: 'Groceries', parentId: food });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');

    await user.click(await screen.findByRole('button', { name: 'Quick add transaction' }));
    await user.type(screen.getByLabelText('Amount'), '150');
    const select = screen.getByLabelText('Category');
    expect(within(select).getAllByRole('option').map((o) => o.textContent!.trim())).toEqual([
      'Uncategorized', 'Food', 'Groceries',
    ]);
    await user.selectOptions(select, String(groceries));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => expect((await listTransactions())[0]?.categoryId).toBe(groceries));
    await user.type(await screen.findByRole('searchbox', { name: 'Search' }), 'food');
    expect(await screen.findByText('Groceries', { selector: 'strong' })).toBeInTheDocument();
  });

  test('a transfer can be corrected, on both sides at once', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
    const a3 = await addAccount({ name: 'GCash', type: 'ewallet', startingBalance: 0 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date: '2026-07-01' });
    const before = await listTransactions();
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    await user.click(await screen.findByRole('button', { name: /Wallet → Bank/ }));

    expect(screen.getByRole('heading', { name: 'Edit transfer' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Expense')).not.toBeInTheDocument();
    const amount = screen.getByLabelText('Amount');
    expect(amount).toHaveValue('30.00');
    await user.clear(amount);
    await user.type(amount, '45');
    await user.selectOptions(screen.getByLabelText('To'), 'GCash');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () =>
      expect(Object.fromEntries((await listTransactions()).map((t) => [t.accountId, t.amount]))).toEqual(
        { [a1]: -4500, [a3]: 4500 },
      ),
    );
    // The same two entries, not new ones.
    expect((await listTransactions()).map((t) => t.id).sort()).toEqual(before.map((t) => t.id).sort());
  });

  test('a transfer opens to its details and deletes as a pair', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date: '2026-07-01' });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');

    await user.click(await screen.findByRole('button', { name: /Wallet → Bank/ }));
    expect(screen.getByLabelText('From')).toHaveDisplayValue('Wallet');
    expect(screen.getByLabelText('To')).toHaveDisplayValue('Bank');

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('No transactions yet')).toBeInTheDocument();
    expect(await listTransactions()).toHaveLength(0);

    // No question first; it can be taken back instead.
    expect(screen.getByRole('status')).toHaveTextContent('Transfer deleted');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Wallet → Bank')).toBeInTheDocument();
    expect(await listTransactions()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  test('a transfer is one line, counted once; one account’s list shows its own side', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date: '2026-07-01', note: 'savings' });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    const row = (await screen.findByText('Wallet → Bank')).closest('li')!;
    expect(row).toHaveTextContent('Transfer · savings');
    expect(row).toHaveTextContent('₱30.00');
    expect(row).not.toHaveTextContent('-₱');
    expect(screen.getByText('1 transaction')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Account'), 'Bank');
    const side = (await screen.findByText('Transfer in')).closest('li')!;
    // Money moved is not money earned, so it isn't shown as income.
    expect(within(side).getByText('₱30.00')).not.toHaveClass('income');
  });

  test('each day says what was spent, leaving out transfers and income', async () => {
    await unlockVault();
    const a1 = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
    const date = todayISO();
    await addTransaction({ date, accountId: a1, amount: -10000 });
    await addTransaction({ date, accountId: a1, amount: -2550 });
    await addTransaction({ date, accountId: a2, amount: 999900 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date });
    await addTransaction({ date: addDays(date, -1), accountId: a2, amount: 100 });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    const day = (name: string) => screen.getByRole('heading', { name }).parentElement!;
    await screen.findByRole('heading', { name: 'Today' });
    expect(day('Today')).toHaveTextContent('₱125.50 spent');
    expect(day('Yesterday')).not.toHaveTextContent('spent');
  });

  test('with no account yet, leads to adding one', async () => {
    const user = userEvent.setup();
    await unlockVault();
    await renderApp();
    await openTab(user, 'Transactions');
    await user.click(await screen.findByRole('button', { name: 'Add an account' }));
    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeInTheDocument();
  });

  test('a transaction needs a date', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    await user.click(await screen.findByRole('button', { name: 'Quick add transaction' }));
    await user.type(screen.getByLabelText('Amount'), '10');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a date.');
    expect(await listTransactions()).toHaveLength(0);
  });

  describe('a long history', () => {
    /** 250 transactions, one a day; `note` counts back from today. */
    async function openLongHistory() {
      await unlockVault();
      const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
      await commitImport(
        acct,
        Array.from({ length: 250 }, (_, i) => ({
          date: addDays(todayISO(), -i), amount: -100, note: `day ${i}`, importHash: `h${i}`,
        })),
      );
      const user = userEvent.setup();
      await renderApp();
      await openTab(user, 'Transactions');
      await screen.findByText('day 0');
      return user;
    }

    test('draws the newest first and older ones on request', async () => {
      const user = await openLongHistory();
      expect(screen.getByText('day 99')).toBeInTheDocument();
      expect(screen.queryByText('day 100')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Show older' }));
      expect(screen.getByText('day 199')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Show older' }));
      expect(screen.getByText('day 249')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
    });

    test('search still covers the ones not drawn yet', async () => {
      const user = await openLongHistory();
      await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'day 249');
      expect(await screen.findByText('day 249')).toBeInTheDocument();
    });

    test('closing a transaction goes back to the same place in the list', async () => {
      const user = await openLongHistory();
      scrollPage(3200);
      await user.click(screen.getByText('day 40'));
      expect(document.documentElement.scrollTop).toBe(0); // the form, from its top
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await screen.findByText('day 40');
      expect(document.documentElement.scrollTop).toBe(3200);
    });
  });
});
