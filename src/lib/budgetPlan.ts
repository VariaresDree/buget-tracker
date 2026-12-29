// What to budget for each category, going by what is usually spent on it.
// Pure (no crypto, no Dexie).

import type { Category, Transaction } from '../db/repo';
import { groupCategories, rollUpSpend } from './categoryTree';
import { addDays } from './dates';

type Spending = Pick<Transaction, 'date' | 'amount' | 'categoryId' | 'transferGroupId'>;

export interface PlanRow {
  category: Category;
  /** Usual spending a month, in minor units; null = too little history to say. */
  usual: number | null;
  suggested: number | null;
}

const LOOK_BACK_DAYS = 90;
const LEAST_DAYS = 28;
const DAYS_A_MONTH = 365.25 / 12;

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/**
 * What `total` in `times` payments over `days` comes to a month. Something paid about
 * once a month counts in full: spread over the days, a bill seen once in six weeks
 * would come out lower than the bill itself.
 */
function aMonth(total: number, times: number, days: number): number {
  const months = days / DAYS_A_MONTH;
  const monthly = times > 0.6 * months && times < 1.5 * months;
  return Math.round(total / (monthly ? times : months));
}

/** Up to two leading digits: 6,938 -> 7,000. Never finer than tens. */
export function roundUpCap(minor: number): number {
  const amount = minor / 100;
  const step = 10 ** Math.max(1, Math.floor(Math.log10(amount)) - 1);
  return Math.ceil(amount / step) * step * 100;
}

/**
 * The categories worth a budget: general ones with recent spending, everything inside
 * them included, and any that has one already. Most spent on first.
 */
export function budgetPlan(categories: Category[], history: Spending[], today: string): PlanRow[] {
  const expenses = categories.filter((c) => c.type === 'expense' && !c.archived);
  const lookBack = addDays(today, 1 - LOOK_BACK_DAYS);
  const firstEver = history.reduce((first, t) => (t.date < first ? t.date : first), today);
  const start = firstEver > lookBack ? firstEver : lookBack;
  const days = daysBetween(start, today) + 1;

  const spend = new Map<number | null, number>();
  const count = new Map<number | null, number>();
  for (const t of history) {
    if (t.amount >= 0 || t.transferGroupId !== null || t.date < start || t.date > today) continue;
    spend.set(t.categoryId, (spend.get(t.categoryId) ?? 0) - t.amount);
    count.set(t.categoryId, (count.get(t.categoryId) ?? 0) + 1);
  }
  const [rolled, rolledCount] = [rollUpSpend(expenses, spend), rollUpSpend(expenses, count)];
  const general = new Set(groupCategories(expenses).map((g) => g.category.id));

  return expenses
    .map((category) => {
      const [sums, counts] = general.has(category.id) ? [rolled, rolledCount] : [spend, count];
      const total = sums.get(category.id) ?? 0;
      const usual =
        total > 0 && days >= LEAST_DAYS ? aMonth(total, counts.get(category.id)!, days) : null;
      return { category, total, usual, suggested: usual && roundUpCap(usual) };
    })
    .filter(
      ({ category, total }) =>
        category.monthlyCap !== null || (total > 0 && general.has(category.id)),
    )
    .sort((a, b) => b.total - a.total)
    .map(({ category, usual, suggested }) => ({ category, usual, suggested }));
}
