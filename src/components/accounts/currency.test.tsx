import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';
import {
  addAccount, addCategory, addTransaction, addTransfer, listAccounts, listTransactions,
} from '../../db/repo';
import { todayISO } from '../../lib/dates';
import { openTab, renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function seed() {
  await unlockVault();
  const wallet = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 100000 });
  const dollars = await addAccount({ name: 'Dollars', type: 'bank', startingBalance: 50000, currency: 'USD' });
  const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
  return { wallet, dollars, food };
}

describe('accounts in different currencies', () => {
  test('Home never adds them together', async () => {
    const { wallet, dollars, food } = await seed();
    await addTransaction({ date: todayISO(), accountId: wallet, amount: -10000, categoryId: food });
    await addTransaction({ date: todayISO(), accountId: dollars, amount: -2000, categoryId: food });
    await renderApp();

    const hero = await screen.findByRole('region', { name: 'Total balance' });
    expect(await within(hero).findByText('₱900.00')).toBeInTheDocument();
    const usd = within(hero).getByText('USD').closest('li')!;
    expect(usd).toHaveTextContent('$480.00');
    expect(usd).toHaveTextContent('$20.00 spent');
    // The budget is in pesos, so it only counts pesos.
    const budgets = await screen.findByRole('list', { name: 'Budgets' });
    expect(within(budgets).getByText('₱100.00')).toBeInTheDocument();
    expect(screen.getByText(/count PHP only/)).toBeInTheDocument();
  });

  test('each account and transaction shows its own', async () => {
    const { dollars } = await seed();
    await addTransaction({ date: todayISO(), accountId: dollars, amount: -2000, note: 'domain' });
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Accounts');
    expect(await screen.findByText('$480.00')).toBeInTheDocument();
    await openTab(user, 'Transactions');
    expect(await screen.findByText('-$20.00')).toBeInTheDocument();
  });

  test('is chosen on the account, starting from the main one', async () => {
    await unlockVault();
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Accounts');
    await user.click(await screen.findByRole('button', { name: 'Add account' }));
    const currency = screen.getByLabelText('Currency');
    expect(currency).toHaveValue('PHP');
    await user.type(screen.getByLabelText('Name'), 'Wise');
    await user.selectOptions(currency, 'EUR');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('€0.00')).toBeInTheDocument();
    expect((await listAccounts())[0].currency).toBe('EUR');
  });
});

describe('a transfer between currencies', () => {
  test('asks what arrived, and each side moves by its own amount', async () => {
    const { wallet, dollars } = await seed();
    const user = userEvent.setup();
    await renderApp();
    await openTab(user, 'Transactions');
    await user.click(await screen.findByRole('button', { name: 'Transfer' }));
    await user.selectOptions(screen.getByLabelText('From'), 'Wallet');
    await user.selectOptions(screen.getByLabelText('To'), 'Dollars');
    await user.type(screen.getByLabelText('Amount sent (₱)'), '580');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/amount received/i);
    await user.type(screen.getByLabelText('Amount received ($)'), '10');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const row = (await screen.findByText('Wallet → Dollars')).closest('li')!;
    expect(row).toHaveTextContent('₱580.00');
    expect(row).toHaveTextContent('$10.00 received');
    const amounts = Object.fromEntries((await listTransactions()).map((t) => [t.accountId, t.amount]));
    expect(amounts).toEqual({ [wallet]: -58000, [dollars]: 1000 });
    await user.click(screen.getByRole('button', { name: /Wallet → Dollars/ }));
    expect(screen.getByLabelText('Amount sent (₱)')).toHaveValue('580.00');
    expect(screen.getByLabelText('Amount received ($)')).toHaveValue('10.00');
  });

  test('within one currency asks for one amount, as before', async () => {
    const { wallet } = await seed();
    const bank = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
    await addTransfer({ fromAccountId: wallet, toAccountId: bank, amount: 3000, date: todayISO() });
    expect((await listTransactions()).map((t) => t.amount).sort()).toEqual([-3000, 3000]);
  });
});
