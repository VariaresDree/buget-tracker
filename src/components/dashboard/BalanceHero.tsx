import { formatMoney } from '../../lib/money';
import Amount from '../common/Amount';
import TreasuryScene from '../common/TreasuryScene';
import TotalTiles from './TotalTiles';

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
      <TotalTiles income={income} expense={expense} symbol={symbol} />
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
