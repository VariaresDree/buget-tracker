import { expect, test } from 'vitest';
import { currencySymbol, mainSpending } from './currency';

test('symbols tell similar currencies apart, and codes keep their distance', () => {
  expect(currencySymbol('PHP')).toBe('₱');
  expect(currencySymbol('USD')).toBe('$');
  expect(currencySymbol('AUD')).toBe('A$');
  expect(currencySymbol('SGD')).toMatch(/^(S\$|SGD\u00a0)$/);
});

test('main spending leaves out accounts in another currency, but not unknown accounts', () => {
  const accounts = [{ id: 1, currency: null }, { id: 2, currency: 'USD' }, { id: 3, currency: 'PHP' }];
  const rows = [1, 2, 3, 99].map((accountId) => ({ accountId }));
  expect(mainSpending(rows, accounts, 'PHP').map((r) => r.accountId)).toEqual([1, 3, 99]);
});
