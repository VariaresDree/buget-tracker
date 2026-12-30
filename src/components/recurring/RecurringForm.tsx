import { useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import type { Frequency } from '../../db/db';
import {
  addRecurringRule,
  resumeRecurringRule,
  runDueRecurring,
  updateRecurringRule,
  type Account,
  type Category,
  type RecurringRule,
} from '../../db/repo';
import { useCategories } from '../../hooks/useCategories';
import { todayISO } from '../../lib/dates';
import { parseAmountInput } from '../../lib/money';
import CategoryOptions from '../categories/CategoryOptions';
import FormHeader from '../common/FormHeader';
import FieldError, { useFieldError } from '../common/FieldError';
import { showToast } from '../../store/useAppStore';

interface Props {
  accounts: Account[];
  rule?: RecurringRule;
  onDone: () => void;
  /** Offered when editing. */
  onDelete?: () => void;
}

/** True once a rule has passed its end date; it logs nothing until that moves. */
export function hasEnded(rule: Pick<RecurringRule, 'nextRunDate' | 'endDate'>): boolean {
  return rule.endDate !== null && rule.nextRunDate > rule.endDate;
}

export function ruleTitle(rule: RecurringRule, categories: Category[]): string {
  const category = categories.find((c) => c.id === rule.categoryId);
  return rule.note || category?.name || 'Recurring transaction';
}

export default function RecurringForm({ accounts, rule, onDone, onDelete }: Props) {
  const categories = useCategories();
  const [kind, setKind] = useState<'expense' | 'income'>(
    rule && rule.amount > 0 ? 'income' : 'expense',
  );
  const [amountInput, setAmountInput] = useState(
    rule ? (Math.abs(rule.amount) / 100).toFixed(2) : '',
  );
  const [accountId, setAccountId] = useState(rule?.accountId ?? accounts[0].id);
  const [categoryId, setCategoryId] = useState<number | 'none'>(rule?.categoryId ?? 'none');
  const [note, setNote] = useState(rule?.note ?? '');
  const [freq, setFreq] = useState<Frequency>(rule?.freq ?? 'monthly');
  const [interval, setIntervalValue] = useState(String(rule?.interval ?? 1));
  // When editing, this is the next date it will log, not the day it began.
  const [startDate, setStartDate] = useState(rule?.nextRunDate ?? todayISO());
  const [endDate, setEndDate] = useState(rule?.endDate ?? '');
  const { error, fail, invalid } = useFieldError();
  const [busy, run] = useBusy();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(save);
  }

  async function save() {
    const parsed = parseAmountInput(amountInput);
    if (parsed === null || parsed <= 0) {
      fail('r-amount', 'Enter an amount greater than zero.');
      return;
    }
    const everyN = Number(interval);
    if (!Number.isInteger(everyN) || everyN < 1) {
      fail('r-interval', 'Enter a whole number, 1 or more.');
      return;
    }
    if (startDate === '') {
      fail('r-start', rule ? 'Choose the next date.' : 'Choose a start date.');
      return;
    }
    const moved = rule !== undefined && startDate !== rule.nextRunDate;
    if (moved && startDate < todayISO()) {
      // It would log again what was already logged for those days.
      fail('r-start', 'Choose today or a later date.');
      return;
    }
    if (endDate !== '' && endDate < startDate) {
      fail('r-end', `The end date is before the ${rule ? 'next' : 'start'} date.`);
      return;
    }
    const details = {
      accountId,
      categoryId: categoryId === 'none' ? null : categoryId,
      amount: kind === 'expense' ? -parsed : parsed,
      note,
      freq,
      interval: everyN,
      endDate: endDate === '' ? null : endDate,
    };
    // startDate fixes the day of the month, so it only changes with the schedule:
    // one set for the 31st shows Feb 28 as its next date but must stay on the 31st.
    const schedule = { startDate, nextRunDate: startDate };
    if (rule) {
      const rescheduled = moved || freq !== rule.freq;
      await updateRecurringRule(rule.id, rescheduled ? { ...details, ...schedule } : details);
      // Past its end date until now; no need to make the user also press Resume.
      if (hasEnded(rule)) await resumeRecurringRule(rule.id);
    } else {
      await addRecurringRule({ ...details, ...schedule });
    }
    await runDueRecurring(); // one that starts today shouldn't wait for the next unlock
    showToast(rule ? 'Recurring transaction updated' : 'Recurring transaction saved');
    onDone();
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader
        title={rule ? 'Edit recurring transaction' : 'Add recurring transaction'}
        onBack={onDone}
      />
      {rule && (
        <p className="muted">Changes apply from the next one on. What is already logged stays.</p>
      )}
      <fieldset className="kind-toggle">
        <label>
          <input type="radio" name="rkind" checked={kind === 'expense'} onChange={() => setKind('expense')} />
          Expense
        </label>
        <label>
          <input type="radio" name="rkind" checked={kind === 'income'} onChange={() => setKind('income')} />
          Income
        </label>
      </fieldset>

      <label htmlFor="r-amount">Amount</label>
      <input id="r-amount" {...invalid('r-amount')} inputMode="decimal" placeholder="0.00" value={amountInput} onChange={(e) => setAmountInput(e.target.value)} />
      <FieldError error={error} field="r-amount" />

      <label htmlFor="r-account">Account</label>
      <select id="r-account" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      <label htmlFor="r-category">Category</label>
      <select
        id="r-category"
        value={categoryId === 'none' ? 'none' : String(categoryId)}
        onChange={(e) => setCategoryId(e.target.value === 'none' ? 'none' : Number(e.target.value))}
      >
        <CategoryOptions categories={categories} type={kind} />
      </select>

      <label htmlFor="r-note">Note</label>
      <input id="r-note" value={note} onChange={(e) => setNote(e.target.value)} />

      <label htmlFor="r-freq">Frequency</label>
      <select id="r-freq" value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
        <option value="monthly">Monthly</option>
      </select>

      <label htmlFor="r-interval">Every</label>
      <input id="r-interval" {...invalid('r-interval')} inputMode="numeric" value={interval} onChange={(e) => setIntervalValue(e.target.value)} />
      <FieldError error={error} field="r-interval" />

      <label htmlFor="r-start">{rule ? 'Next date' : 'Start date'}</label>
      <input id="r-start" {...invalid('r-start')} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      <FieldError error={error} field="r-start" />

      <label htmlFor="r-end">End date (optional)</label>
      <input id="r-end" {...invalid('r-end')} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      <FieldError error={error} field="r-end" />

      <div className="form-actions sticky-actions">
        {onDelete && (
          <button type="button" className="danger push-start" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        )}
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
