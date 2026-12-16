import { beforeEach, describe, expect, test } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { db } from '../db/db';
import { CATEGORY_ICONS } from '../components/categories/categoryIcons';
import { addCategory, listAccounts, listCategories } from '../db/repo';
import {
  STARTER_ACCOUNTS,
  STARTER_GROUPS,
  seedAccounts,
  seedCategories,
} from './presets';

const initialState = useAppStore.getState();

beforeEach(async () => {
  useAppStore.setState(initialState, true);
  await db.delete();
  await db.open();
  await useAppStore.getState().setupPassphrase('correct horse battery');
});

describe('seedAccounts', () => {
  test('inserts the selected accounts and refreshes the store cache', async () => {
    await seedAccounts(STARTER_ACCOUNTS);
    const accounts = await listAccounts();
    expect(accounts).toHaveLength(STARTER_ACCOUNTS.length);
    expect(accounts.every((a) => a.startingBalance === 0 && !a.archived)).toBe(true);
    expect(accounts.map((a) => a.type).sort()).toEqual(['bank', 'cash', 'credit', 'ewallet']);
    expect(useAppStore.getState().accounts).toHaveLength(STARTER_ACCOUNTS.length);
  });

  test('a subset seeds only the chosen rows; empty seeds nothing', async () => {
    await seedAccounts(STARTER_ACCOUNTS.slice(0, 2));
    expect(await listAccounts()).toHaveLength(2);
    await seedAccounts([]);
    expect(await listAccounts()).toHaveLength(2);
  });
});

describe('seedCategories', () => {
  const food = STARTER_GROUPS.find((g) => g.name === 'Food')!;

  test('the list has unique names per type, and every group has an icon', () => {
    const keys = STARTER_GROUPS.flatMap((g) => [g.name, ...g.items].map((n) => `${g.type}:${n}`));
    expect(new Set(keys).size).toBe(keys.length);
    expect(STARTER_GROUPS.every((g) => g.icon in CATEGORY_ICONS)).toBe(true);
  });

  test('adds a general category with the chosen specific ones inside it', async () => {
    expect(await seedCategories([{ group: food, items: ['Groceries', 'Eating out'] }])).toBe(3);
    const categories = await listCategories();
    const general = categories.find((c) => c.name === 'Food')!;
    expect(general).toMatchObject({ parentId: null, monthlyCap: null, icon: 'food' });
    expect(categories.filter((c) => c.parentId === general.id).map((c) => c.name)).toEqual([
      'Eating out',
      'Groceries',
    ]);
    expect(useAppStore.getState().categories).toHaveLength(3);
  });

  test('adding again reuses the group and never duplicates', async () => {
    const mine = await addCategory({
      name: 'food', type: 'expense', monthlyCap: 500000, color: '#123456',
    });
    await addCategory({ name: 'Groceries', type: 'expense', monthlyCap: null, color: '#123456' });

    expect(await seedCategories([{ group: food, items: ['Groceries', 'Eating out'] }])).toBe(1);
    expect(await seedCategories([{ group: food, items: ['Groceries', 'Eating out'] }])).toBe(0);

    const categories = await listCategories();
    expect(categories).toHaveLength(3);
    expect(categories.find((c) => c.name === 'Eating out')!.parentId).toBe(mine);
    // What was already there is left exactly as it was.
    expect(categories.find((c) => c.name === 'food')!.monthlyCap).toBe(500000);
    expect(categories.find((c) => c.name === 'Groceries')!.parentId).toBeNull();
  });
});
