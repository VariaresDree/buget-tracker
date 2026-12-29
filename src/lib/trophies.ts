// Small achievements, worked out from what is already logged, so nothing about them
// is stored or synced. Pure (no crypto, no Dexie).

import type { Category, Transaction } from '../db/repo';
import { budgetRows, categorySpend, monthTotals } from './budgets';
import { rollUpSpend } from './categoryTree';
import { addDays, formatMonth, monthOf } from './dates';

export interface Trophy {
  id: 'week' | 'month' | 'budget' | 'savings';
  name: string;
  earned: boolean;
  /** When it was earned, or how far along it is. */
  progress: string;
}

/** The most days in a row among `dates`, in any order and with repeats. */
export function longestStreak(dates: Iterable<string>): number {
  const days = new Set(dates);
  let longest = 0;
  for (const day of days) {
    if (days.has(addDays(day, -1))) continue; // only count from where a run starts
    let length = 1;
    while (days.has(addDays(day, length))) length++;
    longest = Math.max(longest, length);
  }
  return longest;
}

/** `history` is everything logged; `spending` only what is in the main currency. */
export function trophies(
  history: Transaction[],
  spending: Transaction[],
  categories: Category[],
  today: string,
): Trophy[] {
  const logged = new Set(history.filter((t) => !t.automatic && t.date <= today).map((t) => t.date));
  const longest = longestStreak(logged);
  let current = 0;
  // Nothing logged yet today doesn't break it: the day isn't over.
  for (let day = logged.has(today) ? today : addDays(today, -1); logged.has(day); ) {
    current++;
    day = addDays(day, -1);
  }
  const streak = (days: number) => ({
    earned: longest >= days,
    progress: longest >= days ? `Longest: ${longest} days` : `${current} of ${days} days`,
  });

  const finished = [...new Set(spending.map((t) => monthOf(t.date)))]
    .filter((month) => month < monthOf(today))
    .sort();
  const last = finished.at(-1);

  const active = categories.filter((c) => !c.archived);
  const spend = last ? categorySpend(spending, last) : new Map<number | null, number>();
  const budgets = budgetRows(active, new Map([...spend, ...rollUpSpend(categories, spend)])).filter(
    (row) => row.cap !== null,
  );
  const over = budgets.filter((row) => row.over).length;

  const saved = finished
    .filter((month) => {
      const { income, expense } = monthTotals(spending, month);
      return income > expense;
    })
    .at(-1);

  return [
    { id: 'week', name: '7-day logging streak', ...streak(7) },
    { id: 'month', name: '30-day logging streak', ...streak(30) },
    {
      id: 'budget',
      name: 'Under-budget month',
      earned: last !== undefined && budgets.length > 0 && over === 0,
      progress:
        budgets.length === 0
          ? 'Set budgets to start'
          : last === undefined
            ? 'Finish a month'
            : over > 0
              ? `${over} over in ${formatMonth(last)}`
              : formatMonth(last),
    },
    {
      id: 'savings',
      name: 'First savings milestone',
      earned: saved !== undefined,
      progress: saved ? formatMonth(saved) : 'Finish a month with more in than out',
    },
  ];
}
