import { useEffect, useMemo, useState } from 'react';
import {
  listRecurringRules,
  logRecurringNow,
  type Category,
  type RecurringRule,
} from '../../db/repo';
import { useBusy } from '../../hooks/useBusy';
import { addDays, formatDay, todayISO } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import CategoryAvatar from '../categories/CategoryAvatar';
import { ruleTitle } from '../recurring/RecurringForm';

const DAYS_AHEAD = 7;

interface Props {
  categories: Category[];
  symbolOf: (accountId: number) => string;
}

/** Recurring bills and income due soon. They log themselves on the day. */
export default function ComingUp({ categories, symbolOf }: Props) {
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const dataEpoch = useAppStore((s) => s.dataEpoch);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const [busy, run] = useBusy();

  useEffect(() => {
    let current = true;
    void listRecurringRules().then((all) => {
      if (current) setRules(all);
    });
    return () => {
      current = false;
    };
  }, [dataEpoch]);

  const due = useMemo(() => {
    const last = addDays(todayISO(), DAYS_AHEAD);
    return rules.filter((r) => r.active && r.nextRunDate <= last); // soonest first already
  }, [rules]);
  if (due.length === 0) return null;

  /** Paid before its date. */
  async function logNow(rule: RecurringRule) {
    const undo = await logRecurringNow(rule);
    showToast(`${ruleTitle(rule, categories)} logged`, undo);
  }

  return (
    <section>
      <div className="tracker-head">
        <h3 className="section-title">Coming up</h3>
        <button type="button" className="text-btn" onClick={() => setActiveTab('recurring')}>
          All recurring
        </button>
      </div>
      <ul className="chart-box coming-up" aria-label="Coming up">
        {due.map((rule) => (
          <li key={rule.id}>
            <CategoryAvatar
              category={categories.find((c) => c.id === rule.categoryId)}
              categories={categories}
            />
            <span className="row-main">
              <strong>{ruleTitle(rule, categories)}</strong>
              <span className="muted">{formatDay(rule.nextRunDate)}</span>
            </span>
            <span className="due-side">
              <span className={rule.amount >= 0 ? 'amount income' : 'amount'}>
                {formatMoney(rule.amount, symbolOf(rule.accountId))}
              </span>
              <button
                type="button"
                className="text-btn"
                aria-label={`Log ${ruleTitle(rule, categories)} now`}
                disabled={busy}
                onClick={() => void run(() => logNow(rule))}
              >
                Log now
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
