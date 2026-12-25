import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import Amount from '../common/Amount';

interface Props {
  /** null = still loading. */
  totalBalance: number | null;
  income: number | null;
  expense: number | null;
  symbol: string;
}

/** Leads the dashboard with the number people open the app to see. */
export default function BalanceHero({ totalBalance, income, expense, symbol }: Props) {
  return (
    <section className="balance-hero" aria-label="Total balance">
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
      </div>
    </section>
  );
}
