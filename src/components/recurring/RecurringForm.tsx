import { useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import type { Frequency } from '../../db/db';
import { addRecurringRule, runDueRecurring, type Account } from '../../db/repo';
import { useCategories } from '../../hooks/useCategories';
import { todayISO } from '../../lib/dates';
import { parseAmountInput } from '../../lib/money';
import CategoryOptions from '../categories/CategoryOptions';
import FormHeader from '../common/FormHeader';
import FieldError, { useFieldError } from '../common/FieldError';
import { showToast } from '../../store/useAppStore';

interface Props {
  accounts: Account[];
  onDone: () => void;
}

export default function RecurringForm({ accounts, onDone }: Props) {
  const categories = useCategories();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [accountId, setAccountId] = useState(accounts[0].id);
  const [categoryId, setCategoryId] = useState<number | 'none'>('none');
  const [note, setNote] = useState('');
  const [freq, setFreq] = useState<Frequency>('monthly');
  const [interval, setIntervalValue] = useState('1');
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState('');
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
      fail('r-start', 'Choose a start date.');
      return;
    }
    if (endDate !== '' && endDate < startDate) {
      fail('r-end', 'The end date is before the start date.');
      return;
    }
    await addRecurringRule({
      accountId,
      categoryId: categoryId === 'none' ? null : categoryId,
      amount: kind === 'expense' ? -parsed : parsed,
      note,
      freq,
      interval: everyN,
      startDate,
      nextRunDate: startDate,
      endDate: endDate === '' ? null : endDate,
    });
    await runDueRecurring(); // one that starts today shouldn't wait for the next unlock
    showToast('Recurring transaction saved');
    onDone();
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title="Add recurring transaction" onBack={onDone} />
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

      <label htmlFor="r-start">Start date</label>
      <input id="r-start" {...invalid('r-start')} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      <FieldError error={error} field="r-start" />

      <label htmlFor="r-end">End date (optional)</label>
      <input id="r-end" {...invalid('r-end')} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      <FieldError error={error} field="r-end" />

      <div className="form-actions">
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
