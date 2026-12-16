// Per-day money in and out (no crypto, no Dexie).

export interface DayTotal {
  date: string;
  spent: number; // both positive minor units
  received: number;
}

/** One entry per date in `dates`, in that order; transfers are neither. */
export function dailyTotals(
  transactions: { date: string; amount: number; transferGroupId: string | null }[],
  dates: string[],
): DayTotal[] {
  const byDate = new Map(dates.map((date) => [date, { date, spent: 0, received: 0 }]));
  for (const tx of transactions) {
    const day = byDate.get(tx.date);
    if (!day || tx.transferGroupId !== null) continue;
    if (tx.amount < 0) day.spent -= tx.amount;
    else day.received += tx.amount;
  }
  return [...byDate.values()];
}
