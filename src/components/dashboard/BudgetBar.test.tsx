import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import BudgetBar from './BudgetBar';

function show(spent: number, cap: number) {
  render(
    <ul>
      <BudgetBar
        name="Transport" color="#155e75" spent={spent} cap={cap} remaining={cap - spent}
        over={spent > cap} symbol="₱"
      />
    </ul>,
  );
  return screen.getByRole('listitem');
}

test('well inside the cap, only says what is left', () => {
  expect(show(200000, 400000)).toHaveTextContent(/₱2,000\.00 left$/);
});

test('from 80% of the cap, says so in words, not just colour', () => {
  expect(show(320000, 400000)).toHaveTextContent('₱800.00 left · 80% used');
});

test('exactly at the cap is reached, not over', () => {
  expect(show(400000, 400000)).toHaveTextContent('₱0.00 left · cap reached');
});

test('over the cap keeps its own message', () => {
  const row = show(450000, 400000);
  expect(row).toHaveTextContent('Over by ₱500.00');
});

test('just short of the cap never rounds up to it', () => {
  expect(show(399900, 400000)).toHaveTextContent('₱1.00 left · 99% used');
});
