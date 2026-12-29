import { describe, expect, test } from 'vitest';
import { goalStatus } from './savingsGoal';

const TODAY = '2026-12-29';
const status = (balance: number, by: string | null = null, goal = 5000000) =>
  goalStatus(balance, goal, by, TODAY);

describe('how far along', () => {
  test('says what is saved and what is left', () => {
    expect(status(1200000)).toEqual({
      percent: 24, left: 3800000, reached: false, overdue: false, aMonth: null,
    });
  });

  test('never shows 100% until it is really there', () => {
    expect(status(4999999)).toMatchObject({ percent: 99, reached: false, left: 1 });
    expect(status(5000000)).toMatchObject({ percent: 100, reached: true, left: 0 });
    expect(status(6000000)).toMatchObject({ percent: 100, reached: true, left: 0 });
  });

  test('an overdrawn account is at 0%, with the overdraft still to make up', () => {
    expect(status(-100000)).toMatchObject({ percent: 0, left: 5100000 });
  });
});

describe('what to put in each month', () => {
  test('shares what is left over the whole months remaining, rounded up', () => {
    // 38,000 over 6 months is 6,333.33
    expect(status(1200000, '2027-06-30').aMonth).toBe(633400);
    expect(status(1200000, '2027-12-29').aMonth).toBe(316700); // 12 months to the day
    expect(status(1200000, '2027-12-28').aMonth).toBe(345500); // a day short: 11
  });

  test('says nothing with under a month left, once reached, or with no date', () => {
    expect(status(1200000, '2027-01-28').aMonth).toBeNull();
    expect(status(5000000, '2027-06-30').aMonth).toBeNull();
    expect(status(1200000).aMonth).toBeNull();
  });

  test('is overdue only after the day itself, and not once reached', () => {
    expect(status(1200000, TODAY).overdue).toBe(false);
    expect(status(1200000, '2026-12-28')).toMatchObject({ overdue: true, aMonth: null });
    expect(status(5000000, '2026-12-28').overdue).toBe(false);
  });
});
