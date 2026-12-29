import Papa from 'papaparse';
import { expect, test } from 'vitest';
import type { Account, Category, Transaction } from '../db/repo';
import { transactionsCsv } from './exportCsv';

const accounts: Account[] = [
  { id: 1, name: 'Wallet', type: 'cash', currency: null, startingBalance: 0, goal: null, goalBy: null, archived: false, createdAt: 0 },
  { id: 2, name: 'Wise', type: 'bank', currency: 'USD', startingBalance: 0, goal: null, goalBy: null, archived: false, createdAt: 0 },
];
const categories: Category[] = [
  { id: 5, name: 'Food, Dining', type: 'expense', monthlyCap: null, color: '#fff', archived: false, parentId: null, icon: null },
  { id: 6, name: 'Groceries', type: 'expense', monthlyCap: null, color: '#fff', archived: false, parentId: 5, icon: null },
];
const tx = (over: Partial<Transaction>): Transaction => ({
  id: 1, date: '2026-07-10', accountId: 1, categoryId: null, amount: 0, note: '',
  transferGroupId: null, automatic: false, createdAt: 0, ...over,
});

test('writes readable rows with names, decimal amounts, and quoted text', () => {
  const csv = transactionsCsv(
    [
      tx({ categoryId: 5, amount: -2550, note: 'lunch "special"' }),
      tx({ categoryId: 6, amount: -100 }),
      tx({ amount: 500000 }),
      tx({ amount: -100000, transferGroupId: 'g1' }),
      tx({ accountId: 2, amount: -999 }),
    ],
    accounts,
    categories,
    'PHP',
  );
  expect(Papa.parse(csv).data).toEqual([
    ['Date', 'Account', 'Group', 'Category', 'Amount', 'Currency', 'Note'],
    ['2026-07-10', 'Wallet', 'Food, Dining', 'Food, Dining', '-25.50', 'PHP', 'lunch "special"'],
    ['2026-07-10', 'Wallet', 'Food, Dining', 'Groceries', '-1.00', 'PHP', ''],
    ['2026-07-10', 'Wallet', '', '', '5000.00', 'PHP', ''],
    ['2026-07-10', 'Wallet', 'Transfer', 'Transfer', '-1000.00', 'PHP', ''],
    ['2026-07-10', 'Wise', '', '', '-9.99', 'USD', ''],
  ]);
});

test('neutralises notes a spreadsheet would run as a formula', () => {
  const csv = transactionsCsv(
    [tx({ note: '=HYPERLINK("http://x")' }), tx({ note: '-2+3' })],
    accounts,
    categories,
    'PHP',
  );
  const notes = (Papa.parse(csv).data as string[][]).slice(1).map((r) => r[6]);
  expect(notes).toEqual(["'=HYPERLINK(\"http://x\")", "'-2+3"]);
});
