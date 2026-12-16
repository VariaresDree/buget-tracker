import { describe, expect, test } from 'vitest';
import { groupCategories, rollUpSpend } from './categoryTree';

const cat = (id: number, parentId: number | null = null) => ({ id, parentId });
const cats = [cat(1), cat(2, 1), cat(3, 1), cat(4)];

describe('groupCategories', () => {
  test('puts specific categories inside their general one, keeping order', () => {
    expect(groupCategories(cats)).toEqual([
      { category: cats[0], children: [cats[1], cats[2]] },
      { category: cats[3], children: [] },
    ]);
  });

  test('a category whose parent is not in the list stands on its own', () => {
    expect(groupCategories([cat(2, 1)])).toEqual([{ category: cat(2, 1), children: [] }]);
  });
});

describe('rollUpSpend', () => {
  test('adds specific spending to its general category, counting it once', () => {
    const rolled = rollUpSpend(cats, new Map([[1, 100], [2, 2900], [3, 1300], [4, 50]]));
    expect(rolled).toEqual(new Map([[1, 4300], [4, 50]]));
  });

  test('spending on a category that no longer exists counts as uncategorized', () => {
    const rolled = rollUpSpend(cats, new Map<number | null, number>([[99, 700], [null, 300]]));
    expect(rolled).toEqual(new Map([[null, 1000]]));
  });
});
