import { describe, expect, test } from 'vitest';
import {
  OTHER_COLOR,
  pieData,
  UNCATEGORIZED_COLOR,
} from './charts';

const cat = (id: number, name: string, color: string) => ({ id, name, color });

describe('pieData', () => {
  test('maps categories to named slices sorted by value desc', () => {
    const slices = pieData(
      [cat(1, 'Food', '#3987e5'), cat(2, 'Transport', '#199e70')],
      new Map([
        [1, 1500],
        [2, 4000],
      ]),
    );
    expect(slices).toEqual([
      { name: 'Transport', value: 4000, color: '#199e70' },
      { name: 'Food', value: 1500, color: '#3987e5' },
    ]);
  });

  test('labels null-key spend as Uncategorized', () => {
    const slices = pieData([], new Map([[null, 700]]));
    expect(slices).toEqual([
      { name: 'Uncategorized', value: 700, color: UNCATEGORIZED_COLOR },
    ]);
  });

  test('folds slices beyond the limit into Other', () => {
    const categories = [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
      cat(i, `Cat${i}`, `#00000${i}`),
    );
    const spend = new Map<number | null, number>(
      categories.map((c) => [c.id, c.id * 100]),
    );
    const slices = pieData(categories, spend, { maxSlices: 6 });
    expect(slices).toHaveLength(6);
    // Top 5 by value are Cat8..Cat4; Cat3+Cat2+Cat1 fold into Other (600).
    expect(slices[0]).toMatchObject({ name: 'Cat8', value: 800 });
    expect(slices[4]).toMatchObject({ name: 'Cat4', value: 400 });
    expect(slices[5]).toEqual({ name: 'Other', value: 600, color: OTHER_COLOR });
  });

  test('returns empty for no spend', () => {
    expect(pieData([cat(1, 'Food', '#3987e5')], new Map())).toEqual([]);
  });
});
