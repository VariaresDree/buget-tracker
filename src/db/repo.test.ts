import { beforeEach, describe, expect, test, vi } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { db } from './db';
import {
  addAccount,
  addCategory,
  addRecurringRule,
  addTransaction,
  addTransfer,
  deleteAccount,
  deleteCategory,
  deleteTransaction,
  listAccounts,
  listCategories,
  listRecurringRules,
  listTransactions,
  updateAccount,
  updateCategory,
  updateRecurringRule,
  updateTransaction,
  updateTransfer,
} from './repo';

const initialState = useAppStore.getState();

beforeEach(async () => {
  useAppStore.setState(initialState, true);
  await db.delete();
  await db.open();
  await useAppStore.getState().setupPassphrase('correct horse battery');
});

describe('accounts', () => {
  test('stores the starting balance as an envelope, never plaintext', async () => {
    const id = await addAccount({ name: 'GCash', type: 'ewallet', startingBalance: 123456 });
    const raw = await db.accounts.get(id);
    expect(raw).not.toHaveProperty('startingBalance');
    expect(typeof raw?.startingBalanceEnc.iv).toBe('string');
    expect(typeof raw?.startingBalanceEnc.ct).toBe('string');
  });

  test('round-trips accounts through listAccounts', async () => {
    await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 50000 });
    await addAccount({ name: 'BPI', type: 'bank', startingBalance: 1000000 });
    const accounts = await listAccounts();
    expect(accounts).toHaveLength(2);
    const wallet = accounts.find((a) => a.name === 'Wallet');
    expect(wallet).toMatchObject({ type: 'cash', startingBalance: 50000, archived: false });
    expect(typeof wallet?.id).toBe('number');
  });

  test('updateAccount re-encrypts a changed starting balance', async () => {
    const id = await addAccount({ name: 'Wallet', type: 'cash', startingBalance: 100 });
    await updateAccount(id, { name: 'Cash Wallet', startingBalance: 999 });
    const [account] = await listAccounts();
    expect(account).toMatchObject({ name: 'Cash Wallet', startingBalance: 999 });
  });

  test('a savings goal is stored encrypted, and saving it unchanged leaves it alone', async () => {
    const id = await addAccount({
      name: 'Trip', type: 'bank', startingBalance: 0, goal: 5000000, goalBy: '2027-06-30',
    });
    const raw = await db.accounts.get(id);
    expect(JSON.stringify(raw)).not.toContain('5000000');
    expect(await listAccounts()).toMatchObject([{ goal: 5000000, goalBy: '2027-06-30' }]);

    // A new envelope would look like an edit to the other device.
    await updateAccount(id, { name: 'Trip 2', goal: 5000000 });
    expect((await db.accounts.get(id))!.goalEnc).toEqual(raw!.goalEnc);
    await updateAccount(id, { goal: null, goalBy: null });
    expect(await listAccounts()).toMatchObject([{ goal: null, goalBy: null }]);
  });

  test('deleteAccount cascades its transactions and transfer counterpart legs', async () => {
    const a1 = await addAccount({ name: 'A1', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'A2', type: 'bank', startingBalance: 0 });
    await addTransaction({ date: '2026-07-01', accountId: a1, amount: -500 });
    await addTransaction({ date: '2026-07-02', accountId: a2, amount: -700 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 1000, date: '2026-07-03' });

    await deleteAccount(a1);

    expect(await listAccounts()).toHaveLength(1);
    const remaining = await listTransactions();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).toMatchObject({ accountId: a2, amount: -700 });
  });
});

