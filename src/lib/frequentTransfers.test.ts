import { expect, test } from 'vitest';
import { frequentTransfers } from './frequentTransfers';

const accounts = [{ id: 1 }, { id: 2 }, { id: 3 }];
let group = 0;
/** Newest first, as the store holds them; the two sides are not always in order. */
const transfer = (from: number, to: number) => {
  const transferGroupId = `g${group++}`;
  const sides = [
    { accountId: from, amount: -500, transferGroupId },
    { accountId: to, amount: 500, transferGroupId },
  ];
  return group % 2 ? sides : sides.reverse();
};

test('most used routes first, each direction its own', () => {
  const history = [transfer(1, 2), transfer(3, 1), transfer(2, 1), transfer(3, 1)].flat();
  expect(frequentTransfers(history, accounts)).toEqual([
    { fromId: 3, toId: 1 }, { fromId: 1, toId: 2 }, { fromId: 2, toId: 1 },
  ]);
});

test('leaves out closed accounts, plain transactions and half a transfer', () => {
  const history = [
    ...transfer(9, 1),
    { accountId: 1, amount: -5, transferGroupId: null },
    transfer(1, 2)[0],
  ];
  expect(frequentTransfers(history, accounts)).toEqual([]);
});
