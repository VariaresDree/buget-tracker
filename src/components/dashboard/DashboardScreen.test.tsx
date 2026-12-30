import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';
import {
  addAccount, addCategory, addRecurringRule, addTransaction, updateRecurringRule,
} from '../../db/repo';
import { addDays, addMonths, formatMonth, monthOf, todayISO } from '../../lib/dates';
import { useAppStore } from '../../store/useAppStore';
import { renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

const thisMonth = monthOf(todayISO());

describe('DashboardScreen', () => {
  test('shows month totals, budget bars, no-cap and uncategorized rows', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
    const transport = await addCategory({ name: 'Transport', type: 'expense', monthlyCap: null, color: '#38bdf8' });
    const salary = await addCategory({ name: 'Salary', type: 'income', monthlyCap: null, color: '#4ade80' });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -250000, categoryId: food });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -50000, categoryId: transport });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -70000 });
    await addTransaction({ date: todayISO(), accountId: acct, amount: 5000000, categoryId: salary });
    await renderApp();

    // Totals: income 50,000; spent 2,500 + 500 + 700 = 3,700
    expect(await screen.findByText('₱50,000.00')).toBeInTheDocument();
    const spentPill = screen.getByText('Spent', { selector: '.hero-pill *' }).closest('.hero-pill')! as HTMLElement;
    expect(within(spentPill).getByText('₱3,700.00')).toBeInTheDocument();

    // Scope to the budget list — the pie legend repeats category names.
    const budgets = await screen.findByRole('list', { name: 'Budgets' });
    const foodRow = within(budgets).getByText('Food').closest('li')!;
    expect(within(foodRow).getByText('₱2,500.00')).toBeInTheDocument();
    expect(within(foodRow).getByText(/of ₱5,000\.00/)).toBeInTheDocument();
    expect(within(foodRow).getByText(/₱2,500\.00 left/)).toBeInTheDocument();

    const transportRow = within(budgets).getByText('Transport').closest('li')!;
    expect(within(transportRow).getByText('₱500.00')).toBeInTheDocument();
    expect(within(transportRow).getByText('No cap')).toBeInTheDocument();

    const uncatRow = within(budgets).getByText('Uncategorized').closest('li')!;
    expect(within(uncatRow).getByText('₱700.00')).toBeInTheDocument();

    // Income categories don't get budget rows
    expect(screen.queryByText('Salary')).not.toBeInTheDocument();
  });

  test('flags over-budget categories', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: 100000, color: '#f97316' });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -150000, categoryId: food });
    await renderApp();

    // The budget row renders from categories immediately; spend arrives async.
    const budgets = await screen.findByRole('list', { name: 'Budgets' });
    const foodRow = (await within(budgets).findByText('Food')).closest('li')!;
    expect(await within(foodRow).findByText(/Over by ₱500\.00/)).toBeInTheDocument();
  });

  test('renders the spending charts for the selected month', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#3987e5' });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -250000, categoryId: food });
    await renderApp();

    expect(
      await screen.findByRole('heading', { name: 'Spending by category' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Daily tracker' }),
    ).toBeInTheDocument();

    const legend = await screen.findByRole('list', { name: 'Category spend legend' });
    expect(within(legend).getByText('Food')).toBeInTheDocument();
    expect(within(legend).getByText('₱2,500.00')).toBeInTheDocument();
  });

  test('charts show empty states when the month has no spend', async () => {
    await unlockVault();
    await renderApp();
    expect(await screen.findByText(/no spending this month/i)).toBeInTheDocument();
    expect(screen.getByText('Nothing spent on this day.')).toBeInTheDocument();
  });

  test('hides categories with no cap and no spending, and prompts to set a budget', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    await addCategory({ name: 'Transport', type: 'expense', monthlyCap: null, color: '#38bdf8' });
    await renderApp();

    expect(await screen.findByRole('heading', { name: 'No budgets set yet' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Budgets' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set a budget' })).toBeInTheDocument();
  });

  test('a capped category shows even with no spending', async () => {
    await unlockVault();
    await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
    await addCategory({ name: 'Idle', type: 'expense', monthlyCap: null, color: '#38bdf8' });
    await renderApp();

    const budgets = await screen.findByRole('list', { name: 'Budgets' });
    expect(within(budgets).getByText('Food')).toBeInTheDocument();
    expect(within(budgets).queryByText('Idle')).not.toBeInTheDocument();
  });

  test('a general category counts what is inside it, once', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const base = { type: 'expense', monthlyCap: null, color: '#f97316' } as const;
    const food = await addCategory({ ...base, name: 'Food', monthlyCap: 600000 });
    const groceries = await addCategory({ ...base, name: 'Groceries', parentId: food });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -10000, categoryId: food });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -290000, categoryId: groceries });
    // Left behind by a category deleted before this was handled.
    await addTransaction({ date: todayISO(), accountId: acct, amount: -5000, categoryId: 999 });
    await renderApp();

    const budgets = await screen.findByRole('list', { name: 'Budgets' });
    const foodRow = within(budgets).getByText('Food').closest('li')!;
    expect(within(foodRow).getByText('₱3,000.00')).toBeInTheDocument();
    expect(within(foodRow).getByText('₱3,000.00 left')).toBeInTheDocument();
    // Folded away, so many categories don't make Home endless.
    const insideList = within(foodRow).getByText('Groceries').closest('details')!;
    expect(insideList.open).toBe(false);
    await userEvent.click(within(foodRow).getByText('2 inside'));
    expect(insideList.open).toBe(true);
    const inside = within(foodRow).getByRole('list', { name: 'Inside Food' });
    expect(within(inside).getByText('₱2,900.00')).toBeInTheDocument();
    const other = within(inside).getByText('Other Food').closest('li')!;
    expect(within(other).getByText('₱100.00')).toBeInTheDocument();
    const lost = within(budgets).getByText('Uncategorized').closest('li')!;
    expect(within(lost).getByText('₱50.00')).toBeInTheDocument();

    const legend = await screen.findByRole('list', { name: 'Category spend legend' });
    expect(within(legend).queryByText('Groceries')).not.toBeInTheDocument();
    expect(within(legend).getByText('₱3,000.00')).toBeInTheDocument();
  });

  test('navigates to the previous month', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
    const lastMonth = addMonths(thisMonth, -1);
    await addTransaction({ date: `${lastMonth}-15`, accountId: acct, amount: -120000, categoryId: food });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -30000, categoryId: food });
    const user = userEvent.setup();
    await renderApp();

    // Total spend equals the single category's spend, so scope to the stat card.
    const spentCard = screen.getByText('Spent').closest('.hero-pill')! as HTMLElement;
    expect(await within(spentCard).findByText('₱300.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));

    expect(await within(spentCard).findByText('₱1,200.00')).toBeInTheDocument();
    expect(screen.getByText(formatMonth(lastMonth), { selector: '.month-label' })).toBeInTheDocument();
    expect(screen.queryByText('₱300.00')).not.toBeInTheDocument();
  });

  test('shows transactions that a sync brings in while it is open', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await renderApp();
    expect(await screen.findByText('Nothing spent on this day.')).toBeInTheDocument();

    await addTransaction({ date: todayISO(), accountId: acct, amount: -7700, note: 'from phone' });
    act(() => useAppStore.setState({ syncVersion: 5 })); // what a finished sync changes
    expect(await screen.findByText('from phone')).toBeInTheDocument();
  });

  test('shows the net of the month, with its sign', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 500000 });
    await addTransaction({ date: todayISO(), accountId: acct, amount: 100000 });
    await addTransaction({ date: todayISO(), accountId: acct, amount: -130000 });
    await renderApp();
    const net = (await screen.findByText('Net')).closest('.hero-pill')! as HTMLElement;
    expect(await within(net).findByText('-₱300.00')).toBeInTheDocument();
  });

  test('lists what is due in the next seven days, soonest first', async () => {
    await unlockVault();
    const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const rule = { accountId, categoryId: null, freq: 'monthly', interval: 1, endDate: null } as const;
    const due = (days: number, note: string, amount: number) => {
      const date = addDays(todayISO(), days);
      return addRecurringRule({ ...rule, note, amount, startDate: date, nextRunDate: date });
    };
    await due(7, 'Internet', -150000);
    await due(1, 'Rent', -900000);
    await due(8, 'Too far off', -100);
    await updateRecurringRule(await due(2, 'Paused one', -100), { active: false });
    const user = userEvent.setup();
    await renderApp();

    const list = await screen.findByRole('list', { name: 'Coming up' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Rent.*Tomorrow.*-₱9,000\.00/);
    expect(rows[1]).toHaveTextContent(/Internet/);
    await user.click(screen.getByRole('button', { name: 'All recurring' }));
    expect(useAppStore.getState().activeTab).toBe('recurring');
  });
});
