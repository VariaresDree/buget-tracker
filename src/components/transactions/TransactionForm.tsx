import { useMemo, useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import {
  addTransaction,
  addTransfer,
  updateTransaction,
  updateTransfer,
  type Account,
  type Transaction,
} from '../../db/repo';
import { useCategories } from '../../hooks/useCategories';
import { useSymbolOf } from '../../hooks/useSymbolOf';
import { todayISO } from '../../lib/dates';
import { frequentCategories } from '../../lib/frequentCategories';
import { frequentTransfers } from '../../lib/frequentTransfers';
import { parseAmountInput } from '../../lib/money';
import { sparkle } from '../../lib/motion';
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

const KINDS = [
  ['expense', 'Expense'],
  ['income', 'Income'],
  ['transfer', 'Transfer'],
] as const;

/** What a new one starts from: the unfinished one, or the accounts used last and most. */
function startingDraft(accounts: Account[]): TransactionDraft {
  const { txDraft, quickAddKind, categories } = useAppStore.getState();
  const transactions = useAppStore.getState().transactions ?? [];
  const lastUsed = transactions
    .filter((t) => !t.automatic && t.transferGroupId === null)
    .reduce<Transaction | null>((a, t) => (a && a.createdAt >= t.createdAt ? a : t), null);
  const exists = (id?: number) => accounts.some((a) => a.id === id);
  const accountId = exists(lastUsed?.accountId) ? lastUsed!.accountId : accounts[0].id;
  const [route] = frequentTransfers(transactions, accounts);
  const fresh: TransactionDraft = {
    kind: 'expense',
    amountInput: '',
    accountId,
    fromAccountId: route?.fromId ?? accounts[0].id,
    toAccountId: route?.toId ?? accounts[1]?.id ?? accounts[0].id,
    receivedInput: '',
    categoryId: 'none',
    date: todayISO(),
    note: '',
  };
  if (!txDraft) return { ...fresh, kind: quickAddKind ?? fresh.kind };

  // Its accounts or category may have been deleted since.
  const routeExists = exists(txDraft.fromAccountId) && exists(txDraft.toAccountId);
  return {
    ...txDraft,
    kind: quickAddKind ?? txDraft.kind,
    accountId: exists(txDraft.accountId) ? txDraft.accountId : accountId,
    fromAccountId: routeExists ? txDraft.fromAccountId : fresh.fromAccountId,
    toAccountId: routeExists ? txDraft.toAccountId : fresh.toAccountId,
    categoryId: categories?.some((c) => c.id === txDraft.categoryId) ? txDraft.categoryId : 'none',
  };
}

const inputOf = (amount: number) => (Math.abs(amount) / 100).toFixed(2);

function draftOf(tx: Transaction, accounts: Account[]): TransactionDraft {
  const draft: TransactionDraft = {
    ...startingDraft(accounts),
    kind: tx.amount > 0 ? 'income' : 'expense',
    amountInput: inputOf(tx.amount),
    accountId: tx.accountId,
    categoryId: tx.categoryId ?? 'none',
    date: tx.date,
    note: tx.note,
  };
  if (tx.transferGroupId === null) return draft;
  const sides = (useAppStore.getState().transactions ?? []).filter(
    (t) => t.transferGroupId === tx.transferGroupId,
  );
  const sent = sides.find((t) => t.amount < 0);
  const received = sides.find((t) => t.amount > 0);
  return {
    ...draft,
    kind: 'transfer',
    amountInput: inputOf((sent ?? tx).amount),
    receivedInput: inputOf((received ?? tx).amount),
    fromAccountId: sent?.accountId ?? draft.fromAccountId,
    toAccountId: received?.accountId ?? draft.toAccountId,
  };
}

export default function TransactionForm({ accounts, tx, onDone, onDelete }: Props) {
  const categories = useCategories();
  const [form, setForm] = useState<TransactionDraft>(() =>
    tx ? draftOf(tx, accounts) : startingDraft(accounts),
  );
  const { kind, amountInput, accountId, fromAccountId, toAccountId, receivedInput } = form;
  const { categoryId, date, note } = form;
  const isTransfer = kind === 'transfer';
  const mainSymbol = useAppStore((s) => s.settings.currencySymbol);
  const symbolOf = useSymbolOf();
  const symbol = symbolOf(isTransfer ? fromAccountId : accountId);
  const receivedSymbol = symbolOf(toAccountId);
  const converts = isTransfer && symbol !== receivedSymbol;
  // As they were on opening, so the buttons don't move under a finger.
  const [history] = useState(() => useAppStore.getState().transactions ?? []);
  const frequent = useMemo(
    () => (kind === 'transfer' ? [] : frequentCategories(history, categories, kind)),
    [history, categories, kind],
  );
  const routes = useMemo(() => frequentTransfers(history, accounts), [history, accounts]);
  const nameOf = (id: number) => accounts.find((a) => a.id === id)?.name;
  const { error, fail, clear, invalid } = useFieldError();
  const [busy, run] = useBusy();

  function change(fields: Partial<TransactionDraft>) {
    const next = { ...form, ...fields };
    setForm(next);
    if (!tx) useAppStore.setState({ txDraft: next });
  }

  function switchKind(next: TransactionDraft['kind']) {
    // A category of the other type can't stay selected.
    const fits = categories.find((c) => c.id === categoryId)?.type === next;
    change({ kind: next, categoryId: fits ? categoryId : 'none' });
  }

  /** Money can't move to the account it leaves, so taking that one swaps the two. */
  function changeRoute(side: 'fromAccountId' | 'toAccountId', id: number) {
    const other = side === 'fromAccountId' ? 'toAccountId' : 'fromAccountId';
    change(id === form[other] ? { [side]: id, [other]: form[side] } : { [side]: id });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      if (await save()) onDone();
    });
  }

  function onSaveAndNew() {
    void run(async () => {
      if (!(await save())) return;
      // The next one is usually from the same day and account.
      change({ amountInput: '', receivedInput: '', categoryId: 'none', note: '' });
      document.getElementById('tx-amount')?.focus();
    });
  }

  /** False, with the reason shown, when something is missing. */
  async function save(): Promise<boolean> {
    const parsed = parseAmountInput(amountInput);
    if (parsed === null || parsed <= 0) {
      fail('tx-amount', 'Enter an amount greater than zero.');
      return false;
    }
    const receivedAmount = converts ? parseAmountInput(receivedInput) : parsed;
    if (receivedAmount === null || receivedAmount <= 0) {
      fail('tx-received', 'Enter the amount received.');
      return false;
    }
    if (date === '') {
      fail('tx-date', 'Choose a date.');
      return false;
    }
    clear();
    if (isTransfer) {
      const fields = { fromAccountId, toAccountId, amount: parsed, receivedAmount, date, note };
      if (tx) await updateTransfer(tx.transferGroupId!, fields);
      else await addTransfer(fields);
    } else {
      const amount = kind === 'expense' ? -parsed : parsed;
      const fields = {
        date, accountId, categoryId: categoryId === 'none' ? null : categoryId, amount, note,
      };
      // Deleted on another device while it was open here: the edit still counts.
      if (!tx || !(await updateTransaction(tx.id, fields))) await addTransaction(fields);
    }
    showToast(`${isTransfer ? 'Transfer' : 'Transaction'} ${tx ? 'updated' : 'saved'}`);
    if (kind === 'income' && !tx) sparkle();
    return true;
  }

  const accountOptions = accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name}
    </option>
  ));
  // An existing transfer stays one, and nothing else can become one.
  const kinds = tx
    ? KINDS.filter(([key]) => !isTransfer && key !== 'transfer')
    : KINDS.filter(([key]) => key !== 'transfer' || accounts.length > 1);

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader
        title={tx ? (isTransfer ? 'Edit transfer' : 'Edit transaction') : 'Add transaction'}
        onBack={onDone}
      />
      {kinds.length > 0 && (
        <fieldset className="kind-toggle">
          {kinds.map(([key, label]) => (
            <label key={key}>
              <input
                type="radio"
                name="kind"
                checked={kind === key}
                onChange={() => switchKind(key)}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <label htmlFor="tx-amount">
        {converts
          ? `Amount sent (${symbol.trim()})`
          : symbol === mainSymbol
            ? 'Amount'
            : `Amount (${symbol.trim()})`}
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
      {converts && (
        <>
          <label htmlFor="tx-received">Amount received ({receivedSymbol.trim()})</label>
          <input
            id="tx-received" {...invalid('tx-received')}
            inputMode="decimal"
            placeholder="0.00"
            value={receivedInput}
            onChange={(e) => change({ receivedInput: e.target.value })}
          />
          <FieldError error={error} field="tx-received" />
        </>
      )}
      {isTransfer ? (
        <>
          {!tx && routes.length > 0 && (
            <div className="route-chips" role="group" aria-label="Frequent transfers">
              {routes.map(({ fromId, toId }) => (
                <button
                  key={`${fromId} ${toId}`}
                  type="button"
                  aria-pressed={fromId === fromAccountId && toId === toAccountId}
                  onClick={() => change({ fromAccountId: fromId, toAccountId: toId })}
                >
                  {`${nameOf(fromId)} → ${nameOf(toId)}`}
                </button>
              ))}
            </div>
          )}
          <label htmlFor="tx-from">From</label>
          <select
            id="tx-from"
            value={fromAccountId}
            onChange={(e) => changeRoute('fromAccountId', Number(e.target.value))}
          >
            {accountOptions}
          </select>
          <label htmlFor="tx-to">To</label>
          <select
            id="tx-to"
            value={toAccountId}
            onChange={(e) => changeRoute('toAccountId', Number(e.target.value))}
          >
            {accountOptions}
          </select>
        </>
      ) : (
        <>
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
            {accountOptions}
          </select>
        </>
      )}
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
        {!tx && (
          <button type="button" className="secondary" disabled={busy} onClick={onSaveAndNew}>
            Save &amp; new
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
