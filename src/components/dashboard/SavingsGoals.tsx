import type { Account } from '../../db/repo';
import { useCelebrate } from '../../hooks/useCelebrate';
import { formatDay, todayISO } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { goalStatus } from '../../lib/savingsGoal';
import { useAppStore } from '../../store/useAppStore';
import Amount from '../common/Amount';

interface Props {
  accounts: Account[];
  balances: Map<number, number>;
  symbolOf: (accountId: number) => string;
}

/** Accounts being filled up to a goal. Their balance is the progress: nothing else to log. */
export default function SavingsGoals({ accounts, balances, symbolOf }: Props) {
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const goals = accounts
    .filter((a) => a.goal !== null)
    .map((a) => {
      const balance = balances.get(a.id) ?? 0;
      return { ...a, goal: a.goal!, balance, ...goalStatus(balance, a.goal!, a.goalBy, todayISO()) };
    });
  useCelebrate(goals.filter((g) => g.reached).map((g) => `Goal reached: ${g.name}`));
  if (goals.length === 0) return null;

  return (
    <section>
      <div className="tracker-head">
        <h3 className="section-title">Savings goals</h3>
        <button type="button" className="text-btn" onClick={() => setActiveTab('accounts')}>
          Edit in Accounts
        </button>
      </div>
      <ul className="card-list budget-list" aria-label="Savings goals">
        {goals.map((g) => {
          const symbol = symbolOf(g.id);
          return (
            <li key={g.id}>
              <div className="budget-row-top">
                <strong>{g.name}</strong>
                <span>
                  <span className="amount">
                    <Amount value={g.balance} symbol={symbol} />
                  </span>
                  <span className="muted"> of {formatMoney(g.goal, symbol)}</span>
                </span>
              </div>
              <div
                className="budget-track"
                role="progressbar"
                aria-valuenow={g.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${g.name} goal`}
              >
                <div className="budget-fill goal" style={{ transform: `scaleX(${g.percent / 100})` }} />
              </div>
              {g.reached ? (
                <span className="goal-reached">Goal reached</span>
              ) : (
                <span className={g.overdue ? 'form-error' : 'muted'}>
                  {g.percent}% · {formatMoney(g.left, symbol)} to go
                  {g.goalBy && ` · ${g.overdue ? 'was due' : 'due'} ${formatDay(g.goalBy)}`}
                </span>
              )}
              {g.aMonth !== null && (
                <span className="muted">
                  {formatMoney(g.aMonth, symbol)} a month gets you there in time
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
