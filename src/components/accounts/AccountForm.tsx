import { useMemo, useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import type { AccountType } from '../../db/db';
import { addAccount, updateAccount, type Account } from '../../db/repo';
import { refreshAccounts } from '../../hooks/useAccounts';
import { currencyOptions } from '../../lib/currency';
import { parseAmountInput } from '../../lib/money';
import { ACCOUNT_TYPE_LABELS } from './accountTypes';
import FormHeader from '../common/FormHeader';
import FieldError, { useFieldError } from '../common/FieldError';
import { showToast, useAppStore } from '../../store/useAppStore';

interface Props {
  account?: Account;
  onDone: () => void;
}

export default function AccountForm({ account, onDone }: Props) {
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'cash');
  const main = useAppStore((s) => s.settings.currencyCode);
  const [currency, setCurrency] = useState(account?.currency ?? main);
  const currencies = useMemo(() => currencyOptions(main), [main]);
  const [balanceInput, setBalanceInput] = useState(
    account ? (account.startingBalance / 100).toFixed(2) : '',
  );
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
    // The main one is stored as "main", so it follows a change in Settings.
    const fields = {
      name: trimmedName, type, startingBalance, currency: currency === main ? null : currency,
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
      <div className="form-actions">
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
