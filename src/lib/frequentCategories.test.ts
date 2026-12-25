import { expect, test } from 'vitest';
import type { Category } from '../db/repo';
import { frequentCategories } from './frequentCategories';

const category = (id: number, name: string, over: Partial<Category> = {}): Category => ({
  id, name, type: 'expense', monthlyCap: null, color: '#fff', archived: false, parentId: null,
  icon: null, ...over,
});
const food = category(1, 'Food');
const transport = category(2, 'Transport');
const bills = category(3, 'Bills');
const coffee = category(4, 'Coffee', { parentId: 1 });
const salary = category(5, 'Salary', { type: 'income' });
const all = [bills, coffee, food, salary, transport]; // by name, as the app lists them

const names = (used: number[], max?: number) =>
  frequentCategories(used.map((categoryId) => ({ categoryId })), all, 'expense', max).map((c) => c.name);

test('before anything is used: the general ones, in the order they were made', () => {
  expect(names([], 3)).toEqual(['Food', 'Transport', 'Bills']);
});

test('used ones come first, specific or not', () => {
  expect(names([4, 4, 3], 3)).toEqual(['Coffee', 'Bills', 'Food']);
});
