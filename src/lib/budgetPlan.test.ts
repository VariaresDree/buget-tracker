import { describe, expect, test } from 'vitest';
import type { Category } from '../db/repo';
import { addDays } from './dates';
import { budgetPlan, roundUpCap } from './budgetPlan';

const TODAY = '2026-12-29';
const category = (id: number, name: string, over: Partial<Category> = {}): Category => ({
  id, name, type: 'expense', monthlyCap: null, color: '#fff', archived: false, parentId: null,
  icon: null, ...over,
});
const spent = (daysAgo: number, amount: number, categoryId: number | null = 1) => ({
  date: addDays(TODAY, -daysAgo), amount: -amount, categoryId, transferGroupId: null,
});
const food = category(1, 'Food');
const groceries = category(2, 'Groceries', { parentId: 1 });
const rent = category(3, 'Rent');

describe('budgetPlan', () => {
  test('goes by the usual month, however far back the history starts', () => {
    // 40 days of history at 100.00 a day: about 3,044 a month, not 4,000.
    const history = Array.from({ length: 40 }, (_, i) => spent(i, 10000));
    const [row] = budgetPlan([food], history, TODAY);
    expect(row.usual).toBeGreaterThan(300000);
    expect(row.usual).toBeLessThan(309000);
    expect(row.suggested).toBe(310000);
  });

  test('looks at the last 90 days only', () => {
    const history = [spent(400, 99_000_000), ...Array.from({ length: 90 }, (_, i) => spent(i, 10000))];
    expect(budgetPlan([food], history, TODAY)[0].usual).toBeLessThan(309000);
  });

  test('a bill paid once a month is budgeted in full, not spread over the days', () => {
    const start = spent(44, 100, 1); // where the history begins
    const once = [start, spent(9, 420000, 3)];
    const twice = [start, spent(40, 400000, 3), spent(9, 440000, 3)];
    const quarter = [spent(89, 100, 1), ...[70, 40, 10].map((d) => spent(d, 420000, 3))];
    const planFor = (history: ReturnType<typeof spent>[]) =>
      budgetPlan([food, rent], history, TODAY).find((r) => r.category === rent);
    expect(planFor(once)).toMatchObject({ usual: 420000, suggested: 420000 });
    expect(planFor(twice)).toMatchObject({ usual: 420000 });
    expect(planFor(quarter)).toMatchObject({ usual: 420000 });
  });

  test('one big purchase in three months is not taken for a monthly one', () => {
    const history = [spent(89, 100, 1), spent(30, 2_000_000, 3)];
    const row = budgetPlan([food, rent], history, TODAY).find((r) => r.category === rent)!;
    expect(row.usual).toBeLessThan(700_000);
  });

  test('suggests nothing from less than four weeks', () => {
    const [row] = budgetPlan([food], [spent(0, 50000), spent(20, 50000)], TODAY);
    expect(row).toMatchObject({ usual: null, suggested: null });
  });

  test('a general category covers what is inside it; most spent on comes first', () => {
    const history = [spent(29, 1000, 1), spent(5, 50000, 2), spent(3, 900000, 3)];
    const plan = budgetPlan([food, groceries, rent], history, TODAY);
    expect(plan.map((r) => r.category.name)).toEqual(['Rent', 'Food']);
    expect(plan[1].usual).toBeGreaterThan(50000);
  });

  test('also lists what already has a cap, spent on or not, specific ones included', () => {
    const plan = budgetPlan(
      [food, { ...groceries, monthlyCap: 500 }, { ...rent, monthlyCap: 900 }], [], TODAY,
    );
    expect(plan.map((r) => r.category.name)).toEqual(['Groceries', 'Rent']);
  });

  test('leaves out income, transfers, archived and uncategorized', () => {
    const history = [
      spent(20, 5000, 4), spent(20, 5000, 5), spent(20, 5000, null),
      { ...spent(20, 5000), transferGroupId: 'g' },
    ];
    const others = [category(4, 'Salary', { type: 'income' }), category(5, 'Old', { archived: true })];
    expect(budgetPlan([food, ...others], history, TODAY)).toEqual([]);
  });
});

test.each([[693800, 700000], [34200, 35000], [4500, 5000], [1234500, 1300000], [700000, 700000], [1, 1000]])(
  'rounds %i up to %i', (minor, rounded) => expect(roundUpCap(minor)).toBe(rounded),
);
