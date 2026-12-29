import { ArrowDownLeft, ArrowUpRight, Scale } from 'lucide-react';
import { formatMoney } from '../../lib/money';
import Amount from '../common/Amount';
import TreasuryScene from '../common/TreasuryScene';

interface Props {
  /** null = still loading. */
  totalBalance: number | null;
  income: number | null;
  expense: number | null;
  symbol: string;
  /** Accounts in other currencies, which can't be added to the total. */
  others: { code: string; symbol: string; balance: number; spent: number }[];
}

/** Leads the dashboard with the number people open the app to see. */
export default function BalanceHero({ totalBalance, income, expense, symbol, others }: Props) {
  return (
    <section className="balance-hero" aria-label="Total balance">
      <TreasuryScene />
      <span className="hero-label">Total balance</span>
      <span className="hero-amount"><Amount value={totalBalance} symbol={symbol} /></span>
      <div className="hero-pills">
        <span className="hero-pill income">
          <ArrowDownLeft size={16} aria-hidden="true" />
          <span>Income</span>
          <span className="amount"><Amount value={income} symbol={symbol} /></span>
        </span>
        <span className="hero-pill expense">
          <ArrowUpRight size={16} aria-hidden="true" />
          <span>Spent</span>
          <span className="amount"><Amount value={expense} symbol={symbol} /></span>
        </span>
        <span className="hero-pill">
          <Scale size={16} aria-hidden="true" />
          <span>Net</span>
          <span className="amount">
            <Amount
              value={income === null || expense === null ? null : income - expense}
              symbol={symbol}
            />
          </span>
        </span>
      </div>
      {others.length > 0 && (
        <ul className="hero-others">
          {others.map((other) => (
            <li key={other.code}>
              <span className="pill">{other.code}</span>
              <span className="amount">{formatMoney(other.balance, other.symbol)}</span>
              {other.spent > 0 && (
                <span className="muted">{formatMoney(other.spent, other.symbol)} spent</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
