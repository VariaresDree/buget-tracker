import { useState, type FormEvent } from 'react';
import { useAppStore } from '../../store/useAppStore';
import FieldError, { useFieldError } from '../common/FieldError';
import PassphraseInput from '../common/PassphraseInput';
import TreasuryScene from '../common/TreasuryScene';
import VaultOwl from '../common/VaultOwl';

export default function UnlockScreen() {
  const unlock = useAppStore((s) => s.unlock);
  const [passphrase, setPassphrase] = useState('');
  const { error, fail, invalid } = useFieldError();
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const ok = await unlock(passphrase);
      if (!ok) {
        setPassphrase('');
        fail('unlock-passphrase', 'Wrong passphrase.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lock-screen">
      <TreasuryScene />
      {/* The keeper wakes up when someone starts typing. */}
      <VaultOwl size={128} asleep={passphrase === '' && !busy} />
      <h1>Unlock</h1>
      <form onSubmit={onSubmit}>
        <label htmlFor="unlock-passphrase">Passphrase</label>
        <PassphraseInput
          id="unlock-passphrase" {...invalid('unlock-passphrase')}
          autoComplete="current-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        <FieldError error={error} field="unlock-passphrase" />
        <button type="submit" disabled={busy}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}
