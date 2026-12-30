// Spending month by month, and how one compares with the month before.
// Pure (no crypto, no Dexie).

import { addMonths, monthOf } from './dates';

const MONTHS = 6;

interface TxLike {
  date: string;
  amount: number;
  transferGroupId: string | null;
}

export interface MonthlyTrend {
  /** Oldest first; positive minor units. */
  months: { month: string; spent: number }[];
  /** The chosen month's spending less the one before's; null = nothing fair to compare. */
  change: {
    from: string;
    amount: number;
    /** The chosen month is still running, so only the same days of `from` count. */
    sameDays: boolean;
  } | null;
  /** Of the finished months shown; null with fewer than two. */
  average: number | null;
}

export function monthlyTrend(
  transactions: TxLike[],
  selected: string,
  today: string,
): MonthlyTrend {
  const thisMonth = monthOf(today);
  const first = transactions.reduce((min, t) => (t.date < min ? t.date : min), '9999');
  const spentIn = (month: string, throughDay = '31') =>
    transactions.reduce(
      (sum, t) =>
        t.amount < 0 &&
        t.transferGroupId === null &&
        monthOf(t.date) === month &&
        t.date.slice(8) <= throughDay
          ? sum - t.amount
          : sum,
      0,
    );
  // Logging that began partway through a month makes it look cheaper than it was.
  const isWhole = (month: string) => first <= `${month}-01`;

  // Choosing one of the latest months must not shift the bars under the finger.
  const isRecent = selected <= thisMonth && selected > addMonths(thisMonth, -MONTHS);
  const end = isRecent ? thisMonth : selected;
  const months = Array.from({ length: MONTHS }, (_, i) => addMonths(end, i + 1 - MONTHS))
    .filter((month) => month >= monthOf(first))
    .map((month) => ({ month, spent: spentIn(month) }));

  const from = addMonths(selected, -1);
  const sameDays = selected === thisMonth;
  const through = sameDays ? today.slice(8) : undefined;
  const change =
    selected <= thisMonth && isWhole(from)
      ? { from, amount: spentIn(selected, through) - spentIn(from, through), sameDays }
      : null;

  const finished = months.filter(({ month }) => month < thisMonth && isWhole(month));
  const average =
    finished.length < 2
      ? null
      : Math.round(finished.reduce((sum, { spent }) => sum + spent, 0) / finished.length);

  return { months, change, average };
}
