import { useCallback, useEffect, useMemo, useState } from 'react';
import { Receipt, SearchX } from 'lucide-react';
import { deleteTransaction, type Transaction } from '../../db/repo';
import { useAccounts } from '../../hooks/useAccounts';
import { useCategories } from '../../hooks/useCategories';
import { formatDay, formatMonth, monthOf } from '../../lib/dates';
import { matchesQuery } from '../../lib/search';
import { showToast, useAppStore } from '../../store/useAppStore';
import EmptyState from '../common/EmptyState';
import ShowOlder from './ShowOlder';
import TransactionForm from './TransactionForm';
import TransactionRow from './TransactionRow';
import TransferDetail from './TransferDetail';
import TransferForm from './TransferForm';
import { useBackClose } from '../../hooks/useBackClose';

type Mode =
  | { kind: 'list' }
  | { kind: 'transfer' }
  | { kind: 'open'; tx: Transaction };

/** Rows drawn at a time: thousands at once make the screen slow to open. */
const PAGE = 100;

export default function TransactionsScreen() {
  const accounts = useAccounts();
  const categories = useCategories();
  const symbol = useAppStore((s) => s.settings.currencySymbol);
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const transactions = useAppStore((s) => s.transactions);
  const [filterAccount, setFilterAccount] = useState<'all' | number>('all');
  const [filterMonth, setFilterMonth] = useState<'all' | string>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const openQuickAdd = useAppStore((s) => s.openQuickAdd);

  const months = useMemo(
    () => [...new Set((transactions ?? []).map((t) => monthOf(t.date)))].sort().reverse(),
    [transactions],
  );

  const accountName = useCallback(
    (id: number) => accounts.find((a) => a.id === id)?.name ?? 'Unknown account',
    [accounts],
  );

  // Includes the group's name, so searching "food" also finds Groceries.
  const categoryName = useCallback(
    (tx: Transaction) => {
      if (tx.transferGroupId) return 'Transfer';
      const category = categories.find((c) => c.id === tx.categoryId);
      const group = categories.find((c) => c.id === category?.parentId);
      return [group?.name, category?.name].filter(Boolean).join(' ');
    },
    [categories],
  );

  const visible = useMemo(
    () =>
      (transactions ?? []).filter(
        (t) =>
          (filterAccount === 'all' || t.accountId === filterAccount) &&
          (filterMonth === 'all' || monthOf(t.date) === filterMonth) &&
          matchesQuery(t, query, accountName(t.accountId), categoryName(t)),
      ),
    [transactions, filterAccount, filterMonth, query, accountName, categoryName],
  );

  useEffect(() => setLimit(PAGE), [query, filterAccount, filterMonth]);

  const showAccount = accounts.length > 1 && filterAccount === 'all';
  const filtering = query.trim() !== '' || filterAccount !== 'all' || filterMonth !== 'all';
  function clearFilters() {
    setQuery('');
    setFilterAccount('all');
    setFilterMonth('all');
  }

  // `visible` is newest-first, so each day's rows are already together.
  const days = useMemo(() => {
    const groups: { date: string; rows: Transaction[] }[] = [];
    for (const tx of visible.slice(0, limit)) {
      const last = groups[groups.length - 1];
      if (last?.date === tx.date) last.rows.push(tx);
      else groups.push({ date: tx.date, rows: [tx] });
    }
    return groups;
  }, [visible, limit]);

  const open = useCallback((tx: Transaction) => setMode({ kind: 'open', tx }), []);

  async function onDelete(tx: Transaction) {
    const message = tx.transferGroupId
      ? 'Delete both legs of this transfer?'
      : 'Delete this transaction?';
    if (!window.confirm(message)) return;
    await deleteTransaction(tx.id);
    closeForm();
    showToast(tx.transferGroupId ? 'Transfer deleted' : 'Transaction deleted');
  }

  function closeForm() {
    setMode({ kind: 'list' });
  }
  useBackClose(mode.kind !== 'list', closeForm);

  if (mode.kind === 'open') {
    const { tx } = mode;
    return tx.transferGroupId ? (
      <TransferDetail
        tx={tx}
        transactions={transactions ?? []}
        accounts={accounts}
        symbol={symbol}
        onDelete={() => void onDelete(tx)}
        onDone={closeForm}
      />
    ) : (
      <TransactionForm
        accounts={accounts}
        tx={tx}
        onDone={closeForm}
        onDelete={() => void onDelete(tx)}
      />
    );
  }
  if (mode.kind === 'transfer') {
    return <TransferForm accounts={accounts} onDone={closeForm} />;
  }

  return (
    <section>
      <div className="screen-head">
        <h2>Transactions</h2>
        <div className="screen-actions">
          <button
            className="btn-primary"
            disabled={accounts.length === 0}
            onClick={openQuickAdd}
          >
            Add transaction
          </button>
          <button
            className="secondary"
            disabled={accounts.length < 2}
            onClick={() => setMode({ kind: 'transfer' })}
          >
            Transfer
          </button>
        </div>
      </div>

      <div className="filters">
        <div className="filter-field filter-search">
          <label htmlFor="filter-search">Search</label>
          <input
            id="filter-search"
            type="search"
            placeholder="Note, category, account or amount"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label htmlFor="filter-account">Account</label>
          <select
            id="filter-account"
            value={filterAccount === 'all' ? 'all' : String(filterAccount)}
            onChange={(e) =>
              setFilterAccount(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
          >
            <option value="all">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="filter-field">
          <label htmlFor="filter-month">Month</label>
          <select
            id="filter-month"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
          >
            <option value="all">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {transactions === null ? (
        <p className="placeholder">Loading…</p>
      ) : transactions.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No transactions yet"
          hint={
            accounts.length === 0
              ? 'Add an account first, then log your spending and income here.'
              : 'Log your first expense or income to see it here.'
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No matching transactions"
          hint="Nothing fits the current search and filters."
          actionLabel={filtering ? 'Clear filters' : undefined}
          onAction={filtering ? clearFilters : undefined}
        />
      ) : (
        days.map((day) => (
          <section key={day.date}>
            <h3 className="day-header">{formatDay(day.date)}</h3>
            <ul className="card-list">
              {day.rows.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  tx={tx}
                  categories={categories}
                  symbol={symbol}
                  account={showAccount ? accountName(tx.accountId) : undefined}
                  onOpen={open}
                />
              ))}
            </ul>
          </section>
        ))
      )}
      {visible.length > limit && <ShowOlder onShow={() => setLimit((n) => n + PAGE)} />}
    </section>
  );
}
