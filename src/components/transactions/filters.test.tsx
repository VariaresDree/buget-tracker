import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { addAccount, addCategory, addTransaction, addTransfer } from '../../db/repo';
import { saveFile } from '../../lib/backupFile';
import { openTab, renderApp, resetApp, unlockVault } from '../../test/helpers';

vi.mock('../../lib/backupFile', async (original) => ({
  ...(await original<typeof import('../../lib/backupFile')>()),
  saveFile: vi.fn(),
}));

beforeEach(resetApp);

const NOTES = ['market', 'lunch', 'bus', 'salary', 'top up'];
const shown = () => NOTES.filter((note) => screen.queryAllByText(note).length > 0);

async function openLedger() {
  await unlockVault();
  const a = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 0 });
  const b = await addAccount({ name: 'Bank', type: 'bank', startingBalance: 0 });
  const base = { type: 'expense', monthlyCap: null, color: '#f97316' } as const;
  const food = await addCategory({ ...base, name: 'Food' });
  const groceries = await addCategory({ ...base, name: 'Groceries', parentId: food });
  await addTransaction({ date: '2026-07-01', accountId: a, amount: -100, note: 'market', categoryId: groceries });
  await addTransaction({ date: '2026-07-10', accountId: a, amount: -200, note: 'lunch', categoryId: food });
  await addTransaction({ date: '2026-07-20', accountId: a, amount: -300, note: 'bus' });
  await addTransaction({ date: '2026-07-25', accountId: a, amount: 9900, note: 'salary' });
  await addTransfer({ fromAccountId: a, toAccountId: b, amount: 500, date: '2026-07-28', note: 'top up' });
  const user = userEvent.setup();
  await renderApp();
  await openTab(user, 'Transactions');
  await screen.findByText('market');
  await user.click(screen.getByText('More filters'));
  return user;
}

test('by type', async () => {
  const user = await openLedger();
  const type = screen.getByLabelText('Type');
  await user.selectOptions(type, 'Expenses');
  expect(shown()).toEqual(['market', 'lunch', 'bus']);
  await user.selectOptions(type, 'Income');
  expect(shown()).toEqual(['salary']);
  await user.selectOptions(type, 'Transfers');
  expect(shown()).toEqual(['top up']);
});

test('by category, a general one including what is inside it', async () => {
  const user = await openLedger();
  const category = screen.getByLabelText('In category');
  await user.selectOptions(category, 'Food');
  expect(shown()).toEqual(['market', 'lunch']);
  await user.selectOptions(category, 'none');
  expect(shown()).toEqual(['bus', 'salary']);
});

test('between two dates, both included, and cleared with the rest', async () => {
  const user = await openLedger();
  fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-07-10' } });
  fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-07-20' } });
  expect(shown()).toEqual(['lunch', 'bus']);
  await user.selectOptions(screen.getByLabelText('Type'), 'Income');
  await user.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(shown()).toEqual(NOTES);
});

test('exports what is shown, and only that', async () => {
  const user = await openLedger();
  await user.selectOptions(screen.getByLabelText('Type'), 'Income');
  expect(screen.getByText('1 transaction')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Export CSV' }));
  const csv = vi.mocked(saveFile).mock.calls[0][2];
  expect(csv).toContain('salary');
  expect(csv).not.toContain('lunch');
  expect(await screen.findByText(/not encrypted/)).toBeInTheDocument();
});
