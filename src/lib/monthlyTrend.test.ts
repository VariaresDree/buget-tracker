import { describe, expect, test } from 'vitest';
import { monthlyTrend } from './monthlyTrend';

const TODAY = '2026-12-10';
const tx = (date: string, amount: number, transferGroupId: string | null = null) => ({
  date, amount, categoryId: null, transferGroupId,
});
const trend = (rows: ReturnType<typeof tx>[], selected = '2026-12') =>
  monthlyTrend(rows, selected, TODAY);

describe('which months', () => {
  const long = [tx('2026-01-05', -100), tx('2026-12-01', -500)];

  test('the last six, oldest first, months with nothing spent included', () => {
    expect(trend(long).months).toEqual([
      { month: '2026-07', spent: 0 }, { month: '2026-08', spent: 0 },
      { month: '2026-09', spent: 0 }, { month: '2026-10', spent: 0 },
      { month: '2026-11', spent: 0 }, { month: '2026-12', spent: 500 },
    ]);
  });

  test('stay put when an earlier one of them is chosen, and move for one outside', () => {
    expect(trend(long, '2026-08').months.at(-1)!.month).toBe('2026-12');
    expect(trend(long, '2026-05').months.map((m) => m.month)).toEqual([
      '2026-01', '2026-02', '2026-03', '2026-04', '2026-05',
    ]);
    expect(trend(long, '2027-01').months.at(-1)!.month).toBe('2027-01');
  });

  test('none from before the first entry', () => {
    expect(trend([tx('2026-11-20', -100)]).months.map((m) => m.month)).toEqual(['2026-11', '2026-12']);
    expect(trend([]).months).toEqual([]);
  });

  test('income and moving money between accounts are not spending', () => {
    const rows = [tx('2026-12-01', 900), tx('2026-12-02', -300, 'a'), tx('2026-12-03', -40)];
    expect(trend(rows).months).toEqual([{ month: '2026-12', spent: 40 }]);
  });
});

describe('compared with the month before', () => {
  const rows = [
    tx('2026-09-28', -1), // so October and November are whole
    tx('2026-10-15', -400),
    tx('2026-11-03', -200), tx('2026-11-10', -100), tx('2026-11-11', -5000),
    tx('2026-12-02', -450),
  ];

  test('the month still running is held against the same days, not the whole month', () => {
    expect(trend(rows).change).toEqual({ from: '2026-11', amount: 150, sameDays: true });
  });

  test('a finished one is held against all of the one before', () => {
    expect(trend(rows, '2026-11').change).toEqual({
      from: '2026-10', amount: 4900, sameDays: false,
    });
  });

  test('something dated later this month is not counted yet', () => {
    expect(trend([...rows, tx('2026-12-25', -9999)]).change!.amount).toBe(150);
  });

  test('says nothing against a month only partly logged, or for one that has not begun', () => {
    expect(trend(rows, '2026-10').change).toBeNull(); // September began on the 28th
    expect(trend([tx('2026-11-01', -100), tx('2026-12-01', -50)]).change!.amount).toBe(-50);
    expect(trend(rows, '2027-01').change).toBeNull();
  });
});

test('the average is of finished months logged from start to end, two at least', () => {
  const rows = [
    tx('2026-09-28', -7777), tx('2026-10-15', -400), tx('2026-11-03', -200), tx('2026-12-02', -9000),
  ];
  expect(trend(rows).average).toBe(300);
  expect(trend(rows.slice(1)).average).toBeNull();
});
