import { memo } from 'react';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import type { Category, Transaction } from '../../db/repo';
import { formatMoney } from '../../lib/money';
import CategoryAvatar from '../categories/CategoryAvatar';

interface Props {
  tx: Transaction;
  categories: Category[];
  symbol: string;
  /** Its account's name, where the list mixes several. */
  account?: string;
  onOpen: (tx: Transaction) => void;
}

/** Memoized: drawing more of a long list leaves the rows already there alone. */
export default memo(function TransactionRow({ tx, categories, symbol, account, onOpen }: Props) {
  const category = categories.find((c) => c.id === tx.categoryId);
  const isTransfer = Boolean(tx.transferGroupId);
  return (
    <li className="tap-row">
      {/* The whole row opens it; Delete is inside. */}
      <button type="button" onClick={() => onOpen(tx)}>
        {isTransfer ? (
          <span className="row-avatar" aria-hidden="true">
            <ArrowLeftRight size={20} strokeWidth={1.75} />
          </span>
        ) : (
          <CategoryAvatar category={category} categories={categories} />
        )}
        <span className="row-main">
          <strong>
            {isTransfer
              ? tx.amount < 0
                ? 'Transfer out'
                : 'Transfer in'
              : (category?.name ?? 'Uncategorized')}
          </strong>
          {(account || tx.note) && (
            <span className="muted">
              {account && <span>{account}</span>}
              {account && tx.note && ' · '}
              {tx.note && <span>{tx.note}</span>}
            </span>
          )}
        </span>
        <span className={tx.amount >= 0 ? 'amount income' : 'amount'}>
          {formatMoney(tx.amount, symbol)}
        </span>
        <ChevronRight size={18} className="row-chevron" aria-hidden="true" />
      </button>
    </li>
  );
});
