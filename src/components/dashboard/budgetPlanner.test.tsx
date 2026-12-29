import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { addAccount, addCategory, addTransaction, listCategories } from '../../db/repo';
import { addDays, todayISO } from '../../lib/dates';
import { renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

/** 30 days of history: ₱6,000 on food and ₱1,500 on transport. */
async function openPlanner(caps: { food?: number } = {}) {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  const base = { type: 'expense', color: '#f97316' } as const;
  const food = await addCategory({ ...base, name: 'Food', monthlyCap: caps.food ?? null });
  const transport = await addCategory({ ...base, name: 'Transport', monthlyCap: null });
  await addTransaction({ date: addDays(todayISO(), -29), accountId, amount: -300000, categoryId: food });
  await addTransaction({ date: todayISO(), accountId, amount: -300000, categoryId: food });
  await addTransaction({ date: todayISO(), accountId, amount: -150000, categoryId: transport });
  const user = userEvent.setup();
  await renderApp();
  await user.click(await screen.findByRole('button', { name: caps.food ? 'Edit budgets' : 'Set budgets' }));
  return user;
}
const field = (name: string) => screen.getByLabelText(`Monthly budget for ${name}`);
const capOf = async (name: string) => (await listCategories()).find((c) => c.name === name)!.monthlyCap;

test('fills in suggestions from what is usually spent, to be changed or kept', async () => {
  const user = await openPlanner();
  expect(field('Food')).toHaveValue('');
  expect(screen.getByText(/usually ₱6,0\d\d/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Fill in suggestions' }));
  expect(field('Food')).toHaveValue('6100.00');
  expect(field('Transport')).toHaveValue('1500.00');
  expect(screen.getByText(/₱7,600\.00 in all/)).toBeInTheDocument();

  await user.clear(field('Transport'));
  await user.type(field('Transport'), '2,000');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const budgets = await screen.findByRole('list', { name: 'Budgets' });
  expect(await within(budgets).findByText(/of ₱6,100\.00/)).toBeInTheDocument();
  expect(await capOf('Food')).toBe(610000);
  expect(await capOf('Transport')).toBe(200000);
});

test('keeps budgets already set, and emptying one removes it', async () => {
  const user = await openPlanner({ food: 500000 });
  await user.click(screen.getByRole('button', { name: 'Fill in suggestions' }));
  expect(field('Food')).toHaveValue('5000.00');
  await user.clear(field('Food'));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Home' }); // closes once all are saved
  expect(await capOf('Food')).toBeNull();
  expect(await capOf('Transport')).toBe(150000);
});

test('points at an amount it cannot read, and saves nothing', async () => {
  const user = await openPlanner();
  await user.type(field('Food'), '5000');
  await user.type(field('Transport'), 'lots');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/enter an amount/i);
  expect(field('Transport')).toHaveFocus();
  expect(await capOf('Food')).toBeNull();
});

test('can be left without saving', async () => {
  const user = await openPlanner();
  await user.type(field('Food'), '5000');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  expect(await capOf('Food')).toBeNull();
});
