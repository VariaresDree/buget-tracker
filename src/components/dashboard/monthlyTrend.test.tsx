import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { addAccount, addTransaction } from '../../db/repo';
import { addMonths, formatMonth, monthOf, todayISO } from '../../lib/dates';
import { renderApp, resetApp, unlockVault } from '../../test/helpers';

const thisMonth = monthOf(todayISO());
const [last, before, start] = [-1, -2, -3].map((n) => addMonths(thisMonth, n));

beforeEach(resetApp);

async function openHome(spent: [date: string, amount: number][]) {
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  for (const [date, amount] of spent) await addTransaction({ date, accountId, amount: -amount });
  await renderApp();
  await screen.findByRole('heading', { name: 'Daily tracker' });
  return userEvent.setup();
}

test('shows spending by month, and tapping one opens it on Home', async () => {
  const user = await openHome([
    [`${start}-05`, 100], [`${before}-05`, 200000], [`${last}-05`, 150000], [`${thisMonth}-01`, 30000],
  ]);
  const months = await screen.findByRole('group', { name: 'Months' });
  const bars = within(months).getAllByRole('button');
  expect(bars).toHaveLength(4);
  expect(bars[3]).toHaveAccessibleName(`${formatMonth(thisMonth)}: ₱300.00 spent so far`);
  expect(bars[3]).toHaveAttribute('aria-pressed', 'true');

  await user.click(bars[2]);
  const section = months.closest('section')!;
  expect(section).toHaveTextContent(`₱500.00 less than ${formatMonth(before)}`);
  expect(section).toHaveTextContent('Average ₱1,750.00 a month');
  await waitFor(() =>
    expect(screen.getByText(formatMonth(last), { selector: '.month-label' })).toBeInTheDocument(),
  );
});

test('waits until there are two months to show', async () => {
  await openHome([[`${thisMonth}-01`, 30000]]);
  expect(screen.queryByRole('group', { name: 'Months' })).not.toBeInTheDocument();
});
