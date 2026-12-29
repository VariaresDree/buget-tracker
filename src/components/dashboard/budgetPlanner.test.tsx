import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { addAccount, addCategory, addTransaction, listCategories } from '../../db/repo';
import { addDays, monthOf, todayISO } from '../../lib/dates';
import { useAppStore } from '../../store/useAppStore';
import { openTab, renderApp, resetApp, unlockVault } from '../../test/helpers';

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

test('is offered in a new month too, before anything is spent in it', async () => {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  const food = await addCategory({ name: 'Food', type: 'expense', color: '#f97316', monthlyCap: null });
  const lastMonth = addDays(`${monthOf(todayISO())}-01`, -1);
  await addTransaction({ date: lastMonth, accountId, amount: -300000, categoryId: food });
  const user = userEvent.setup();
  await renderApp();
  await user.click(await screen.findByRole('button', { name: 'Set a budget' }));
  expect(await screen.findByRole('heading', { name: 'Monthly budgets' })).toBeInTheDocument();
  expect(field('Food')).toBeInTheDocument();
});

describe('leaving with amounts that are not saved', () => {
  const answer = (leave: boolean) => vi.spyOn(window, 'confirm').mockReturnValue(leave);
  const home = () => screen.findByRole('heading', { name: 'Home' });

  test('asks first; staying keeps what was typed, leaving drops it', async () => {
    const user = await openPlanner();
    await user.type(field('Food'), '5000');
    const confirm = answer(false);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/budgets.*aren’t saved/i));
    expect(field('Food')).toHaveValue('5000');

    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await home()).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(await capOf('Food')).toBeNull();
  });

  test('filling in suggestions counts: it does not save them', async () => {
    const user = await openPlanner();
    await user.click(screen.getByRole('button', { name: 'Fill in suggestions' }));
    const confirm = answer(false);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(field('Food')).toHaveValue('6100.00');
  });

  test('does not ask when nothing changed, or once saved', async () => {
    const user = await openPlanner({ food: 500000 });
    const confirm = answer(false);
    await user.type(field('Transport'), '9');
    await user.clear(field('Transport')); // back to how it was
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Edit budgets' }));
    await user.type(field('Transport'), '900');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await home();
    await openTab(user, 'Accounts');
    expect(confirm).not.toHaveBeenCalled();
  });

  test('asks before switching to another screen', async () => {
    const user = await openPlanner();
    await user.type(field('Food'), '5000');
    const confirm = answer(false);
    const accounts = within(screen.getByRole('navigation')).getByRole('button', { name: 'Accounts' });
    await user.click(accounts);
    expect(field('Food')).toHaveValue('5000');

    confirm.mockReturnValue(true);
    await user.click(accounts);
    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  test('asks each time the phone’s Back button is pressed', async () => {
    const user = await openPlanner();
    await user.type(field('Food'), '5000');
    const confirm = answer(false);
    const pressBack = () =>
      act(async () => {
        const popped = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
        history.back();
        await popped;
      });
    await pressBack();
    expect(field('Food')).toHaveValue('5000');

    confirm.mockReturnValue(true);
    await pressBack();
    expect(await home()).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().activeTab).toBe('dashboard');
  });

  test('asks before the page is closed or reloaded', async () => {
    const user = await openPlanner();
    const closing = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(closing()).toBe(false);
    await user.type(field('Food'), '5000');
    expect(closing()).toBe(true);
  });

  test('asks before the Lock button, but never holds up the automatic lock', async () => {
    const user = await openPlanner();
    await user.type(field('Food'), '5000');
    const confirm = answer(false);
    await user.click(screen.getByRole('button', { name: 'Lock' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(useAppStore.getState().lockStatus).toBe('unlocked');

    act(() => useAppStore.getState().lock());
    expect(confirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(useAppStore.getState().lockStatus).toBe('locked'));
    expect(screen.getByRole('alert')).toHaveTextContent(/locked before.*budgets.*saved/i);
  });
});
