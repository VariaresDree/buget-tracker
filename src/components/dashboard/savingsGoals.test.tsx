import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { addAccount, listAccounts, type NewAccount } from '../../db/repo';
import { addDays, todayISO } from '../../lib/dates';
import * as motion from '../../lib/motion';
import { openTab, renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function open(...accounts: Partial<NewAccount>[]) {
  await unlockVault();
  for (const account of accounts) {
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0, ...account });
  }
  await renderApp();
  await screen.findByRole('heading', { name: 'Home' });
  return userEvent.setup();
}

describe('on Home', () => {
  test('shows each goal next to what the account holds', async () => {
    await open(
      { name: 'Trip', startingBalance: 1200000, goal: 5000000, goalBy: addDays(todayISO(), 400) },
      { name: 'Everyday', startingBalance: 90000 },
    );
    const goals = await screen.findByRole('list', { name: 'Savings goals' });
    const [trip, ...rest] = within(goals).getAllByRole('listitem');
    expect(rest).toHaveLength(0);
    expect(trip).toHaveTextContent('₱12,000.00 of ₱50,000.00');
    expect(trip).toHaveTextContent('24% · ₱38,000.00 to go');
    expect(trip).toHaveTextContent(/₱\d,\d{3}\.00 a month gets you there in time/);
    expect(within(trip).getByRole('progressbar', { name: 'Trip goal' })).toHaveAttribute(
      'aria-valuenow', '24',
    );
  });

  test('says nothing when no account has one', async () => {
    await open({ startingBalance: 90000 });
    await screen.findByRole('heading', { name: 'Daily tracker' });
    expect(screen.queryByRole('heading', { name: 'Savings goals' })).not.toBeInTheDocument();
  });

  test('reaching one is celebrated, by name; one reached before is not', async () => {
    const sparkle = vi.spyOn(motion, 'sparkle').mockImplementation(() => {});
    const user = await open(
      { name: 'Wallet', startingBalance: 500000 },
      { name: 'Trip', startingBalance: 90000, goal: 100000 },
      { name: 'Done', startingBalance: 90000, goal: 90000 },
    );
    const goals = await screen.findByRole('list', { name: 'Savings goals' });
    expect(within(goals).getByText('Goal reached')).toBeInTheDocument();
    expect(sparkle).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Quick add transaction' }));
    await user.click(await screen.findByRole('radio', { name: 'Transfer' }));
    await user.selectOptions(screen.getByLabelText('From'), 'Wallet');
    await user.selectOptions(screen.getByLabelText('To'), 'Trip');
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Goal reached: Trip')).toBeInTheDocument();
    expect(sparkle).toHaveBeenCalledOnce();
    expect(within(goals).getAllByText('Goal reached')).toHaveLength(2);
  });
});

describe('in the account form', () => {
  const goalField = () => screen.getByLabelText('Savings goal (optional)');
  const dateField = () => screen.getByLabelText('Reach it by (optional)');
  async function edit(account: Partial<NewAccount>) {
    const user = await open(account);
    await openTab(user, 'Accounts');
    await user.click(await screen.findByRole('button', { name: 'Edit Wallet' }));
    return user;
  }
  const save = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: 'Save' }));
  const saved = async () => {
    await screen.findByRole('heading', { name: 'Accounts' });
    return (await listAccounts())[0];
  };

  test('sets one, with a date', async () => {
    const user = await edit({});
    const by = addDays(todayISO(), 90);
    await user.type(goalField(), '50,000');
    await user.type(dateField(), by);
    await save(user);
    expect(await saved()).toMatchObject({ goal: 5000000, goalBy: by });
  });

  test('emptying it removes it, and its date with it', async () => {
    const user = await edit({ goal: 5000000, goalBy: addDays(todayISO(), 90) });
    expect(goalField()).toHaveValue('50000.00');
    await user.clear(goalField());
    await save(user);
    expect(await saved()).toMatchObject({ goal: null, goalBy: null });
  });

  test('points at an amount it cannot read, and at a date already gone', async () => {
    const user = await edit({});
    await user.type(goalField(), 'lots');
    await save(user);
    expect(screen.getByRole('alert')).toHaveTextContent(/enter an amount/i);
    expect(goalField()).toHaveFocus();
    await user.clear(goalField());
    await user.type(goalField(), '500');
    await user.type(dateField(), addDays(todayISO(), -1));
    await save(user);
    expect(screen.getByRole('alert')).toHaveTextContent(/later date/i);
    expect(dateField()).toHaveFocus();
  });

  test('a goal whose date has passed does not block other changes', async () => {
    const by = addDays(todayISO(), -30);
    const user = await edit({ goal: 5000000, goalBy: by });
    await user.type(screen.getByLabelText('Name'), ' 2');
    await save(user);
    expect(await saved()).toMatchObject({ name: 'Wallet 2', goal: 5000000, goalBy: by });
  });

  test('a credit card has nothing to save towards', async () => {
    const user = await edit({ goal: 5000000 });
    await user.selectOptions(screen.getByLabelText('Type'), 'Credit Card');
    await waitFor(() => expect(screen.queryByLabelText(/savings goal/i)).not.toBeInTheDocument());
    await save(user);
    expect(await saved()).toMatchObject({ type: 'credit', goal: null });
  });
});
