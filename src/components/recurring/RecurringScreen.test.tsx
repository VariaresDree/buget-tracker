import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { addAccount, addRecurringRule, listRecurringRules, listTransactions, updateRecurringRule } from '../../db/repo';
import { todayISO } from '../../lib/dates';
import { openTab, renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function openRecurringTab(user: ReturnType<typeof userEvent.setup>) {
  await openTab(user, 'Recurring');
}

describe('RecurringScreen', () => {
  test('creates a recurring rule', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openRecurringTab(user);

    await user.click(screen.getByRole('button', { name: 'Add recurring' }));
    await user.type(screen.getByLabelText('Amount'), '1500');
    await user.type(screen.getByLabelText('Note'), 'Rent');
    const freq = screen.getByLabelText('Frequency');
    await user.selectOptions(freq, within(freq).getByRole('option', { name: 'Monthly' }));
    // Date inputs don't respond to userEvent.type reliably; set the value directly.
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2099-08-01' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Rent')).toBeInTheDocument();
    const [rule] = await listRecurringRules();
    expect(rule).toMatchObject({
      amount: -150000, note: 'Rent', freq: 'monthly',
      startDate: '2099-08-01', nextRunDate: '2099-08-01', active: true,
    });
  });

  test('pauses and resumes a rule', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addRecurringRule({
      accountId: acct, categoryId: null, amount: -150000, note: 'Rent',
      freq: 'monthly', interval: 1, startDate: '2099-08-01', nextRunDate: '2099-08-01', endDate: null,
    });
    const user = userEvent.setup();
    await renderApp();
    await openRecurringTab(user);

    await user.click(await screen.findByRole('button', { name: 'Pause Rent' }));
    expect(await screen.findByText('Paused')).toBeInTheDocument();
    expect((await listRecurringRules())[0].active).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Resume Rent' }));
    await waitFor(async () => expect((await listRecurringRules())[0].active).toBe(true));
  });

  test('deletes a rule after confirmation', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    await addRecurringRule({
      accountId: acct, categoryId: null, amount: -150000, note: 'Rent',
      freq: 'monthly', interval: 1, startDate: '2099-08-01', nextRunDate: '2099-08-01', endDate: null,
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    await renderApp();
    await openRecurringTab(user);

    await user.click(await screen.findByRole('button', { name: /^Rent/ }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/no recurring transactions/i)).toBeInTheDocument();
    expect(await listRecurringRules()).toHaveLength(0);
  });

  test('a rule starting today is logged right away', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openRecurringTab(user);
    await user.click(await screen.findByRole('button', { name: 'Add recurring' }));
    await user.type(screen.getByLabelText('Amount'), '99');
    await user.type(screen.getByLabelText('Note'), 'Load');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Load');
    expect(await listTransactions()).toMatchObject([{ amount: -9900, date: todayISO() }]);
  });

  test('needs a start date, an end after it, and a whole interval', async () => {
    await unlockVault();
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
    const user = userEvent.setup();
    await renderApp();
    await openRecurringTab(user);
    await user.click(await screen.findByRole('button', { name: 'Add recurring' }));
    await user.type(screen.getByLabelText('Amount'), '99');

    const every = screen.getByLabelText('Every');
    await user.clear(every);
    await user.type(every, '1.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number, 1 or more.');
    await user.clear(every);
    await user.type(every, '1');

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a start date.');

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2099-08-01' } });
    fireEvent.change(screen.getByLabelText('End date (optional)'), { target: { value: '2099-07-01' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The end date is before the start date.');
    expect(await listRecurringRules()).toHaveLength(0);
  });

  describe('editing', () => {
    /** A monthly rule anchored on the 31st, shown as `rule` in the list. */
    async function openRule(over: Partial<Parameters<typeof addRecurringRule>[0]> = {}) {
      await unlockVault();
      const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
      const id = await addRecurringRule({
        accountId, categoryId: null, amount: -150000, note: 'Rent', freq: 'monthly', interval: 1,
        startDate: '2099-01-31', nextRunDate: '2099-02-28', endDate: null, ...over,
      });
      const user = userEvent.setup();
      await renderApp();
      await openRecurringTab(user);
      return { user, id };
    }
    const open = (user: ReturnType<typeof userEvent.setup>) =>
      screen.findByRole('button', { name: /^Rent/ }).then((b) => user.click(b));
    const setDate = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });

    test('changes the amount without disturbing the schedule', async () => {
      const { user } = await openRule();
      await open(user);
      const amount = screen.getByLabelText('Amount');
      expect(amount).toHaveValue('1500.00');
      await user.clear(amount);
      await user.type(amount, '1800');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('-₱1,800.00')).toBeInTheDocument();
      // Still anchored on the 31st, not on February's 28th.
      expect(await listRecurringRules()).toMatchObject([
        { amount: -180000, startDate: '2099-01-31', nextRunDate: '2099-02-28', active: true },
      ]);
    });

    test('moving the next date makes that the new day of the month', async () => {
      const { user } = await openRule();
      await open(user);
      setDate('Next date', '2099-03-15');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('heading', { name: 'Recurring' });
      expect(await listRecurringRules()).toMatchObject([
        { startDate: '2099-03-15', nextRunDate: '2099-03-15' },
      ]);
    });

    test('switching weekly to monthly repeats on the next date, not the first one', async () => {
      const { user } = await openRule({
        freq: 'weekly', startDate: '2099-01-05', nextRunDate: '2099-01-19',
      });
      await open(user);
      await user.selectOptions(screen.getByLabelText('Frequency'), 'monthly');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('heading', { name: 'Recurring' });
      expect(await listRecurringRules()).toMatchObject([
        { freq: 'monthly', startDate: '2099-01-19', nextRunDate: '2099-01-19' },
      ]);
    });

    test('the next date cannot be moved into the past', async () => {
      const { user } = await openRule();
      await open(user);
      setDate('Next date', '2020-01-01');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Choose today or a later date.');
      expect((await listRecurringRules())[0].nextRunDate).toBe('2099-02-28');
      expect(await listTransactions()).toHaveLength(0);
    });

    test('a paused one stays paused when edited', async () => {
      const { user, id } = await openRule({ startDate: '2026-01-01', nextRunDate: '2026-02-01' });
      // Paused before the screen loads it, with its next date already gone by.
      await updateRecurringRule(id, { active: false });
      await openTab(user, 'Transactions');
      await openRecurringTab(user);
      await open(user);
      await user.type(screen.getByLabelText('Note'), ' flat');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Rent flat')).toBeInTheDocument();
      expect((await listRecurringRules())[0].active).toBe(false);
      expect(await listTransactions()).toHaveLength(0);
    });

    test('one that has ended says so, and extending it starts it again', async () => {
      const { user, id } = await openRule({
        startDate: '2026-01-31', nextRunDate: '2026-02-28', endDate: '2026-02-01',
      });
      await updateRecurringRule(id, { active: false });
      await openTab(user, 'Transactions');
      await openRecurringTab(user);
      expect(await screen.findByText('Ended')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Resume Rent' })).not.toBeInTheDocument();

      await open(user);
      setDate('End date (optional)', '');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('button', { name: 'Pause Rent' })).toBeInTheDocument();
      const [rule] = await listRecurringRules();
      expect(rule).toMatchObject({ active: true, endDate: null });
      expect(rule.nextRunDate > todayISO()).toBe(true);
    });
  });
});
