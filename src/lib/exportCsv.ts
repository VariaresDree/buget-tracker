// Plain, readable CSV of every transaction — the one export that opens without
// this app. Built entirely on-device; the file is NOT encrypted.
import Papa from 'papaparse';
import type { Account, Category, Transaction } from '../db/repo';

export function transactionsCsv(
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  mainCurrency: string,
): string {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  return Papa.unparse(
    {
      fields: ['Date', 'Account', 'Group', 'Category', 'Amount', 'Currency', 'Note'],
      data: transactions.map((t) => {
        const category = categoryById.get(t.categoryId ?? -1);
        const group = categoryById.get(category?.parentId ?? -1) ?? category;
        const account = accountById.get(t.accountId);
        return [
          t.date,
          account?.name ?? '',
          t.transferGroupId ? 'Transfer' : (group?.name ?? ''),
          t.transferGroupId ? 'Transfer' : (category?.name ?? ''),
          (t.amount / 100).toFixed(2),
          account?.currency ?? mainCurrency,
          t.note,
        ];
      }),
    },
    // Names and notes are free text: stop spreadsheets running them as formulas.
    // A leading "-" is escaped too, except on the plain negative amounts.
    { escapeFormulae: /^[=+@\t\r]|^-(?!\d+\.\d{2}$)/ },
  );
}
