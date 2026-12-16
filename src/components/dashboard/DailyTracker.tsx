import { useMemo, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { setDailyBudget, type Category, type Transaction } from '../../db/repo';
import { useBusy } from '../../hooks/useBusy';
import { dailyTotals } from '../../lib/daily';
import { addDays, formatDay, monthDates, monthOf, todayISO, weekDates } from '../../lib/dates';
import { formatCompact, formatMoney, parseAmountInput } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import CategoryAvatar from '../categories/CategoryAvatar';
import FieldError, { useFieldError } from '../common/FieldError';

interface Props {
  transactions: Transaction[];
  categories: Category[];
  month: string;
  symbol: string;
}

/** The day to open a month on: today, or the last day of another month. */
function defaultDay(month: string): string {
  const today = todayISO();
  return month === monthOf(today) ? today : monthDates(month).at(-1)!;
}

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00`).toLocaleDateString(undefined, options);

/** Spending (or income) per day as bars, against one daily budget. */
export default function DailyTracker({ transactions, categories, month, symbol }: Props) {
  const budget = useAppStore((s) => s.dailyBudget);
  const [view, setView] = useState<'week' | 'month'>('week');
  const [kind, setKind] = useState<'spent' | 'received'>('spent');
  const [selected, setSelected] = useState(() => defaultDay(month));
  const [editing, setEditing] = useState(false);

  // Following the month chosen at the top of Home.
  const [shownMonth, setShownMonth] = useState(month);
  if (shownMonth !== month) {
    setShownMonth(month);
    setSelected(defaultDay(month));
  }

  const today = todayISO();
  const days = useMemo(
    () => dailyTotals(transactions, view === 'week' ? weekDates(selected) : monthDates(month)),
    [transactions, view, selected, month],
  );
  const limit = kind === 'spent' ? budget : null;
  const isOver = (amount: number) => limit !== null && amount > limit;

  const highest = Math.max(...days.map((d) => d[kind]));
  // Headroom above the tallest bar for its label.
  const scale = Math.max(highest, limit ?? 0, 1) * 1.15;
  const total = days.reduce((sum, d) => sum + d[kind], 0);
  const elapsed = days.filter((d) => d.date <= today).length;
  const overCount = days.filter((d) => isOver(d[kind])).length;

  const amount = days.find((d) => d.date === selected)?.[kind] ?? 0;
  const rows = transactions.filter(
    (t) =>
      t.date === selected &&
      t.transferGroupId === null &&
      (kind === 'spent' ? t.amount < 0 : t.amount >= 0),
  );

  function changeView(next: 'week' | 'month') {
    setView(next);
    if (next === 'month' && monthOf(selected) !== month) setSelected(defaultDay(month));
  }

  function moveWeek(step: number) {
    const target = addDays(selected, step * 7);
    setSelected(step > 0 && target > today && selected <= today ? today : target);
  }

  const first = days[0].date;
  const last = days[days.length - 1].date;

  return (
    <section>
      <div className="tracker-head">
        <h3 className="section-title">Daily tracker</h3>
        <Segmented
          label="Period"
          options={[['week', 'Week'], ['month', 'Month']]}
          value={view}
          onChange={changeView}
        />
      </div>

      <div className="chart-box tracker">
        <div className="tracker-top">
          <div>
            <h4>{formatDay(selected, today)}</h4>
            <p className="tracker-amount">
              {formatMoney(amount, symbol)} <span className="muted">{kind}</span>
            </p>
            {limit !== null && (
              <p className={isOver(amount) ? 'form-error' : 'muted'}>
                {isOver(amount)
                  ? `${formatMoney(amount - limit, symbol)} over ${formatMoney(limit, symbol)}`
                  : `${formatMoney(limit - amount, symbol)} left of ${formatMoney(limit, symbol)}`}
              </p>
            )}
          </div>
          <Segmented
            label="Show"
            options={[['spent', 'Spent'], ['received', 'Received']]}
            value={kind}
            onChange={setKind}
          />
        </div>

        {view === 'week' ? (
          <div className="month-nav tracker-nav">
            <NavButton label="Previous week" onClick={() => moveWeek(-1)} />
            <span className="month-label">
              {dayLabel(first, { day: 'numeric', month: 'short' })} –{' '}
              {dayLabel(last, { day: 'numeric', month: 'short' })}
            </span>
            <NavButton label="Next week" next disabled={last >= today} onClick={() => moveWeek(1)} />
          </div>
        ) : (
          // Month bars are narrow, so a day can also be reached with these.
          <div className="month-nav tracker-nav">
            <NavButton
              label="Previous day"
              disabled={selected <= first}
              onClick={() => setSelected(addDays(selected, -1))}
            />
            <span className="month-label">
              {dayLabel(selected, { day: 'numeric', month: 'short' })}
            </span>
            <NavButton
              label="Next day"
              next
              disabled={selected >= last}
              onClick={() => setSelected(addDays(selected, 1))}
            />
          </div>
        )}

        <div className={`day-bars ${view}`} role="group" aria-label="Days">
          {limit !== null && (
            <span
              className="day-limit"
              // Same scale as the bars, which stand on top of the day names.
              style={{ bottom: `calc(var(--axis) + (100% - var(--axis)) * ${limit / scale})` }}
            />
          )}
          {days.map((d, i) => {
            const value = d[kind];
            const over = isOver(value);
            return (
              <button
                key={d.date}
                type="button"
                className="day-col"
                // In the month view, Tab would stop 31 times; the day arrows cover it.
                tabIndex={view === 'month' && d.date !== selected ? -1 : undefined}
                aria-pressed={d.date === selected}
                aria-label={`${dayLabel(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${formatMoney(value, symbol)} ${kind}${over ? ', over budget' : ''}`}
                onClick={() => setSelected(d.date)}
              >
                <span className="day-plot">
                  {view === 'week' && value > 0 && (
                    <span className="day-value">{formatCompact(value)}</span>
                  )}
                  <span
                    className={`day-bar ${over ? 'over' : kind}`}
                    style={{ height: `${(value / scale) * 100}%` }}
                  />
                </span>
                <span className="day-name">
                  {view === 'week'
                    ? dayLabel(d.date, { weekday: 'short' })
                    : i % 7 === 0
                      ? i + 1
                      : ''}
                </span>
              </button>
            );
          })}
        </div>

        <p className="muted tracker-summary">
          {formatMoney(total, symbol)} {kind}
          {elapsed > 0 && ` · ${formatMoney(Math.round(total / elapsed), symbol)} a day`}
          {limit !== null && ` · ${overCount} ${overCount === 1 ? 'day' : 'days'} over`}
          {view === 'month' && highest > 0 && ` · highest ${formatMoney(highest, symbol)}`}
        </p>

        {editing ? (
          <DailyBudgetForm budget={budget} onDone={() => setEditing(false)} />
        ) : (
          <div className="tracker-budget">
            {budget !== null && (
              <span className="muted">
                <span className="limit-key" aria-hidden="true" /> Daily budget{' '}
                {formatMoney(budget, symbol)}
              </span>
            )}
            <button
              type="button"
              className="secondary"
              aria-label={budget === null ? undefined : 'Change daily budget'}
              onClick={() => setEditing(true)}
            >
              {budget === null ? 'Set a daily budget' : 'Change'}
            </button>
          </div>
        )}

        <ul className="day-rows" aria-label={`${kind === 'spent' ? 'Spent' : 'Received'} this day`}>
          {rows.length === 0 && <li className="muted">Nothing {kind} on this day.</li>}
          {rows.map((t) => {
            const category = categories.find((c) => c.id === t.categoryId);
            return (
              <li key={t.id}>
                <CategoryAvatar category={category} categories={categories} />
                <span className="row-main">
                  <strong>{category?.name ?? 'Uncategorized'}</strong>
                  {t.note && <span className="muted">{t.note}</span>}
                </span>
                <span className="amount">{formatMoney(Math.abs(t.amount), symbol)}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}

function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

interface NavButtonProps {
  label: string;
  next?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function NavButton({ label, next = false, disabled, onClick }: NavButtonProps) {
  const Icon = next ? ChevronRight : ChevronLeft;
  return (
    <button type="button" className="icon-btn" aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon size={20} aria-hidden="true" />
    </button>
  );
}

function DailyBudgetForm({ budget, onDone }: { budget: number | null; onDone: () => void }) {
  const [input, setInput] = useState(budget === null ? '' : (budget / 100).toFixed(2));
  const { error, fail, invalid } = useFieldError();
  const [busy, run] = useBusy();

  async function save(amount: number | null) {
    await setDailyBudget(amount);
    showToast(amount === null ? 'Daily budget removed' : 'Daily budget saved');
    onDone();
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const amount = parseAmountInput(input);
    if (amount === null || amount <= 0) {
      fail('daily-budget', 'Enter an amount greater than zero.');
      return;
    }
    void run(() => save(amount));
  }

  return (
    <form className="daily-budget-form" onSubmit={onSubmit}>
      <label htmlFor="daily-budget">Daily budget</label>
      <input
        id="daily-budget"
        {...invalid('daily-budget')}
        inputMode="decimal"
        placeholder="0.00"
        autoFocus
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <FieldError error={error} field="daily-budget" />
      <div className="form-actions">
        {budget !== null && (
          <button type="button" className="danger" disabled={busy} onClick={() => void run(() => save(null))}>
            Remove
          </button>
        )}
        <button type="button" className="secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
