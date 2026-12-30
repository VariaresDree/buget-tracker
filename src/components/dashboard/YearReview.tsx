import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Category, Transaction } from '../../db/repo';
import { categorySpend, monthTotals } from '../../lib/budgets';
import { rollUpSpend } from '../../lib/categoryTree';
import { pieData } from '../../lib/charts';
import { addMonths, formatDay, formatMonth, monthOf, todayISO } from '../../lib/dates';
import { formatCompact, formatMoney } from '../../lib/money';
import CategoryAvatar from '../categories/CategoryAvatar';
import FormHeader from '../common/FormHeader';
import SpendingPie from './SpendingPie';
import TotalTiles from './TotalTiles';

interface Props {
  /** In the main currency only, like the rest of Home's charts. */
  transactions: Transaction[];
  categories: Category[];
  /** The month Home is showing. */
  month: string;
  symbol: string;
  /** The main currency's code, when there are accounts in others. */
  onlyMain: string | null;
  onMonth: (month: string) => void;
  onDone: () => void;
}

const BIGGEST = 3;

const initial = (month: string) =>
  new Date(`${month}-01T00:00`).toLocaleDateString(undefined, { month: 'narrow' });

/** A whole year at once: totals, each month, where it went and the biggest expenses. */
export default function YearReview({
  transactions, categories, month, symbol, onlyMain, onMonth, onDone,
}: Props) {
  const today = todayISO();
  const first = useMemo(
    () => transactions.reduce((min, t) => (t.date < min ? t.date : min), todayISO()),
    [transactions],
  );
  const firstYear = first.slice(0, 4);
  const thisYear = today.slice(0, 4);
  // In January the year worth looking back on is the one before, if it has entries.
  const [year, setYear] = useState(
    () => [firstYear, addMonths(month, -1).slice(0, 4), thisYear].sort()[1],
  );
  const step = (by: number) => setYear(String(Number(year) + by));

  const { income, expense } = useMemo(() => monthTotals(transactions, year), [transactions, year]);
  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => addMonths(`${year}-01`, i)).map((m) => ({
        month: m,
        spent: monthTotals(transactions, m).expense,
      })),
    [transactions, year],
  );
  const slices = useMemo(
    () => pieData(categories, rollUpSpend(categories, categorySpend(transactions, year))),
    [categories, transactions, year],
  );
  const biggest = useMemo(
    () =>
      transactions
        .filter((t) => t.amount < 0 && t.transferGroupId === null && t.date.startsWith(year))
        .sort((a, b) => a.amount - b.amount)
        .slice(0, BIGGEST),
    [transactions, year],
  );
  const highest = Math.max(...months.map((m) => m.spent));
  // Headroom above the tallest bar for its label.
  const scale = Math.max(highest, 1) * 1.15;

  return (
    <section className="year-review">
      <FormHeader title="Year in review" onBack={onDone} />
      <div className="month-nav tracker-nav">
        <button
          type="button"
          className="icon-btn"
          aria-label="Previous year"
          disabled={year <= firstYear}
          onClick={() => step(-1)}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <span className="month-label" aria-live="polite">{year}</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="Next year"
          disabled={year >= thisYear}
          onClick={() => step(1)}
        >
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>

      {income === 0 && expense === 0 ? (
        <p className="placeholder">Nothing logged in {year} yet.</p>
      ) : (
        <>
          <div role="group" aria-label={`Totals for ${year}`}>
            <TotalTiles income={income} expense={expense} symbol={symbol} />
          </div>
          {income > 0 && (
            <p>
              {expense <= income
                ? `You kept ${Math.floor(((income - expense) / income) * 100)}% of your income.`
                : `You spent ${formatMoney(expense - income, symbol)} more than your income.`}
            </p>
          )}
          {year === firstYear && first >= `${year}-02` && (
            <p className="muted">Your entries start in {formatMonth(monthOf(first))}.</p>
          )}
          {onlyMain && <p className="muted">This counts {onlyMain} only.</p>}
        </>
      )}

      {expense > 0 && (
        <div className="dashboard-charts">
          <div>
            <h3 className="section-title">Spent each month</h3>
            <div className="chart-box tracker">
              <div className="day-bars month" role="group" aria-label={`Months of ${year}`}>
                {months.map((m) => (
                  <button
                    key={m.month}
                    type="button"
                    className="day-col"
                    aria-label={`${formatMonth(m.month)}: ${formatMoney(m.spent, symbol)} spent${m.spent === highest ? ', the highest' : ''}`}
                    onClick={() => onMonth(m.month)}
                  >
                    <span className="day-plot">
                      {/* The columns are too narrow for every amount. */}
                      {m.spent === highest && (
                        <span className="day-value">{formatCompact(m.spent)}</span>
                      )}
                      <span
                        className={m.month === monthOf(today) ? 'day-bar running' : 'day-bar'}
                        style={{ height: `${(m.spent / scale) * 100}%` }}
                      />
                    </span>
                    <span className="day-name">{initial(m.month)}</span>
                  </button>
                ))}
              </div>
              <p className="muted tracker-summary">Choose a month to open it on Home.</p>
            </div>

            <h3 className="section-title">Biggest expenses</h3>
            <div className="chart-box">
              <ul className="day-rows" aria-label="Biggest expenses">
                {biggest.map((t) => {
                  const category = categories.find((c) => c.id === t.categoryId);
                  return (
                    <li key={t.id}>
                      <CategoryAvatar category={category} categories={categories} />
                      <span className="row-main">
                        <strong>{category?.name ?? 'Uncategorized'}</strong>
                        <span className="muted">
                          {[formatDay(t.date), t.note].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="amount">{formatMoney(-t.amount, symbol)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <div>
            <h3 className="section-title">Spending by category</h3>
            <SpendingPie slices={slices} symbol={symbol} />
          </div>
        </div>
      )}
    </section>
  );
}
