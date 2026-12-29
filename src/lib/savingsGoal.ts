// How far an account is towards the balance being saved for. Pure (no crypto, no Dexie).

export interface GoalStatus {
  /** Whole percent, rounded down, so 100 means it is there. */
  percent: number;
  /** Minor units still to put in; 0 once reached. */
  left: number;
  reached: boolean;
  /** Its date has passed without reaching it. */
  overdue: boolean;
  /** To put in each month to make the date; null = no date, or under a month left. */
  aMonth: number | null;
}

/** Full months from one date to a later one. */
function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

export function goalStatus(
  balance: number,
  goal: number,
  by: string | null,
  today: string,
): GoalStatus {
  const left = Math.max(0, goal - balance);
  const reached = left === 0;
  const months = by === null || reached ? 0 : monthsBetween(today, by);
  return {
    percent: Math.max(0, Math.min(100, Math.floor((balance / goal) * 100))),
    left,
    reached,
    overdue: !reached && by !== null && by < today,
    aMonth: months >= 1 ? Math.ceil(left / months / 100) * 100 : null,
  };
}
