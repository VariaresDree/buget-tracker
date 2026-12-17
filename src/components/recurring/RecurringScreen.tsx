import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, Repeat, Trash2 } from 'lucide-react';
import {
  deleteRecurringRule,
  listRecurringRules,
  resumeRecurringRule,
  runDueRecurring,
  updateRecurringRule,
  type RecurringRule,
} from '../../db/repo';
import { useAccounts } from '../../hooks/useAccounts';
import { formatDay } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import EmptyState from '../common/EmptyState';
import RecurringForm from './RecurringForm';
import { useBackClose } from '../../hooks/useBackClose';

const FREQ_LABEL = { daily: 'day', weekly: 'week', monthly: 'month' } as const;

export default function RecurringScreen() {
  const accounts = useAccounts();
  const symbol = useAppStore((s) => s.settings.currencySymbol);
  const [rules, setRules] = useState<RecurringRule[] | null>(null);
  const [adding, setAdding] = useState(false);
  useBackClose(adding, () => setAdding(false));

  const reload = useCallback(async () => setRules(await listRecurringRules()), []);
  // A sync can replace the data while this is open.
  const syncVersion = useAppStore((s) => s.syncVersion);
  useEffect(() => { void reload(); }, [reload, syncVersion]);

  async function togglePause(rule: RecurringRule) {
    if (rule.active) {
      await updateRecurringRule(rule.id, { active: false });
    } else {
      await resumeRecurringRule(rule.id);
      await runDueRecurring();
    }
    await reload();
  }

  async function onDelete(rule: RecurringRule) {
    if (!window.confirm(`Delete the recurring "${rule.note || 'transaction'}"?`)) return;
    await deleteRecurringRule(rule.id);
    await reload();
    showToast('Recurring transaction deleted');
  }

  function cadence(rule: RecurringRule) {
    const unit = FREQ_LABEL[rule.freq];
    return rule.interval === 1 ? `Every ${unit}` : `Every ${rule.interval} ${unit}s`;
  }

  if (adding) {
    return (
      <RecurringForm
        accounts={accounts}
        onDone={() => { setAdding(false); void reload(); }}
      />
    );
  }

  return (
    <section>
      <div className="screen-head">
        <h2>Recurring</h2>
        {rules !== null && rules.length > 0 && (
          <button
            className="btn-primary"
            disabled={accounts.length === 0}
            onClick={() => setAdding(true)}
          >
            Add recurring
          </button>
        )}
      </div>
      <p className="muted">
        Due transactions are logged automatically when you unlock the app.
      </p>

      {rules === null ? null : rules.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="No recurring transactions yet"
          hint="Set up rent, salary, or subscriptions once and they log themselves on schedule."
          actionLabel={accounts.length > 0 ? 'Add recurring' : undefined}
          onAction={accounts.length > 0 ? () => setAdding(true) : undefined}
        />
      ) : (
        <ul className="card-list">
          {rules.map((rule) => (
            <li key={rule.id}>
              <div className="row-lead">
                <span className="row-avatar" aria-hidden="true">
                  <Repeat size={20} strokeWidth={1.75} />
                </span>
                <div className="row-main">
                  <strong>{rule.note || '(no note)'}</strong>
                  <span className="muted">
                    {cadence(rule)} · next {formatDay(rule.nextRunDate)}
                    {!rule.active && ' · '}
                    {!rule.active && <span className="pill">Paused</span>}
                  </span>
                </div>
              </div>
              <div className="row-side">
                <span className={rule.amount >= 0 ? 'amount income' : 'amount'}>
                  {formatMoney(rule.amount, symbol)}
                </span>
                <button
                  className="icon-btn"
                  aria-label={`${rule.active ? 'Pause' : 'Resume'} ${rule.note || 'rule'}`}
                  onClick={() => void togglePause(rule)}
                >
                  {rule.active ? (
                    <Pause size={18} aria-hidden="true" />
                  ) : (
                    <Play size={18} aria-hidden="true" />
                  )}
                </button>
                <button
                  className="icon-btn danger"
                  aria-label={`Delete ${rule.note || 'rule'}`}
                  onClick={() => void onDelete(rule)}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
