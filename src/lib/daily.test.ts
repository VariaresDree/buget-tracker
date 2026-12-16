import { expect, test } from 'vitest';
import { dailyTotals } from './daily';

const tx = (date: string, amount: number, transferGroupId: string | null = null) => ({
  date, amount, transferGroupId,
});

test('totals each requested day, spending and income apart, without transfers', () => {
  const totals = dailyTotals(
    [
      tx('2026-12-14', -10000),
      tx('2026-12-14', -2550),
      tx('2026-12-14', 500000),
      tx('2026-12-15', -90000, 'g1'), // transfer leg
      tx('2026-12-16', -100), // not asked for
    ],
    ['2026-12-14', '2026-12-15'],
  );
  expect(totals).toEqual([
    { date: '2026-12-14', spent: 12550, received: 500000 },
    { date: '2026-12-15', spent: 0, received: 0 },
  ]);
});
