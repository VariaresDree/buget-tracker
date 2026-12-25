import type { Account, Transaction } from '../../db/repo';
import { formatDay } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import FormHeader from '../common/FormHeader';

interface Props {
  /** Either leg; its counterpart is looked up in `transactions`. */
  tx: Transaction;
  transactions: Transaction[];
  accounts: Account[];
  symbolOf: (accountId: number | null) => string;
  onDelete: () => void;
  onDone: () => void;
}

/** A transfer can't be edited, only looked at or deleted as a pair. */
export default function TransferDetail({
  tx, transactions, accounts, symbolOf, onDelete, onDone,
}: Props) {
  const legs = transactions.filter((t) => t.transferGroupId === tx.transferGroupId);
  const sent = legs.find((t) => t.amount < 0);
  const received = legs.find((t) => t.amount >= 0);
  const money = (leg = tx) => formatMoney(Math.abs(leg.amount), symbolOf(leg.accountId));
  const accountOf = (leg?: Transaction) =>
    accounts.find((a) => a.id === leg?.accountId)?.name ?? 'Unknown account';

  return (
    <section className="panel-form">
      <FormHeader title="Transfer" onBack={onDone} />
      <dl className="detail-list">
        {money(sent) === money(received) ? (
          <>
            <dt>Amount</dt>
            <dd className="amount">{money()}</dd>
          </>
        ) : (
          <>
            <dt>Sent</dt>
            <dd className="amount">{money(sent)}</dd>
            <dt>Received</dt>
            <dd className="amount">{money(received)}</dd>
          </>
        )}
        <dt>From</dt>
        <dd>{accountOf(sent)}</dd>
        <dt>To</dt>
        <dd>{accountOf(received)}</dd>
        <dt>Date</dt>
        <dd>{formatDay(tx.date)}</dd>
        {tx.note && (
          <>
            <dt>Note</dt>
            <dd>{tx.note}</dd>
          </>
        )}
      </dl>
      <div className="form-actions">
        <button type="button" className="danger" onClick={onDelete}>
          Delete
        </button>
      </div>
    </section>
  );
}