describe('transactions', () => {
  test('stores amount and note as envelopes, never plaintext', async () => {
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    const id = await addTransaction({
      date: '2026-07-10',
      accountId: acct,
      amount: -2500,
      note: 'secret lunch spot',
    });
    const raw = await db.transactions.get(id);
    expect(raw).not.toHaveProperty('amount');
    expect(raw).not.toHaveProperty('note');
    expect(JSON.stringify(raw)).not.toContain('secret lunch spot');
    expect(typeof raw?.amountEnc.ct).toBe('string');
    expect(typeof raw?.noteEnc.ct).toBe('string');
  });

  test('round-trips amount and note through listTransactions', async () => {
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    await addTransaction({ date: '2026-07-10', accountId: acct, amount: -2500, note: 'lunch' });
    const [tx] = await listTransactions();
    expect(tx).toMatchObject({
      date: '2026-07-10',
      accountId: acct,
      categoryId: null,
      amount: -2500,
      note: 'lunch',
      transferGroupId: null,
    });
  });

  test('sorts by date descending and filters by account and month', async () => {
    const a1 = await addAccount({ name: 'A1', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'A2', type: 'bank', startingBalance: 0 });
    await addTransaction({ date: '2026-06-30', accountId: a1, amount: -100 });
    await addTransaction({ date: '2026-07-05', accountId: a1, amount: -200 });
    await addTransaction({ date: '2026-07-20', accountId: a2, amount: -300 });

    const all = await listTransactions();
    expect(all.map((t) => t.date)).toEqual(['2026-07-20', '2026-07-05', '2026-06-30']);

    const forA1 = await listTransactions({ accountId: a1 });
    expect(forA1.map((t) => t.amount)).toEqual([-200, -100]);

    const july = await listTransactions({ month: '2026-07' });
    expect(july.map((t) => t.amount)).toEqual([-300, -200]);

    const julyA1 = await listTransactions({ accountId: a1, month: '2026-07' });
    expect(julyA1.map((t) => t.amount)).toEqual([-200]);
  });

  test('updateTransaction re-encrypts changed fields', async () => {
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    const id = await addTransaction({ date: '2026-07-10', accountId: acct, amount: -100, note: 'a' });
    await updateTransaction(id, { amount: -900, note: 'groceries', date: '2026-07-11' });
    const [tx] = await listTransactions();
    expect(tx).toMatchObject({ amount: -900, note: 'groceries', date: '2026-07-11' });
  });
});

describe('transfers', () => {
  test('creates two linked legs with opposite amounts and no category', async () => {
    const a1 = await addAccount({ name: 'A1', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'A2', type: 'ewallet', startingBalance: 0 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date: '2026-07-15', note: 'top-up' });

    const txs = await listTransactions();
    expect(txs).toHaveLength(2);
    const out = txs.find((t) => t.accountId === a1);
    const into = txs.find((t) => t.accountId === a2);
    expect(out).toMatchObject({ amount: -3000, categoryId: null, note: 'top-up' });
    expect(into).toMatchObject({ amount: 3000, categoryId: null, note: 'top-up' });
    expect(out?.transferGroupId).toBeTruthy();
    expect(out?.transferGroupId).toBe(into?.transferGroupId);
  });

  test('deleting one leg deletes both', async () => {
    const a1 = await addAccount({ name: 'A1', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'A2', type: 'ewallet', startingBalance: 0 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date: '2026-07-15' });
    const [leg] = await listTransactions();
    await deleteTransaction(leg.id);
    expect(await listTransactions()).toHaveLength(0);
  });

  test('a deletion can be taken back, whole and with the same ids', async () => {
    const a1 = await addAccount({ name: 'A1', type: 'cash', startingBalance: 0 });
    const a2 = await addAccount({ name: 'A2', type: 'ewallet', startingBalance: 0 });
    await addTransfer({ fromAccountId: a1, toAccountId: a2, amount: 3000, date: '2026-07-15', note: 'top-up' });
    await addTransaction({ date: '2026-07-16', accountId: a1, amount: -500, note: 'lunch' });
    const before = await listTransactions();
    const undoLunch = await deleteTransaction(before[0].id);
    const undoTransfer = await deleteTransaction(before[1].id);
    expect(await listTransactions()).toHaveLength(0);
    await undoTransfer();
    await undoLunch();
    expect(await listTransactions()).toEqual(before);
    await undoLunch(); // pressing it twice adds nothing
    expect(await listTransactions()).toHaveLength(3);
  });
});

