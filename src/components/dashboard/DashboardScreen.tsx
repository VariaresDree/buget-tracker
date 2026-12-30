import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight, Target } from 'lucide-react';
import type { Category } from '../../db/repo';
import { useAccounts } from '../../hooks/useAccounts';
import { useBackClose } from '../../hooks/useBackClose';
import { useCategories } from '../../hooks/useCategories';
import { useSymbolOf } from '../../hooks/useSymbolOf';
import { computeBalances } from '../../lib/balances';
import { budgetPlan } from '../../lib/budgetPlan';
import { budgetRows, categorySpend, monthTotals } from '../../lib/budgets';
import { groupCategories, rollUpSpend } from '../../lib/categoryTree';
import { pieData } from '../../lib/charts';
import { currencySymbol, isForeign, mainSpending } from '../../lib/currency';
import { addMonths, formatMonth, monthOf, todayISO } from '../../lib/dates';
import { mayLeave, useAppStore } from '../../store/useAppStore';
import EmptyState from '../common/EmptyState';
import AccountChips from './AccountChips';
import BackupNudge from './BackupNudge';
import BalanceHero from './BalanceHero';
import BudgetBar from './BudgetBar';
import BudgetPlanner from './BudgetPlanner';
import ComingUp from './ComingUp';
import DailyTracker from './DailyTracker';
import MonthlyTrend from './MonthlyTrend';
import SavingsGoals from './SavingsGoals';
import SpendingPie from './SpendingPie';
import TrophyStrip from './TrophyStrip';
import YearReview from './YearReview';

