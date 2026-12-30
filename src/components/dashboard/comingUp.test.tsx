import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { addAccount, addRecurringRule, listRecurringRules, listTransactions } from '../../db/repo';
import { addDays, todayISO } from '../../lib/dates';
import { renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

test('a bill paid early is logged today and leaves the list; Undo brings it back', async () => {
  await unlockVault();
  const accountId = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
  const due = addDays(todayISO(), 3);
  await addRecurringRule({
    accountId, categoryId: null, amount: -169900, note: 'Internet', freq: 'monthly', interval: 1,
    startDate: due, nextRunDate: due, endDate: null,
  });
  const user = userEvent.setup();
  await renderApp();

  const list = await screen.findByRole('list', { name: 'Coming up' });
  await user.click(within(list).getByRole('button', { name: 'Log Internet now' }));
  expect(await screen.findByText('Internet logged')).toBeInTheDocument();
  expect(await listTransactions()).toMatchObject([{ date: todayISO(), amount: -169900 }]);
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Coming up' })).toBeNull());
  expect((await listRecurringRules())[0].nextRunDate > due).toBe(true);

  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByRole('list', { name: 'Coming up' })).toBeInTheDocument();
  expect(await listTransactions()).toHaveLength(0);
  expect((await listRecurringRules())[0].nextRunDate).toBe(due);
});
