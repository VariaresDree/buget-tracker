import { useMemo, useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import type { AccountType } from '../../db/db';
import { addAccount, updateAccount, type Account } from '../../db/repo';
import { refreshAccounts } from '../../hooks/useAccounts';
import { currencyOptions } from '../../lib/currency';
import { todayISO } from '../../lib/dates';
import { parseAmountInput } from '../../lib/money';
import { ACCOUNT_TYPE_LABELS } from './accountTypes';
import FormHeader from '../common/FormHeader';
import FieldError, { useFieldError } from '../common/FieldError';
import { showToast, useAppStore } from '../../store/useAppStore';

interface Props {
  account?: Account;
  onDone: () => void;
  /** Offered when editing. */
  onDelete?: () => void;
}

export default function AccountForm({ account, onDone, onDelete }: Props) {
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'cash');
  const main = useAppStore((s) => s.settings.currencyCode);
  const [currency, setCurrency] = useState(account?.currency ?? main);
  const currencies = useMemo(() => currencyOptions(main), [main]);
  const [balanceInput, setBalanceInput] = useState(
    account ? (account.startingBalance / 100).toFixed(2) : '',
  );
  const [goalInput, setGoalInput] = useState(
    account?.goal == null ? '' : (account.goal / 100).toFixed(2),
  );
  const [goalBy, setGoalBy] = useState(account?.goalBy ?? '');
  const canSave = type !== 'credit'; // what a card holds is owed, not saved
  const { error, fail, invalid } = useFieldError();
  const [busy, run] = useBusy();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(save);
  }

  async function save() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      fail('account-name', 'Name is required.');
      return;
    }
    const startingBalance =
      balanceInput.trim() === '' ? 0 : parseAmountInput(balanceInput);
    if (startingBalance === null) {
      fail('account-balance', 'Enter a valid starting balance.');
      return;
    }
    const goal = canSave && goalInput.trim() !== '' ? parseAmountInput(goalInput) : null;
    if (canSave && goalInput.trim() !== '' && (goal === null || goal <= 0)) {
      fail('account-goal', 'Enter an amount, or leave it empty for no goal.');
      return;
    }
    // One that has passed since it was set doesn't get in the way of other changes.
    if (goal !== null && goalBy !== '' && goalBy !== account?.goalBy && goalBy <= todayISO()) {
      fail('account-goal-by', 'Choose a later date, or leave it empty.');
      return;
    }
    // The main one is stored as "main", so it follows a change in Settings.
    const fields = {
      name: trimmedName, type, startingBalance, currency: currency === main ? null : currency,
      goal, goalBy: goal === null || goalBy === '' ? null : goalBy,
    };
    if (account) await updateAccount(account.id, fields);
    else await addAccount(fields);
    await refreshAccounts();
    showToast(account ? 'Account updated' : 'Account saved');
    onDone();
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title={account ? 'Edit account' : 'Add account'} onBack={onDone} />
      <label htmlFor="account-name">Name</label>
      <input
        id="account-name" {...invalid('account-name')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <FieldError error={error} field="account-name" />
      <label htmlFor="account-type">Type</label>
      <select
        id="account-type"
        value={type}
        onChange={(e) => setType(e.target.value as AccountType)}
      >
        {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <label htmlFor="account-currency">Currency</label>
      <select
        id="account-currency"
        value={currency}
        onChange={(e) => setCurrency(e.target.value)}
      >
        {currencies.map(([code, label]) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </select>
      {account && currency !== (account.currency ?? main) && (
        <p className="helper-text">Amounts keep their numbers. Nothing is converted.</p>
      )}
      <label htmlFor="account-balance">Starting balance</label>
      <input
        id="account-balance" {...invalid('account-balance')}
        inputMode="decimal"
        placeholder="0.00"
        value={balanceInput}
        onChange={(e) => setBalanceInput(e.target.value)}
      />
      <FieldError error={error} field="account-balance" />
      {canSave && (
        <>
          <label htmlFor="account-goal">Savings goal (optional)</label>
          <input
            id="account-goal" {...invalid('account-goal')}
            inputMode="decimal"
            placeholder="No goal"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
          />
          <FieldError error={error} field="account-goal" />
          <p className="helper-text">
            How much you want this account to hold. Home shows how close it is.
          </p>
          <label htmlFor="account-goal-by">Reach it by (optional)</label>
          <input
            id="account-goal-by" {...invalid('account-goal-by')}
            type="date"
            value={goalBy}
            onChange={(e) => setGoalBy(e.target.value)}
          />
          <FieldError error={error} field="account-goal-by" />
        </>
      )}
      <div className="form-actions sticky-actions">
        {onDelete && (
          <button type="button" className="danger push-start" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        )}
        <button type="button" className="secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
