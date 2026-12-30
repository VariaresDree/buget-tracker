import { ArrowDownLeft, ArrowUpRight, Scale } from 'lucide-react';
import Amount from '../common/Amount';

interface Props {
  /** null = still loading. */
  income: number | null;
  expense: number | null;
  symbol: string;
}

/** What came in, what was spent, and the difference. */
export default function TotalTiles({ income, expense, symbol }: Props) {
  return (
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
  );
}
