import { useMemo, useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import {
  addTransaction,
  updateTransaction,
  type Account,
  type Transaction,
} from '../../db/repo';
import { useCategories } from '../../hooks/useCategories';
import { useSymbolOf } from '../../hooks/useSymbolOf';
import { todayISO } from '../../lib/dates';
import { frequentCategories } from '../../lib/frequentCategories';
import { parseAmountInput } from '../../lib/money';
import CategoryAvatar from '../categories/CategoryAvatar';
import CategoryOptions from '../categories/CategoryOptions';
import FormHeader from '../common/FormHeader';
import FieldError, { useFieldError } from '../common/FieldError';
import { showToast, useAppStore, type TransactionDraft } from '../../store/useAppStore';

interface Props {
  accounts: Account[];
  tx?: Transaction;
  onDone: () => void;
  /** Offered when editing. */
  onDelete?: () => void;
}

/** What a new transaction starts from: the unfinished one, or the last account used. */
function startingDraft(accounts: Account[]): TransactionDraft {
  const { txDraft, transactions, categories } = useAppStore.getState();
  const lastUsed = (transactions ?? [])
    .filter((t) => !t.automatic && t.transferGroupId === null)
    .reduce<Transaction | null>((a, t) => (a && a.createdAt >= t.createdAt ? a : t), null);
  const exists = (id?: number) => accounts.some((a) => a.id === id);
  const accountId = exists(lastUsed?.accountId) ? lastUsed!.accountId : accounts[0].id;
  if (!txDraft) {
    return {
      kind: 'expense', amountInput: '', accountId, categoryId: 'none', date: todayISO(), note: '',
    };
  }
  // Its account or category may have been deleted since.
  return {
    ...txDraft,
    accountId: exists(txDraft.accountId) ? txDraft.accountId : accountId,
    categoryId: categories?.some((c) => c.id === txDraft.categoryId) ? txDraft.categoryId : 'none',
  };
}

export default function TransactionForm({ accounts, tx, onDone, onDelete }: Props) {
  const categories = useCategories();
  const [form, setForm] = useState<TransactionDraft>(() =>
    tx
      ? {
          kind: tx.amount > 0 ? 'income' : 'expense',
          amountInput: (Math.abs(tx.amount) / 100).toFixed(2),
          accountId: tx.accountId,
          categoryId: tx.categoryId ?? 'none',
          date: tx.date,
          note: tx.note,
        }
      : startingDraft(accounts),
  );
  const { kind, amountInput, accountId, categoryId, date, note } = form;
  const mainSymbol = useAppStore((s) => s.settings.currencySymbol);
  const symbol = useSymbolOf()(accountId);
  // As they were on opening, so the buttons don't move under a finger.
  const [history] = useState(() => useAppStore.getState().transactions ?? []);
  const frequent = useMemo(
    () => frequentCategories(history, categories, kind),
    [history, categories, kind],
  );
  const { error, fail, invalid } = useFieldError();
  const [busy, run] = useBusy();

  function change(fields: Partial<TransactionDraft>) {
    const next = { ...form, ...fields };
    setForm(next);
    if (!tx) useAppStore.setState({ txDraft: next });
  }

  function switchKind(next: 'expense' | 'income') {
    // A category of the other type can't stay selected.
    const fits = categories.find((c) => c.id === categoryId)?.type === next;
    change({ kind: next, categoryId: fits ? categoryId : 'none' });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(save);
  }

  async function save() {
    const parsed = parseAmountInput(amountInput);
    if (parsed === null || parsed <= 0) {
      fail('tx-amount', 'Enter an amount greater than zero.');
      return;
    }
    if (date === '') {
      fail('tx-date', 'Choose a date.');
      return;
    }
    const amount = kind === 'expense' ? -parsed : parsed;
    const finalCategoryId = categoryId === 'none' ? null : categoryId;
    const fields = { date, accountId, categoryId: finalCategoryId, amount, note };
    // Deleted on another device while it was open here: the edit still counts.
    if (!tx || !(await updateTransaction(tx.id, fields))) await addTransaction(fields);
    showToast(tx ? 'Transaction updated' : 'Transaction saved');
    onDone();
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title={tx ? 'Edit transaction' : 'Add transaction'} onBack={onDone} />
      <fieldset className="kind-toggle">
        <label>
          <input
            type="radio"
            name="kind"
            checked={kind === 'expense'}
            onChange={() => switchKind('expense')}
          />
          Expense
        </label>
        <label>
          <input
            type="radio"
            name="kind"
            checked={kind === 'income'}
            onChange={() => switchKind('income')}
          />
          Income
        </label>
      </fieldset>
      <label htmlFor="tx-amount">
        {symbol === mainSymbol ? 'Amount' : `Amount (${symbol.trim()})`}
      </label>
      <input
        id="tx-amount" {...invalid('tx-amount')}
        inputMode="decimal"
        placeholder="0.00"
        autoFocus={!tx}
        value={amountInput}
        onChange={(e) => change({ amountInput: e.target.value })}
      />
      <FieldError error={error} field="tx-amount" />
      {frequent.length > 0 && (
        <div className="category-chips" role="group" aria-label="Frequent categories">
          {frequent.map((category) => (
            <button
              key={category.id}
              type="button"
              aria-pressed={category.id === categoryId}
              onClick={() => change({ categoryId: category.id })}
            >
              <CategoryAvatar category={category} categories={categories} />
              {category.name}
            </button>
          ))}
        </div>
      )}
      <label htmlFor="tx-category">Category</label>
      <select
        id="tx-category"
        value={categoryId === 'none' ? 'none' : String(categoryId)}
        onChange={(e) =>
          change({ categoryId: e.target.value === 'none' ? 'none' : Number(e.target.value) })
        }
      >
        <CategoryOptions categories={categories} type={kind} />
      </select>
      <label htmlFor="tx-account">Account</label>
      <select
        id="tx-account"
        value={accountId}
        onChange={(e) => change({ accountId: Number(e.target.value) })}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <label htmlFor="tx-date">Date</label>
      <input
        id="tx-date" {...invalid('tx-date')}
        type="date"
        value={date}
        onChange={(e) => change({ date: e.target.value })}
      />
      <FieldError error={error} field="tx-date" />
      <label htmlFor="tx-note">Note</label>
      <input
        id="tx-note"
        value={note}
        onChange={(e) => change({ note: e.target.value })}
      />
      <div className="form-actions sticky-actions">
        {onDelete && (
          <button type="button" className="danger push-start" disabled={busy} onClick={onDelete}>
            Delete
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
