import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { addAccount, addCategory, addTransaction, addTransfer } from '../../db/repo';
import { formatMonth } from '../../lib/dates';
import { renderApp, resetApp, scrollPage, unlockVault } from '../../test/helpers';

beforeEach(resetApp);
afterEach(() => vi.useRealTimers());

/** Two years of entries, seen from `today`. */
async function openReview(today: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T09:00`) });
  await unlockVault();
  const accountId = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  const bank = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
  const food = await addCategory({
    name: 'Food', type: 'expense', monthlyCap: null, color: '#3987e5', icon: 'food',
  });
  const add = (date: string, amount: number, categoryId: number | null = null, note = '') =>
    addTransaction({ date, accountId, amount, categoryId, note });
  await add('2025-11-10', -70000);
  await add('2026-01-05', -10000, food, 'Rice');
  await add('2026-03-31', -250000, null, 'Phone');
  await add('2026-10-01', -40000, food, 'Birthday');
  await add('2026-10-02', 400000);
  await addTransfer({ date: '2026-05-05', fromAccountId: accountId, toAccountId: bank, amount: 9900000 });
  await renderApp();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Year in review' }));
  await screen.findByRole('heading', { name: 'Year in review' });
  return user;
}

test('adds up the year, without the ones beside it or money moved between accounts', async () => {
  await openReview('2026-12-30');
  const totals = screen.getByRole('group', { name: 'Totals for 2026' });
  expect(totals).toHaveTextContent('Income₱4,000.00');
  expect(totals).toHaveTextContent('Spent₱3,000.00');
  expect(totals).toHaveTextContent('Net₱1,000.00');
  expect(screen.getByText('You kept 25% of your income.')).toBeInTheDocument();

  const biggest = within(screen.getByRole('list', { name: 'Biggest expenses' })).getAllByRole('listitem');
  expect(biggest.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/Uncategorized.*Phone.*₱2,500\.00/),
    expect.stringMatching(/Food.*Birthday.*₱400\.00/),
    expect.stringMatching(/Food.*Rice.*₱100\.00/),
  ]);
  expect(await screen.findByRole('list', { name: 'Category spend legend' })).toHaveTextContent('Food17%₱500.00');
});

test('tapping a month opens it on Home', async () => {
  const user = await openReview('2026-12-30');
  const months = within(screen.getByRole('group', { name: 'Months of 2026' })).getAllByRole('button');
  expect(months).toHaveLength(12);
  expect(months[2]).toHaveAccessibleName(`${formatMonth('2026-03')}: ₱2,500.00 spent, the highest`);

  await user.click(months[2]);
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  expect(screen.getByText(formatMonth('2026-03'), { selector: '.screen-head *' })).toBeInTheDocument();
});

test('a month opens at its top, while going back returns to where Home was left', async () => {
  const user = await openReview('2026-12-30');
  await user.click(screen.getByRole('button', { name: 'Back' }));
  scrollPage(1700);
  await user.click(await screen.findByRole('button', { name: 'Year in review' }));
  expect(document.documentElement.scrollTop).toBe(0);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(document.documentElement.scrollTop).toBe(1700);

  await user.click(await screen.findByRole('button', { name: 'Year in review' }));
  await user.click(screen.getByRole('button', { name: /^March 2026/ }));
  await screen.findByRole('heading', { name: 'Home' });
  expect(document.documentElement.scrollTop).toBe(0);
});

test('January looks back on the year that just ended', async () => {
  const user = await openReview('2027-01-02');
  expect(screen.getByRole('group', { name: 'Totals for 2026' })).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Next year' }));
  expect(screen.getByText('Nothing logged in 2027 yet.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled();
});

test('goes back as far as the first entry, and says when a year is not whole', async () => {
  const user = await openReview('2026-12-30');
  expect(screen.queryByText(/Your entries start/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Previous year' }));
  expect(screen.getByText(`Your entries start in ${formatMonth('2025-11')}.`)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous year' })).toBeDisabled();
});

test('tapping the tab it is on leaves it, like the back button', async () => {
  const user = await openReview('2026-12-30');
  await user.click(screen.getByRole('button', { name: 'Home' }));
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Year in review' })).not.toBeInTheDocument();
});