export default function DashboardScreen() {
  const categories = useCategories();
  const categoriesLoaded = useAppStore((s) => s.categories !== null);
  const accounts = useAccounts();
  const symbol = useAppStore((s) => s.settings.currencySymbol);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const [month, setMonth] = useState(() => monthOf(todayISO()));
  const main = useAppStore((s) => s.settings.currencyCode);
  const symbolOf = useSymbolOf();
  const allTransactions = useAppStore((s) => s.transactions);
  // Budgets, charts and totals are in the main currency, so they count only that.
  const transactions = useMemo(
    () => allTransactions && mainSpending(allTransactions, accounts, main),
    [allTransactions, accounts, main],
  );
  const accountsLoaded = useAppStore((s) => s.accounts !== null);

  const spend = useMemo(
    () => categorySpend(transactions ?? [], month),
    [transactions, month],
  );
  const totals = useMemo(
    () => transactions && monthTotals(transactions, month),
    [transactions, month],
  );
  const rolled = useMemo(() => rollUpSpend(categories, spend), [categories, spend]);
  // General categories report everything inside them; specific ones their own.
  const rowById = useMemo(() => {
    const active = categories.filter((c) => !c.archived);
    const rows = budgetRows(active, new Map([...spend, ...rolled]));
    return new Map(rows.map((r) => [r.categoryId, r]));
  }, [categories, spend, rolled]);
  // A category with no cap and no spending this month has nothing to report.
  const shown = useMemo(() => {
    const hasNews = (c: Category) => {
      const row = rowById.get(c.id);
      return row !== undefined && (row.cap !== null || row.spent > 0);
    };
    return groupCategories(categories)
      .map((g) => ({ ...g, children: g.children.filter(hasNews) }))
      .filter((g) => g.children.length > 0 || hasNews(g.category));
  }, [categories, rowById]);
  const uncategorized = rolled.get(null) ?? 0;
  const balances = useMemo(
    () => allTransactions && computeBalances(accounts, allTransactions),
    [accounts, allTransactions],
  );
  const totalBalance = useMemo(
    () =>
      balances && accountsLoaded
        ? accounts.reduce((sum, a) => (isForeign(a, main) ? sum : sum + balances.get(a.id)!), 0)
        : null,
    [accounts, accountsLoaded, balances, main],
  );
  const others = useMemo(() => {
    const codes = new Set(accounts.filter((a) => isForeign(a, main)).map((a) => a.currency!));
    return [...codes].sort().map((code) => {
      const held = accounts.filter((a) => a.currency === code);
      const rows = (allTransactions ?? []).filter((t) => held.some((a) => a.id === t.accountId));
      return {
        code,
        symbol: currencySymbol(code),
        balance: held.reduce((sum, a) => sum + (balances?.get(a.id) ?? 0), 0),
        spent: monthTotals(rows, month).expense,
      };
    });
  }, [accounts, allTransactions, balances, main, month]);
  const slices = useMemo(() => pieData(categories, rolled), [categories, rolled]);
  const hasBudgets = categories.some((c) => c.monthlyCap !== null);
  const [panel, setPanel] = useState<'budgets' | 'year' | null>(null);
  function closePanel() {
    if (!mayLeave()) return false;
    setPanel(null);
    return true;
  }
  useBackClose(panel !== null, closePanel);

  function barProps({ id, name, color }: Category) {
    const { spent, cap, remaining, over } = rowById.get(id)!;
    return { name, color, spent, cap, remaining, over, symbol };
  }

  if (panel === 'budgets' && transactions) {
    return (
      <BudgetPlanner
        categories={categories}
        transactions={transactions}
        symbol={symbol}
        onDone={closePanel}
      />
    );
  }

  if (panel === 'year' && transactions) {
    return (
      <YearReview
        transactions={transactions}
        categories={categories}
        month={month}
        symbol={symbol}
        onlyMain={others.length > 0 ? main : null}
        onMonth={(chosen) => {
          flushSync(() => {
            setMonth(chosen);
            setPanel(null);
          });
          // Closing puts Home back where it was left; a month just chosen starts at its top.
          document.documentElement.scrollTop = 0;
        }}
        onDone={closePanel}
      />
    );
  }

  return (
    <section>
      <div className="screen-head" data-kicker="Monthly Chronicle">
        <h2>Home</h2>
        <div className="month-nav">
          <button
            className="icon-btn"
            aria-label="Previous month"
            onClick={() => setMonth((m) => addMonths(m, -1))}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="month-label">{formatMonth(month)}</span>
          <button
            className="icon-btn"
            aria-label="Next month"
            onClick={() => setMonth((m) => addMonths(m, 1))}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      {accounts.length > 0 && <BackupNudge />}

      <BalanceHero
        totalBalance={totalBalance}
        income={totals?.income ?? null}
        expense={totals?.expense ?? null}
        symbol={symbol}
        others={balances ? others : []}
      />

      <AccountChips accounts={accounts} balances={balances} symbolOf={symbolOf} />
      {others.length > 0 && (
        <p className="muted">Budgets and charts count {main} only.</p>
      )}

      <ComingUp categories={categories} symbolOf={symbolOf} />

      {transactions !== null && (
        <DailyTracker
          transactions={transactions}
          categories={categories}
          month={month}
          symbol={symbol}
        />
      )}

      {balances && accountsLoaded && (
        <SavingsGoals accounts={accounts} balances={balances} symbolOf={symbolOf} />
      )}

      {/* Side by side on wide screens, stacked on phones. */}
      <div className="dashboard-charts">
        <div>
          <div className="tracker-head">
            <h3 className="section-title">Budgets</h3>
            {shown.length > 0 && (
              <button type="button" className="text-btn" onClick={() => setPanel('budgets')}>
                {hasBudgets ? 'Edit budgets' : 'Set budgets'}
              </button>
            )}
          </div>
          {!categoriesLoaded || transactions === null ? null : shown.length === 0 &&
            uncategorized === 0 ? (
            rowById.size === 0 ? (
              <EmptyState
                icon={Target}
                title="No expense categories yet"
                hint="Add categories like Food or Transport to track spending against a monthly cap."
                actionLabel="Add a category"
                onAction={() => setActiveTab('categories')}
              />
            ) : (
              <EmptyState
                icon={Target}
                title="No budgets set yet"
                hint="Give a category a monthly cap to track your spending against it."
                actionLabel="Set a budget"
                onAction={() =>
                  // Nothing spent lately to plan from: they are set one by one there.
                  budgetPlan(categories, transactions, todayISO()).length > 0
                    ? setPanel('budgets')
                    : setActiveTab('categories')
                }
              />
            )
          ) : (
            <ul className="card-list budget-list" aria-label="Budgets">
              {shown.map(({ category, children }) => (
                <BudgetBar
                  key={category.id}
                  {...barProps(category)}
                  // What is logged to the general one itself makes a row of its own.
                  inside={children.length + ((spend.get(category.id) ?? 0) > 0 ? 1 : 0)}
                >
                  {children.length > 0 && (
                    <ul className="budget-sub" aria-label={`Inside ${category.name}`}>
                      {children.map((c) => (
                        <BudgetBar key={c.id} {...barProps(c)} />
                      ))}
                      {/* Logged to the general category itself, so the lines add up. */}
                      {(spend.get(category.id) ?? 0) > 0 && (
                        <BudgetBar
                          name={`Other ${category.name}`}
                          color={category.color}
                          spent={spend.get(category.id)!}
                          cap={null}
                          remaining={null}
                          over={false}
                          symbol={symbol}
                        />
                      )}
                    </ul>
                  )}
                </BudgetBar>
              ))}
              {uncategorized > 0 && (
                <BudgetBar
                  name="Uncategorized"
                  color="var(--text-dim)"
                  spent={uncategorized}
                  cap={null}
                  remaining={null}
                  over={false}
                  symbol={symbol}
                />
              )}
            </ul>
          )}
        </div>
        <div>
          <h3 className="section-title">Spending by category</h3>
          <SpendingPie slices={slices} symbol={symbol} />
          {transactions && (
            <MonthlyTrend
              transactions={transactions}
              month={month}
              symbol={symbol}
              onSelect={setMonth}
              onYear={() => setPanel('year')}
            />
          )}
        </div>
      </div>

      {allTransactions && transactions && categoriesLoaded && accountsLoaded && (
        <TrophyStrip history={allTransactions} spending={transactions} categories={categories} />
      )}
    </section>
  );
}
