import { useMemo, useState } from 'react';
import { ChevronRight, Wallet } from 'lucide-react';
import { deleteAccount, type Account } from '../../db/repo';
import { refreshAccounts, useAccounts } from '../../hooks/useAccounts';
import { computeBalances } from '../../lib/balances';
import { useSymbolOf } from '../../hooks/useSymbolOf';
import { showToast, useAppStore } from '../../store/useAppStore';
import Amount from '../common/Amount';
import EmptyState from '../common/EmptyState';
import { ACCOUNT_ICONS } from '../dashboard/AccountChips';
import StarterPicker from '../onboarding/StarterPicker';
import AccountForm from './AccountForm';
import { ACCOUNT_TYPE_LABELS } from './accountTypes';
import { useBackClose } from '../../hooks/useBackClose';

type Mode = 'list' | 'add' | 'starter' | { editId: number };

export default function AccountsScreen() {
  const accounts = useAccounts();
  // [] while still loading — don't flash the empty state before data arrives.
  const loaded = useAppStore((s) => s.accounts !== null);
  const symbolOf = useSymbolOf();
  const [mode, setMode] = useState<Mode>('list');
  useBackClose(mode !== 'list', () => setMode('list'));
  const transactions = useAppStore((s) => s.transactions);

  const balances = useMemo(
    () => transactions && computeBalances(accounts, transactions),
    [accounts, transactions],
  );

  async function onDelete(account: Account) {
    if (!window.confirm(`Delete ${account.name} with all its transactions and recurring ones?`)) return;
    await deleteAccount(account.id);
    await refreshAccounts();
    setMode('list');
    showToast('Account deleted');
  }

  if (mode === 'add') {
    return <AccountForm onDone={() => setMode('list')} />;
  }
  if (mode === 'starter') {
    return <StarterPicker
        onDone={() => setMode('list')}
        onBack={() => setMode('list')}
      />;
  }
  if (typeof mode === 'object') {
    const account = accounts.find((a) => a.id === mode.editId);
    // Gone (a sync can remove it): fall through to the list, not a blank form.
    if (account) {
      return (
        <AccountForm
          account={account}
          onDone={() => setMode('list')}
          onDelete={() => void onDelete(account)}
        />
      );
    }
  }

  return (
    <section>
      <div className="screen-head" data-kicker="Treasury Pouches">
        <h2>Accounts</h2>
        {/* When empty, the empty-state CTA is the single primary action. */}
        {accounts.length > 0 && (
          <button className="btn-primary" onClick={() => setMode('add')}>
            Add account
          </button>
        )}
      </div>
      {!loaded ? null : accounts.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No accounts yet"
          hint="Add your cash, e-wallet, bank, or credit card to start tracking balances."
          actionLabel="Add account"
          onAction={() => setMode('add')}
          secondaryLabel="Use a starter set"
          onSecondary={() => setMode('starter')}
        />
      ) : (
        <ul className="card-list">
          {accounts.map((account) => {
            const Icon = ACCOUNT_ICONS[account.type];
            return (
              <li key={account.id} className="tap-row">
                {/* The whole row opens it; Delete is inside. */}
                <button type="button" onClick={() => setMode({ editId: account.id })}>
                  <span className="row-avatar" aria-hidden="true">
                    <Icon size={20} strokeWidth={1.75} />
                  </span>
                  <span className="row-main">
                    <strong>{account.name}</strong>
                    <span className="muted">{ACCOUNT_TYPE_LABELS[account.type]}</span>
                  </span>
                  <span className="amount">
                    <Amount value={balances?.get(account.id) ?? null} symbol={symbolOf(account.id)} />
                  </span>
                  <ChevronRight size={18} className="row-chevron" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
