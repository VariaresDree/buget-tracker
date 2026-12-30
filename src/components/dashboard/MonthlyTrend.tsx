import { useMemo } from 'react';
import type { Transaction } from '../../db/repo';
import { formatMonth, monthOf, todayISO } from '../../lib/dates';
import { formatCompact, formatMoney } from '../../lib/money';
import { monthlyTrend, type MonthlyTrend as Trend } from '../../lib/monthlyTrend';

interface Props {
  transactions: Transaction[];
  /** The month Home is showing. */
  month: string;
  symbol: string;
  onSelect: (month: string) => void;
  /** Open the whole year. */
  onYear: () => void;
}

const shortName = (month: string) =>
  new Date(`${month}-01T00:00`).toLocaleDateString(undefined, { month: 'short' });

function comparison({ from, amount, sameDays }: NonNullable<Trend['change']>, symbol: string) {
  const than = sameDays ? `by this day in ${formatMonth(from)}` : formatMonth(from);
  if (amount === 0) return `The same as ${than}`;
  return `${formatMoney(Math.abs(amount), symbol)} ${amount > 0 ? 'more' : 'less'} than ${than}`;
}

/** Is spending going up or down? One bar a month; tapping one opens it on Home. */
export default function MonthlyTrend({ transactions, month, symbol, onSelect, onYear }: Props) {
  const today = todayISO();
  const { months, change, average } = useMemo(
    () => monthlyTrend(transactions, month, today),
    [transactions, month, today],
  );
  if (months.length < 2) return null;

  // Headroom above the tallest bar for its label.
  const scale = Math.max(...months.map((m) => m.spent), 1) * 1.15;
  const spent = months.find((m) => m.month === month)?.spent ?? 0;
  const soFar = (m: string) => (m === monthOf(today) ? ' so far' : '');

  return (
    <section>
      <div className="tracker-head">
        <h3 className="section-title">Month by month</h3>
        <button type="button" className="text-btn" onClick={onYear}>
          Year in review
        </button>
      </div>
      <div className="chart-box tracker">
        <h4>{formatMonth(month)}</h4>
        <p className="tracker-amount">
          {formatMoney(spent, symbol)} <span className="muted">spent{soFar(month)}</span>
        </p>
        {change && <p className="muted">{comparison(change, symbol)}</p>}

        <div className="day-bars" role="group" aria-label="Months">
          {average !== null && (
            <span
              className="day-limit"
              // Same scale as the bars, which stand on top of the month names.
              style={{ bottom: `calc(var(--axis) + (100% - var(--axis)) * ${average / scale})` }}
            />
          )}
          {months.map((m) => (
            <button
              key={m.month}
              type="button"
              className="day-col"
              aria-pressed={m.month === month}
              aria-label={`${formatMonth(m.month)}: ${formatMoney(m.spent, symbol)} spent${soFar(m.month)}`}
              onClick={() => onSelect(m.month)}
            >
              <span className="day-plot">
                {m.spent > 0 && <span className="day-value">{formatCompact(m.spent)}</span>}
                <span
                  className={soFar(m.month) ? 'day-bar running' : 'day-bar'}
                  style={{ height: `${(m.spent / scale) * 100}%` }}
                />
              </span>
              <span className="day-name">{shortName(m.month)}</span>
            </button>
          ))}
        </div>

        {average !== null && (
          <p className="muted tracker-summary">
            <span className="limit-key" aria-hidden="true" /> Average{' '}
            {formatMoney(average, symbol)} a month
          </p>
        )}
      </div>
    </section>
  );
}
