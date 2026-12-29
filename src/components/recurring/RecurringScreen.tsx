import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, Repeat } from 'lucide-react';
import {
  deleteRecurringRule,
  listRecurringRules,
  resumeRecurringRule,
  runDueRecurring,
  updateRecurringRule,
  type RecurringRule,
} from '../../db/repo';
import { useAccounts } from '../../hooks/useAccounts';
import { useSymbolOf } from '../../hooks/useSymbolOf';
import { formatDay } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import { useCategories } from '../../hooks/useCategories';
import CategoryAvatar from '../categories/CategoryAvatar';
import EmptyState from '../common/EmptyState';
import RecurringForm, { hasEnded, ruleTitle } from './RecurringForm';
import { useBackClose } from '../../hooks/useBackClose';

const FREQ_LABEL = { daily: 'day', weekly: 'week', monthly: 'month' } as const;

export default function RecurringScreen() {
  const accounts = useAccounts();
  const symbolOf = useSymbolOf();
  const [rules, setRules] = useState<RecurringRule[] | null>(null);
  const [form, setForm] = useState<'closed' | 'add' | RecurringRule>('closed');
  useBackClose(form !== 'closed', () => setForm('closed'));
  const categories = useCategories();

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
    if (
      !window.confirm(`Delete "${titleOf(rule)}"? What it already logged stays.`)
    ) {
      return;
    }
    await deleteRecurringRule(rule.id);
    closeForm();
    showToast('Recurring transaction deleted');
  }

  function closeForm() {
    setForm('closed');
    void reload();
  }

  const titleOf = (rule: RecurringRule) => ruleTitle(rule, categories);

  function cadence(rule: RecurringRule) {
    const unit = FREQ_LABEL[rule.freq];
    return rule.interval === 1 ? `Every ${unit}` : `Every ${rule.interval} ${unit}s`;
  }

  if (form !== 'closed') {
    const rule = form === 'add' ? undefined : form;
    return (
      <RecurringForm
        accounts={accounts}
        rule={rule}
        onDone={closeForm}
        onDelete={rule && (() => void onDelete(rule))}
      />
    );
  }

  return (
    <section>
      <div className="screen-head" data-kicker="Scheduled Tributes">
        <h2>Recurring</h2>
        {rules !== null && rules.length > 0 && (
          <button
            className="btn-primary"
            disabled={accounts.length === 0}
            onClick={() => setForm('add')}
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
          onAction={accounts.length > 0 ? () => setForm('add') : undefined}
        />
      ) : (
        <ul className="card-list">
          {rules.map((rule) => (
            <li key={rule.id} className="cat-group">
              <div className="cat-row">
                <button type="button" onClick={() => setForm(rule)}>
                  <CategoryAvatar
                    category={categories.find((c) => c.id === rule.categoryId)}
                    categories={categories}
                  />
                  <span className="row-main">
                    <strong>{titleOf(rule)}</strong>
                    <span className="muted">
                      {cadence(rule)}
                      {rule.active && ` · next ${formatDay(rule.nextRunDate)}`}{' '}
                      {!rule.active && (
                        <span className="pill">{hasEnded(rule) ? 'Ended' : 'Paused'}</span>
                      )}
                    </span>
                  </span>
                  <span className={rule.amount >= 0 ? 'amount income' : 'amount'}>
                    {formatMoney(rule.amount, symbolOf(rule.accountId))}
                  </span>
                </button>
                {/* An ended one is restarted by moving its end date, in the form. */}
                {!hasEnded(rule) && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`${rule.active ? 'Pause' : 'Resume'} ${titleOf(rule)}`}
                    onClick={() => void togglePause(rule)}
                  >
                    {rule.active ? (
                      <Pause size={18} aria-hidden="true" />
                    ) : (
                      <Play size={18} aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
