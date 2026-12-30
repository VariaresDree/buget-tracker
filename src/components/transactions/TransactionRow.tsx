import { Fragment, memo } from 'react';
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
  /** Set for a transfer shown as one line: "Wallet → Bank". */
  route?: string;
  /** What arrived, when that isn't simply the amount sent. */
  received?: string;
  onOpen: (tx: Transaction) => void;
}

/** Memoized: drawing more of a long list leaves the rows already there alone. */
export default memo(function TransactionRow({
  tx, categories, symbol, account, route, received, onOpen,
}: Props) {
  const category = categories.find((c) => c.id === tx.categoryId);
  const isTransfer = Boolean(tx.transferGroupId);
  const details = [route ? 'Transfer' : account, received, tx.note].filter(Boolean);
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
            {route ??
              (isTransfer
                ? tx.amount < 0
                  ? 'Transfer out'
                  : 'Transfer in'
                : (category?.name ?? 'Uncategorized'))}
          </strong>
          {details.length > 0 && (
            <span className="muted">
              {details.map((detail, i) => (
                <Fragment key={i}>
                  {i > 0 && ' · '}
                  <span>{detail}</span>
                </Fragment>
              ))}
            </span>
          )}
        </span>
        {/* Money moved between accounts is neither earned nor spent. */}
        <span className={tx.amount >= 0 && !isTransfer ? 'amount income' : 'amount'}>
          {formatMoney(route ? Math.abs(tx.amount) : tx.amount, symbol)}
        </span>
        <ChevronRight size={18} className="row-chevron" aria-hidden="true" />
      </button>
    </li>
  );
});
