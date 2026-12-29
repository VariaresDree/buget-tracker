import { describe, expect, test } from 'vitest';
import type { Category, Transaction } from '../db/repo';
import { addDays } from './dates';
import { longestStreak, trophies } from './trophies';

const TODAY = '2026-12-15';
let id = 0;
const tx = (date: string, amount: number, more: Partial<Transaction> = {}) =>
  ({
    id: ++id, date, amount, categoryId: null, transferGroupId: null, automatic: false, ...more,
  }) as Transaction;
const daysInARow = (n: number, last: string) =>
  Array.from({ length: n }, (_, i) => tx(addDays(last, -i), -100));
const food = (monthlyCap: number | null) =>
  ({ id: 1, name: 'Food', type: 'expense', parentId: null, archived: false, monthlyCap }) as Category;
const get = (key: string, history: Transaction[], categories: Category[] = []) =>
  trophies(history, history, categories, TODAY).find((t) => t.id === key)!;

describe('logging streaks', () => {
  test('seven days in a row earns it, and a later gap does not take it back', () => {
    const history = daysInARow(7, '2026-11-20');
    expect(get('week', history).earned).toBe(true);
    expect(get('month', history).earned).toBe(false);
    expect(get('month', daysInARow(30, TODAY)).earned).toBe(true);
  });

  test('says how far along the current one is; not logging yet today keeps it going', () => {
    expect(get('week', daysInARow(6, TODAY))).toMatchObject({ earned: false, progress: '6 of 7 days' });
    expect(get('week', daysInARow(3, addDays(TODAY, -1))).progress).toBe('3 of 7 days');
    expect(get('week', daysInARow(3, addDays(TODAY, -2))).progress).toBe('0 of 7 days');
  });

  test('counts days, not entries, across the end of a month', () => {
    expect(longestStreak(['2026-12-01', '2026-11-30', '2026-11-30', '2026-11-28'])).toBe(2);
    expect(longestStreak([])).toBe(0);
  });

  test('imported, recurring and future entries were not logged that day', () => {
    const imported = daysInARow(7, TODAY).map((t) => ({ ...t, automatic: true }));
    expect(get('week', imported).earned).toBe(false);
    expect(get('week', daysInARow(7, addDays(TODAY, 7))).earned).toBe(false);
  });
});

describe('under-budget month', () => {
  const spent = (amount: number) => [tx('2026-11-10', -amount, { categoryId: 1 })];

  test('last month stayed within every budget', () => {
    expect(get('budget', spent(5000), [food(5000)])).toMatchObject({
      earned: true, progress: 'November 2026',
    });
  });

  test('one budget over is enough to miss it', () => {
    expect(get('budget', spent(5001), [food(5000)])).toMatchObject({
      earned: false, progress: '1 over in November 2026',
    });
  });

  test('needs budgets, and a finished month with something logged', () => {
    expect(get('budget', spent(1), [food(null)])).toMatchObject({
      earned: false, progress: 'Set budgets to start',
    });
    expect(get('budget', [tx('2026-12-02', -1, { categoryId: 1 })], [food(5000)])).toMatchObject({
      earned: false, progress: 'Finish a month',
    });
  });
});

describe('savings milestone', () => {
  test('a finished month that took in more than went out', () => {
    expect(get('savings', [tx('2026-10-01', 900), tx('2026-10-05', -800)])).toMatchObject({
      earned: true, progress: 'October 2026',
    });
    expect(get('savings', [tx('2026-10-01', 800), tx('2026-10-05', -800)]).earned).toBe(false);
  });

  test('this month can still change, and moving money between accounts is not income', () => {
    expect(get('savings', [tx('2026-12-01', 900)]).earned).toBe(false);
    expect(get('savings', [tx('2026-10-01', 900, { transferGroupId: 'a' })]).earned).toBe(false);
  });
});
