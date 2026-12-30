import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatMoney } from '../../lib/money';

interface Props {
  name: string;
  color: string;
  spent: number;
  cap: number | null;
  remaining: number | null;
  over: boolean;
  symbol: string;
  /** Rows for the specific categories inside this one, folded away until asked for. */
  children?: ReactNode;
  /** How many rows that is. */
  inside?: number;
}

export default function BudgetBar({
  name, color, spent, cap, remaining, over, symbol, children, inside,
}: Props) {
  const pct = cap === null || cap === 0 ? 0 : Math.min(100, (spent / cap) * 100);
  const near = !over && pct >= 80;

  const status =
    cap === null ? (
      <span className="muted no-cap">No cap</span>
    ) : (
      <span className={over ? 'form-error' : 'muted'}>
        {over
          ? `Over by ${formatMoney(-(remaining ?? 0), symbol)}`
          : `${formatMoney(remaining ?? 0, symbol)} left`}
        {near && (remaining === 0 ? ' · cap reached' : ` · ${Math.floor(pct)}% used`)}
      </span>
    );

  return (
    <li className={over ? 'budget-row over' : 'budget-row'}>
      <div className="budget-row-top">
        <strong>
          <span className="color-dot" style={{ background: color }} />
          {name}
        </strong>
        <span>
          <span className="amount">{formatMoney(spent, symbol)}</span>
          {cap !== null && <span className="muted"> of {formatMoney(cap, symbol)}</span>}
        </span>
      </div>
      {cap !== null && (
        <div
          className="budget-track"
          role="progressbar"
          aria-valuenow={Math.round(pct)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${name} budget used`}
        >
          {/* scaleX keeps the animation on the compositor (no layout) */}
          <div
            className={`budget-fill ${over ? 'over' : near ? 'near' : ''}`}
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>
      )}
      {children ? (
        <details className="budget-inside">
          <summary>
            {status}
            <span className="inside-count">
              {inside} inside
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </summary>
          {children}
        </details>
      ) : (
        status
      )}
    </li>
  );
}
