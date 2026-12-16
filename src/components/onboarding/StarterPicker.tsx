import { useState, type FormEvent } from 'react';
import { STARTER_ACCOUNTS, seedAccounts } from '../../lib/presets';
import { ACCOUNT_ICONS } from '../dashboard/AccountChips';
import { ACCOUNT_TYPE_LABELS } from '../accounts/accountTypes';
import FormHeader from '../common/FormHeader';
import { showToast } from '../../store/useAppStore';

interface Props {
  onDone: () => void;
  /** Shown as a back arrow when opened from a list screen (not in the wizard). */
  onBack?: () => void;
}

/** Checklist of starter accounts; adds the chosen ones on submit. */
export default function StarterPicker({ onDone, onBack }: Props) {
  const [selected, setSelected] = useState(() => new Set(STARTER_ACCOUNTS.map((_, i) => i)));
  const [busy, setBusy] = useState(false);

  function toggle(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await seedAccounts(STARTER_ACCOUNTS.filter((_, i) => selected.has(i)));
      showToast(`Added ${selected.size} accounts`);
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title="Starter accounts" onBack={onBack} />
      <p className="muted">
        Pick the accounts you use. Each starts at a zero balance — set the real amount anytime.
      </p>
      <ul className="card-list starter-list">
        {STARTER_ACCOUNTS.map((account, i) => {
          const Icon = ACCOUNT_ICONS[account.type];
          return (
            <li key={account.name}>
              <label className="starter-row">
                <input
                  type="checkbox"
                  checked={selected.has(i)}
                  onChange={() => toggle(i)}
                />
                <span className="row-avatar" aria-hidden="true">
                  <Icon size={20} strokeWidth={1.75} />
                </span>
                <div className="row-main">
                  <strong>{account.name}</strong>
                  <span className="muted">{ACCOUNT_TYPE_LABELS[account.type]}</span>
                </div>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="form-actions">
        <button type="button" className="secondary" onClick={onDone}>
          Skip
        </button>
        <button type="submit" className="btn-primary" disabled={busy || selected.size === 0}>
          {busy ? 'Adding…' : `Add selected (${selected.size})`}
        </button>
      </div>
    </form>
  );
}