describe('categories', () => {
  test('stores the monthly cap as an envelope, or null for no cap', async () => {
    const capped = await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
    const uncapped = await addCategory({ name: 'Misc', type: 'expense', monthlyCap: null, color: '#64748b' });

    const cappedRaw = await db.categories.get(capped);
    expect(cappedRaw).not.toHaveProperty('monthlyCap');
    expect(typeof cappedRaw?.monthlyCapEnc?.ct).toBe('string');
    expect(JSON.stringify(cappedRaw)).not.toContain('500000');

    const uncappedRaw = await db.categories.get(uncapped);
    expect(uncappedRaw?.monthlyCapEnc).toBeNull();
  });

  test('round-trips categories sorted by name', async () => {
    await addCategory({ name: 'Transport', type: 'expense', monthlyCap: 200000, color: '#38bdf8' });
    await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
    await addCategory({ name: 'Salary', type: 'income', monthlyCap: null, color: '#4ade80' });

    const categories = await listCategories();
    expect(categories.map((c) => c.name)).toEqual(['Food', 'Salary', 'Transport']);
    expect(categories[0]).toMatchObject({ type: 'expense', monthlyCap: 500000, archived: false });
    expect(categories[1]).toMatchObject({ type: 'income', monthlyCap: null });
  });

  test('updateCategory can change, clear, and set the cap', async () => {
    const id = await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });

    await updateCategory(id, { monthlyCap: 300000 });
    expect((await listCategories())[0].monthlyCap).toBe(300000);

    await updateCategory(id, { monthlyCap: null });
    expect((await listCategories())[0].monthlyCap).toBeNull();

    await updateCategory(id, { monthlyCap: 100000, name: 'Groceries' });
    expect((await listCategories())[0]).toMatchObject({ name: 'Groceries', monthlyCap: 100000 });
  });

  test('deleteCategory uncategorizes its transactions', async () => {
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    const catId = await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    await addTransaction({ date: '2026-07-10', accountId: acct, amount: -100, categoryId: catId });

    await deleteCategory(catId);

    expect(await listCategories()).toHaveLength(0);
    const [tx] = await listTransactions();
    expect(tx.categoryId).toBeNull();
  });

  const plain = { type: 'expense', monthlyCap: null, color: '#f97316' } as const;

  test('a category can sit inside a general one and have an icon', async () => {
    const food = await addCategory({ ...plain, name: 'Food', icon: 'food' });
    await addCategory({ ...plain, name: 'Groceries', parentId: food });
    const [f, g] = await listCategories();
    expect(f).toMatchObject({ parentId: null, icon: 'food' });
    expect(g).toMatchObject({ parentId: food, icon: null });

    await updateCategory(g.id, { parentId: null });
    expect((await listCategories())[1].parentId).toBeNull();
  });

  test('a broken parent link reads as a general category', async () => {
    const a = await addCategory({ ...plain, name: 'A' });
    const b = await addCategory({ ...plain, name: 'B', parentId: a });
    await addCategory({ ...plain, name: 'C', parentId: b }); // three levels deep
    await addCategory({ ...plain, name: 'D', parentId: 999 }); // missing
    const self = await addCategory({ ...plain, name: 'E' });
    await updateCategory(self, { parentId: self });
    await addCategory({ ...plain, name: 'F', type: 'income', parentId: a }); // other type
    expect((await listCategories()).map((c) => c.parentId)).toEqual([null, a, null, null, null, null]);
  });

  test('deleting a general category keeps the ones inside it', async () => {
    const food = await addCategory({ ...plain, name: 'Food' });
    await addCategory({ ...plain, name: 'Groceries', parentId: food });
    await deleteCategory(food);
    expect(await listCategories()).toMatchObject([{ name: 'Groceries', parentId: null }]);
    expect((await db.categories.toArray())[0].parentId).toBeNull();
  });

  test('deleting a category clears it from recurring transactions', async () => {
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ ...plain, name: 'Food' });
    await addRecurringRule({
      accountId: acct, categoryId: food, amount: -100, note: '', freq: 'monthly', interval: 1,
      startDate: '2026-01-01', nextRunDate: '2026-01-01', endDate: null,
    });
    await deleteCategory(food);
    expect((await listRecurringRules())[0].categoryId).toBeNull();
  });

  test('transactions keep their assigned category id', async () => {
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    const catId = await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    await addTransaction({ date: '2026-07-10', accountId: acct, amount: -100, categoryId: catId });
    const [tx] = await listTransactions();
    expect(tx.categoryId).toBe(catId);
  });
});

describe('locked vault', () => {
  test('repo operations reject instead of writing plaintext', async () => {
    useAppStore.getState().lockNow();
    await expect(
      addAccount({ name: 'W', type: 'cash', startingBalance: 0 }),
    ).rejects.toThrow(/locked/i);
    await expect(
      addCategory({ name: 'Food', type: 'expense', monthlyCap: 1, color: '#fff' }),
    ).rejects.toThrow(/locked/i);
  });
});

