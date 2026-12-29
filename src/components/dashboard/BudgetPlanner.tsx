import { useEffect, useState, type FormEvent } from 'react';
import { updateCategory, type Category, type Transaction } from '../../db/repo';
import { useBusy } from '../../hooks/useBusy';
import { refreshCategories } from '../../hooks/useCategories';
import { budgetPlan } from '../../lib/budgetPlan';
import { todayISO } from '../../lib/dates';
import { formatMoney, parseAmountInput } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import CategoryAvatar from '../categories/CategoryAvatar';
import FieldError, { useFieldError } from '../common/FieldError';
import FormHeader from '../common/FormHeader';

interface Props {
  categories: Category[];
  transactions: Transaction[];
  symbol: string;
  onDone: () => void;
}

const inputOf = (minor: number | null) => (minor === null ? '' : (minor / 100).toFixed(2));

/** Every monthly budget on one screen, next to what is usually spent. */
export default function BudgetPlanner({ categories, transactions, symbol, onDone }: Props) {
  // As it was on opening: a sync must not move rows or change what is being typed.
  const [rows] = useState(() => budgetPlan(categories, transactions, todayISO()));
  const [inputs, setInputs] = useState(
    () => new Map(rows.map(({ category }) => [category.id, inputOf(category.monthlyCap)])),
  );
  const { error, fail, clear, invalid } = useFieldError();
  const [busy, run] = useBusy();

  const inAll = rows.reduce((sum, r) => sum + (parseAmountInput(inputs.get(r.category.id)!) ?? 0), 0);
  const canSuggest = rows.some((r) => r.suggested !== null);

  const changed = rows.some(
    ({ category }) => inputs.get(category.id)!.trim() !== inputOf(category.monthlyCap),
  );
  useEffect(() => {
    if (!changed) return;
    useAppStore.setState({ unsaved: 'budgets' });
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      useAppStore.setState({ unsaved: null });
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [changed]);

  function onSuggest() {
    const filled = new Map(inputs);
    for (const { category, suggested } of rows) {
      if (filled.get(category.id)!.trim() === '') filled.set(category.id, inputOf(suggested));
    }
    setInputs(filled);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(save);
  }

  async function save() {
    const caps = rows.map(({ category }) => {
      const input = inputs.get(category.id)!.trim();
      return { category, input, cap: input === '' ? null : parseAmountInput(input) };
    });
    const unreadable = caps.find(({ input, cap }) => input !== '' && (cap === null || cap <= 0));
    if (unreadable) {
      fail(`cap-${unreadable.category.id}`, 'Enter an amount, or leave it empty for no budget.');
      return;
    }
    clear();
    for (const { category, cap } of caps) {
      if (cap !== category.monthlyCap) await updateCategory(category.id, { monthlyCap: cap });
    }
    await refreshCategories();
    useAppStore.setState({ unsaved: null });
    showToast('Budgets saved');
    onDone();
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title="Monthly budgets" onBack={onDone} />
      <p className="muted">
        {canSuggest
          ? 'Suggestions go by what you usually spend in a month, rounded up. Change any of them, or leave one empty for no budget.'
          : 'Once you have four weeks of entries, this will suggest amounts from what you spend.'}
      </p>
      {canSuggest && (
        <button type="button" className="secondary" onClick={onSuggest}>
          Fill in suggestions
        </button>
      )}
      <ul className="card-list">
        {rows.map(({ category, usual }) => {
          const id = `cap-${category.id}`;
          return (
            <li key={category.id} className="plan-row">
              <CategoryAvatar category={category} categories={categories} />
              <span className="row-main">
                <strong>{category.name}</strong>
                {usual !== null && (
                  <span className="muted">
                    {`usually ${formatMoney(Math.round(usual / 100) * 100, symbol).slice(0, -3)}`}
                  </span>
                )}
              </span>
              <input
                id={id} {...invalid(id)}
                aria-label={`Monthly budget for ${category.name}`}
                inputMode="decimal"
                placeholder="No budget"
                value={inputs.get(category.id)}
                onChange={(e) => setInputs(new Map(inputs).set(category.id, e.target.value))}
              />
              <FieldError error={error} field={id} />
            </li>
          );
        })}
      </ul>
      <p className="muted">
        Categories you haven’t spent on lately aren’t listed. Set those under Categories.
      </p>
      <div className="form-actions sticky-actions">
        <span className="muted push-start">{formatMoney(inAll, symbol)} in all</span>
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
