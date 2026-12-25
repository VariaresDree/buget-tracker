import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getDailyBudget, type Category, type Transaction } from '../../db/repo';
import { useAppStore } from '../../store/useAppStore';
import { resetApp, unlockVault } from '../../test/helpers';
import DailyTracker from './DailyTracker';

const TODAY = '2026-12-17'; // a Thursday

const groceries: Category = {
  id: 1, name: 'Groceries', type: 'expense', monthlyCap: null, color: '#3987e5',
  archived: false, parentId: null, icon: null,
};
let nextId = 1;
const tx = (date: string, amount: number, over: Partial<Transaction> = {}): Transaction => ({
  id: nextId++, date, amount, accountId: 1, categoryId: 1, note: '', transferGroupId: null,
  automatic: false, createdAt: 0, ...over,
});

const transactions = [
  tx('2026-12-17', -32000, { note: 'market' }),
  tx('2026-12-16', -80000, { note: 'big shop' }),
  tx('2026-12-15', 3000000, { categoryId: null, note: 'salary' }),
  tx('2026-12-08', -15000, { note: 'last week' }),
];

function show(month = '2026-12') {
  return render(
    <DailyTracker transactions={transactions} categories={[groceries]} month={month} symbol="₱" />,
  );
}

beforeEach(async () => {
  await resetApp();
  await unlockVault();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T12:00`) });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('DailyTracker', () => {
  test('starts on today, in the current Monday-to-Sunday week', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    const days = within(screen.getByRole('group', { name: 'Days' })).getAllByRole('button');
    expect(days).toHaveLength(7);
    expect(days[0]).toHaveAccessibleName(/Monday/);
    expect(days[3]).toHaveAccessibleName(/₱320\.00 spent/);
    expect(days[3]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('market')).toBeInTheDocument();
  });

  test('a daily budget can be set, is stored, and marks days over it in words', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Set a daily budget' }));
    await user.type(screen.getByLabelText('Daily budget'), '500');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('₱180.00 left of ₱500.00')).toBeInTheDocument();
    expect(await getDailyBudget()).toBe(50000);

    const wednesday = screen.getByRole('button', { name: /Wednesday.*over budget/ });
    await user.click(wednesday);
    expect(screen.getByText('₱300.00 over ₱500.00')).toBeInTheDocument();
    expect(screen.getByText('big shop')).toBeInTheDocument();
    expect(screen.queryByText('market')).not.toBeInTheDocument();
    expect(screen.getByText(/1 day over/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Change daily budget' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByRole('button', { name: 'Set a daily budget' })).toBeInTheDocument();
    expect(await getDailyBudget()).toBeNull();
  });

  test('rejects an amount that is not more than zero', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Set a daily budget' }));
    await user.type(screen.getByLabelText('Daily budget'), '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount greater than zero.');
    expect(useAppStore.getState().dailyBudget).toBeNull();
  });

  test('averages only the days that have happened', () => {
    show();
    // (320 + 800) over Monday to Thursday, not all seven days.
    expect(screen.getByText(/₱1,120\.00 spent/)).toBeInTheDocument();
    expect(screen.getByText(/₱280\.00 a day/)).toBeInTheDocument();
  });

  test('switches to money received', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Received' }));
    await user.click(screen.getByRole('button', { name: /Tuesday.*₱30,000\.00 received/ }));
    expect(screen.getByText('salary')).toBeInTheDocument();
  });

  test('steps back a week, but not past the current one', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(screen.getByRole('button', { name: /Tuesday.*₱150\.00 spent/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next week' }));
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
  });

  test('month view shows every day of the chosen month and steps by day', async () => {
    const user = userEvent.setup();
    const { rerender } = show();
    await user.click(screen.getByRole('button', { name: 'Month' }));
    const days = () => within(screen.getByRole('group', { name: 'Days' })).getAllByRole('button');
    expect(days()).toHaveLength(31);
    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();

    rerender(
      <DailyTracker transactions={transactions} categories={[groceries]} month="2026-11" symbol="₱" />,
    );
    expect(days()).toHaveLength(30);
    expect(days()[29]).toHaveAttribute('aria-pressed', 'true');
  });
});
