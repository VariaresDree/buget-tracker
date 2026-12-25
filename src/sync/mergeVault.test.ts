import { describe, expect, test } from 'vitest';
import { mergeVaults, sameVault, type Row, type VaultData } from './mergeVault';

type Tables = Partial<VaultData['tables']>;
const vault = (tables: Tables = {}, meta: VaultData['meta'] = []): VaultData => ({
  meta,
  tables: {
    accounts: [], categories: [], transactions: [], recurringRules: [], importPresets: [], ...tables,
  },
});

// Ids as the app now makes them: too large to be one of the old 1, 2, 3 ones.
const ID = 1_800_000_000_000_000;
const wallet: Row = { id: ID, name: 'Wallet', createdAt: 1 };
const tx = (n: number, over: Partial<Row> = {}): Row => ({
  id: ID + n, accountId: ID, categoryId: null, date: '2026-12-01', amount: n, note: '', createdAt: n,
  ...over,
});
const ids = (v: VaultData, table: keyof VaultData['tables'] = 'transactions') =>
  v.tables[table].map((r) => r.id).sort();

describe('two devices that changed different things', () => {
  test('both additions are kept', () => {
    const base = vault({ accounts: [wallet], transactions: [tx(1)] });
    const phone = vault({ accounts: [wallet], transactions: [tx(1), tx(2)] });
    const desktop = vault({ accounts: [wallet], transactions: [tx(1), tx(3)] });
    expect(ids(mergeVaults(base, phone, desktop))).toEqual([ID + 1, ID + 2, ID + 3]);
  });

  test('a deletion on either one goes through', () => {
    const base = vault({ accounts: [wallet], transactions: [tx(1), tx(2), tx(3)] });
    const phone = vault({ accounts: [wallet], transactions: [tx(1), tx(3)] });
    const desktop = vault({ accounts: [wallet], transactions: [tx(1), tx(2)] });
    expect(ids(mergeVaults(base, phone, desktop))).toEqual([ID + 1]);
  });

  test('edits to different fields of one transaction are combined', () => {
    const base = vault({ transactions: [tx(1, { accountId: ID })], accounts: [wallet] });
    const phone = vault({ accounts: [wallet], transactions: [tx(1, { note: 'lunch', updatedAt: 10 })] });
    const desktop = vault({ accounts: [wallet], transactions: [tx(1, { amount: 99, updatedAt: 20 })] });
    const [row] = mergeVaults(base, phone, desktop).tables.transactions;
    expect(row).toMatchObject({ note: 'lunch', amount: 99, updatedAt: 20 });
  });
});

describe('two devices that changed the same thing', () => {
  const base = vault({ accounts: [wallet], transactions: [tx(1)] });
  const edit = (amount: number, updatedAt: number) =>
    vault({ accounts: [wallet], transactions: [tx(1, { amount, updatedAt })] });

  test('the later edit wins, whichever device merges', () => {
    const [older, newer] = [edit(50, 10), edit(70, 20)];
    expect(mergeVaults(base, older, newer).tables.transactions[0].amount).toBe(70);
    expect(mergeVaults(base, newer, older).tables.transactions[0].amount).toBe(70);
  });

  test('an edit beats a deletion', () => {
    const deleted = vault({ accounts: [wallet] });
    expect(mergeVaults(base, deleted, edit(70, 20)).tables.transactions).toHaveLength(1);
    expect(mergeVaults(base, edit(70, 20), deleted).tables.transactions).toHaveLength(1);
  });
});

describe('no duplicates', () => {
  test('a recurring bill both devices logged for the same day is one bill', () => {
    const rule: Row = { id: ID + 9, accountId: ID, categoryId: null, nextRunDate: '2026-12-01' };
    const ran = { ...rule, nextRunDate: '2027-01-01' };
    const base = vault({ accounts: [wallet], recurringRules: [rule] });
    const logged = (n: number) =>
      vault({ accounts: [wallet], recurringRules: [ran], transactions: [tx(n, { recurringRuleId: ID + 9 })] });
    const merged = mergeVaults(base, logged(1), logged(2));
    expect(ids(merged)).toEqual([ID + 2]);
    expect(merged.tables.recurringRules[0].nextRunDate).toBe('2027-01-01');
  });

  test('the same statement imported on both is there once, true repeats included', () => {
    const base = vault({ accounts: [wallet] });
    const coffee = { importHash: 'coffee' };
    const phone = vault({ accounts: [wallet], transactions: [tx(1, coffee), tx(2, coffee), tx(3, coffee)] });
    const desktop = vault({ accounts: [wallet], transactions: [tx(4, coffee), tx(5, coffee)] });
    expect(mergeVaults(base, phone, desktop).tables.transactions).toHaveLength(3);
  });

  test('a change that reached the server though we never heard back is not added again', () => {
    const base = vault({ accounts: [wallet] });
    const mine = vault({ accounts: [wallet], transactions: [tx(1)] });
    const merged = mergeVaults(base, mine, mine);
    expect(merged.tables.transactions).toEqual([tx(1)]);
    expect(sameVault(merged, mine)).toBe(true);
  });
});

