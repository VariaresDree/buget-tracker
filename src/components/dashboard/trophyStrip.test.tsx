import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { addAccount, addTransaction } from '../../db/repo';
import { addDays, todayISO } from '../../lib/dates';
import * as motion from '../../lib/motion';
import { renderApp, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function openHome(daysLogged: number) {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  for (let i = 1; i <= daysLogged; i++) {
    await addTransaction({ date: addDays(todayISO(), -i), accountId, amount: -100, categoryId: null });
  }
  await renderApp();
  return userEvent.setup();
}

test('trophies stay folded away until asked for', async () => {
  const user = await openHome(3);
  const summary = await screen.findByText(/chronicle trophies/i);
  const strip = summary.closest('details')!;
  expect(strip.open).toBe(false);
  await user.click(summary);
  expect(strip.open).toBe(true);
  const week = within(strip).getByText('7-day logging streak').closest('li')!;
  expect(week).toHaveTextContent('3 of 7 days');
  expect(week).toHaveTextContent('Not earned yet');
});

test('earning one says which, with a sparkle; ones earned before stay quiet', async () => {
  const sparkle = vi.spyOn(motion, 'sparkle').mockImplementation(() => {});
  const user = await openHome(6);
  await screen.findByText(/chronicle trophies/i);
  expect(sparkle).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Quick add transaction' }));
  await user.type(await screen.findByLabelText('Amount'), '50');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Trophy earned: 7-day logging streak')).toBeInTheDocument();
  expect(sparkle).toHaveBeenCalledOnce();
});

test('logging income sparkles, spending does not', async () => {
  const sparkle = vi.spyOn(motion, 'sparkle').mockImplementation(() => {});
  const user = await openHome(1);
  const add = async (income: boolean) => {
    await user.click(await screen.findByRole('button', { name: 'Quick add transaction' }));
    if (income) await user.click(screen.getByRole('radio', { name: 'Income' }));
    await user.type(await screen.findByLabelText('Amount'), '50');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Home' });
  };
  await add(false);
  expect(sparkle).not.toHaveBeenCalled();
  await add(true);
  expect(sparkle).toHaveBeenCalledOnce();
});