describe('what syncing relies on', () => {
  test('new rows get ids no other device will hand out, in the order they were added', async () => {
    const first = await addAccount({ name: 'A', type: 'cash', startingBalance: 0 });
    const second = await addAccount({ name: 'B', type: 'cash', startingBalance: 0 });
    expect(first).toBeGreaterThan(2 ** 40);
    expect(second).toBeGreaterThan(first);
    expect(Number.isSafeInteger(second)).toBe(true);
  });

  test('every edit is timestamped', async () => {
    const id = await addAccount({ name: 'A', type: 'cash', startingBalance: 0 });
    expect((await db.accounts.get(id))?.updatedAt).toBeUndefined();
    vi.spyOn(Date, 'now').mockReturnValue(5_000_000_000_000);
    await updateAccount(id, { name: 'B' });
    expect((await db.accounts.get(id))?.updatedAt).toBe(5_000_000_000_000);
  });

  test('says when the transaction to update is gone, so an edit is never lost', async () => {
    expect(await updateTransaction(123, { note: 'x' })).toBe(false);
  });

  test('saving a form rewrites only what changed, so other fields do not look edited', async () => {
    const accountId = await addAccount({ name: 'A', type: 'cash', startingBalance: 100 });
    const id = await addTransaction({ date: '2026-07-01', accountId, amount: -100, note: 'lunch' });
    const before = await db.transactions.get(id);
    const all = { date: '2026-07-01', accountId, categoryId: null, amount: -100, note: 'lunch' };

    await updateTransaction(id, all);
    expect(await db.transactions.get(id)).toEqual(before); // nothing changed, not even the time
    await updateTransaction(id, { ...all, note: 'dinner' });
    const after = await db.transactions.get(id);
    expect(after?.amountEnc).toEqual(before?.amountEnc);
    expect(after?.noteEnc).not.toEqual(before?.noteEnc);

    const account = await db.accounts.get(accountId);
    await updateAccount(accountId, { name: 'B', type: 'cash', startingBalance: 100 });
    expect((await db.accounts.get(accountId))?.startingBalanceEnc).toEqual(account?.startingBalanceEnc);

    const categoryId = await addCategory({ name: 'C', type: 'expense', monthlyCap: 5, color: '#fff' });
    const category = await db.categories.get(categoryId);
    await updateCategory(categoryId, { name: 'D', monthlyCap: 5 });
    expect((await db.categories.get(categoryId))?.monthlyCapEnc).toEqual(category?.monthlyCapEnc);

    const ruleId = await addRecurringRule({
      accountId, categoryId: null, amount: -5, note: 'n', freq: 'monthly', interval: 1,
      startDate: '2026-07-01', nextRunDate: '2026-07-01', endDate: null,
    });
    const rule = await db.recurringRules.get(ruleId);
    await updateRecurringRule(ruleId, { amount: -5, note: 'm' });
    expect((await db.recurringRules.get(ruleId))?.amountEnc).toEqual(rule?.amountEnc);
  });
});

describe('updateTransfer', () => {
  async function seedTransfer() {
    const from = await addAccount({ name: 'A', type: 'cash', startingBalance: 0 });
    const to = await addAccount({ name: 'B', type: 'cash', startingBalance: 0 });
    const input = { fromAccountId: from, toAccountId: to, amount: 500, date: '2026-07-01', note: 'x' };
    return { from, to, input, group: await addTransfer(input) };
  }

  test('rewrites only what changed, on both sides', async () => {
    const { input, group } = await seedTransfer();
    const before = await db.transactions.toArray();
    await updateTransfer(group, input);
    expect(await db.transactions.toArray()).toEqual(before);
    await updateTransfer(group, { ...input, date: '2026-07-02' });
    const after = await db.transactions.toArray();
    expect(after.map((t) => t.date)).toEqual(['2026-07-02', '2026-07-02']);
    expect(after.map((t) => t.amountEnc)).toEqual(before.map((t) => t.amountEnc));
  });

  test('takes a different amount for each side', async () => {
    const { from, to, input, group } = await seedTransfer();
    await updateTransfer(group, { ...input, amount: 900, receivedAmount: 20 });
    const amounts = Object.fromEntries((await listTransactions()).map((t) => [t.accountId, t.amount]));
    expect(amounts).toEqual({ [from]: -900, [to]: 20 });
  });

  test('is whole again when a side is missing, or both were deleted elsewhere', async () => {
    const { input, group } = await seedTransfer();
    const [first] = await db.transactions.toArray();
    await db.transactions.delete(first.id!);
    await updateTransfer(group, input);
    expect((await listTransactions()).map((t) => t.amount).sort()).toEqual([-500, 500]);
    await db.transactions.clear();
    await updateTransfer(group, input);
    expect(await listTransactions()).toHaveLength(2);
  });
});