describe('links between rows stay whole', () => {
  test('an account deleted on one device survives if the other logged to it', () => {
    const base = vault({ accounts: [wallet] });
    const phone = vault();
    const desktop = vault({ accounts: [wallet], transactions: [tx(1)] });
    const merged = mergeVaults(base, phone, desktop);
    expect(ids(merged, 'accounts')).toEqual([ID]);
    expect(ids(merged)).toEqual([ID + 1]);
  });

  test('a category deleted on one device leaves the other’s new transaction uncategorized', () => {
    const food: Row = { id: ID + 5, name: 'Food' };
    const base = vault({ accounts: [wallet], categories: [food] });
    const phone = vault({ accounts: [wallet] });
    const desktop = vault({
      accounts: [wallet], categories: [food], transactions: [tx(1, { categoryId: ID + 5 })],
    });
    expect(mergeVaults(base, phone, desktop).tables.transactions[0].categoryId).toBeNull();
  });

  test('old-style ids given to different rows on each device are told apart', () => {
    const phone = vault({
      accounts: [{ id: 1, name: 'GCash', createdAt: 5 }],
      transactions: [{ ...tx(0), id: 1, accountId: 1, note: 'phone', createdAt: 6 }],
    });
    const desktop = vault({
      accounts: [{ id: 1, name: 'BPI', createdAt: 7 }],
      transactions: [{ ...tx(0), id: 1, accountId: 1, note: 'desktop', createdAt: 8 }],
    });
    const { accounts, transactions } = mergeVaults(vault(), phone, desktop).tables;
    const accountOf = (note: string) =>
      accounts.find((a) => a.id === transactions.find((t) => t.note === note)!.accountId)!.name;
    expect(accounts).toHaveLength(2);
    expect(accountOf('phone')).toBe('GCash');
    expect(accountOf('desktop')).toBe('BPI');
  });
});

describe('settings', () => {
  const meta = (settings: object, dailyBudget?: string) => [
    { key: 'settings', value: settings },
    ...(dailyBudget ? [{ key: 'dailyBudget', value: dailyBudget }] : []),
  ];
  const valueOf = (v: VaultData, key: string) => v.meta.find((m) => m.key === key)?.value;

  test('are combined field by field, and a daily budget set or removed carries over', () => {
    const base = vault({}, meta({ theme: 'system', autoLockMinutes: 5 }, 'old'));
    const phone = vault({}, meta({ theme: 'dark', autoLockMinutes: 5 }));
    const desktop = vault({}, meta({ theme: 'system', autoLockMinutes: 10 }, 'old'));
    const merged = mergeVaults(base, phone, desktop);
    expect(valueOf(merged, 'settings')).toEqual({ theme: 'dark', autoLockMinutes: 10 });
    expect(valueOf(merged, 'dailyBudget')).toBeUndefined();
  });

  test('what belongs to one device stays its own', () => {
    const local = vault({}, [{ key: 'lastBackupAt', value: 1 }]);
    const remote = vault({}, [{ key: 'lastBackupAt', value: 2 }]);
    const merged = mergeVaults(vault(), local, remote);
    expect(valueOf(merged, 'lastBackupAt')).toBe(1);
    expect(sameVault(merged, remote)).toBe(true); // not a difference worth uploading
  });
});

test('300 random pairs of devices always end up the same, with nothing added lost', () => {
  let seed = 42;
  const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  let next = 1000;
  let clock = 1000;
  const start = vault({
    accounts: [wallet, { id: ID + 500, name: 'Bank', createdAt: 2 }],
    categories: [{ id: ID + 600, name: 'Food' }, { id: ID + 601, name: 'Fun' }],
    transactions: Array.from({ length: 12 }, (_, i) => tx(i + 1, { categoryId: ID + 600 + (i % 2) })),
  });

  for (let round = 0; round < 300; round++) {
    const added: number[] = [];
    const change = (from: VaultData): VaultData => {
      const { accounts, categories, transactions, ...rest } = structuredClone(from.tables);
      const pick = (rows: Row[]) => rows[random(rows.length)];
      for (let step = random(8); step > 0; step--) {
        const kind = random(5);
        if (kind <= 1 && accounts.length > 0) {
          const row = tx(next++, { accountId: pick(accounts).id, categoryId: categories[0]?.id ?? null });
          transactions.push(row);
          added.push(row.id);
        } else if (kind === 2 && transactions.length > 0) {
          Object.assign(pick(transactions), { note: `edit ${next++}`, updatedAt: clock++ });
        } else if (kind === 3 && transactions.length > 0) {
          const [gone] = transactions.splice(random(transactions.length), 1);
          if (added.includes(gone.id)) added.splice(added.indexOf(gone.id), 1);
        } else if (kind === 4 && categories.length > 0) {
          const [gone] = categories.splice(random(categories.length), 1);
          for (const t of transactions) {
            if (t.categoryId === gone.id) Object.assign(t, { categoryId: null, updatedAt: clock++ });
          }
        }
      }
      return { meta: [], tables: { accounts, categories, transactions, ...rest } };
    };

    const phone = change(start);
    const desktop = change(start);
    // The phone uploads first; the desktop merges that and uploads; the phone then merges back.
    const desktopAfter = mergeVaults(start, desktop, phone);
    const phoneAfter = mergeVaults(phone, phone, desktopAfter);

    expect(sameVault(phoneAfter, desktopAfter)).toBe(true);
    expect(ids(desktopAfter)).toEqual(expect.arrayContaining(added));
    const { accounts, categories, transactions } = desktopAfter.tables;
    expect(new Set(transactions.map((t) => t.id)).size).toBe(transactions.length);
    for (const t of transactions) {
      expect(accounts.some((a) => a.id === t.accountId)).toBe(true);
      expect(t.categoryId === null || categories.some((c) => c.id === t.categoryId)).toBe(true);
    }
  }
});
