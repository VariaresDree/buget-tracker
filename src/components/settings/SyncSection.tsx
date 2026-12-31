import { useState, type FormEvent } from 'react';
import { signIn, signOut, signUp } from '../../sync/auth';
import { isSyncConfigured } from '../../sync/client';
import { useAppStore } from '../../store/useAppStore';
import { useBusy } from '../../hooks/useBusy';
import FieldError, { useFieldError } from '../common/FieldError';
import PassphraseInput from '../common/PassphraseInput';

export default function SyncSection() {
  const syncEmail = useAppStore((s) => s.syncEmail);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const syncFailing = useAppStore((s) => s.syncFailing);
  const lastSyncedAt = useAppStore((s) => s.lastSyncedAt);
  const syncVersion = useAppStore((s) => s.syncVersion);
  const refreshSyncEmail = useAppStore((s) => s.refreshSyncEmail);
  const runSync = useAppStore((s) => s.runSync);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isSyncConfigured()) {
    return (
      <>
        <h3 className="section-title">Sync</h3>
        <p className="muted">Sync isn’t configured on this build.</p>
      </>
    );
  }

  async function authenticate(mode: 'in' | 'up', e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === 'up') {
        await signUp(email, password);
        setNotice('Account created. If email confirmation is on, confirm then sign in.');
      } else {
        await signIn(email, password);
      }
      await refreshSyncEmail();
      if (useAppStore.getState().syncEmail) {
        setPassword('');
        await runSync();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function onSignOut() {
    await signOut();
    await refreshSyncEmail();
  }

  return (
    <>
      <h3 className="section-title">Sync</h3>
      {syncEmail ? (
        <div className="sync-status">
          <p className="muted">
            Signed in as <strong>{syncEmail}</strong>.
          </p>
          <p className="muted">
            {syncStatus === 'syncing'
              ? 'Syncing…'
              : syncStatus === 'passphrase'
                ? 'Paused.'
                : syncStatus === 'error'
                ? 'Last sync failed — will retry.'
                : lastSyncedAt
                  ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}, copy ${syncVersion}.`
                  : 'Not synced yet.'}
          </p>
          {syncStatus === 'idle' && lastSyncedAt && (
            <p className="muted">Devices showing the same copy number have the same data.</p>
          )}
          {syncStatus === 'passphrase' && <ChooseCopy />}
          <div className="backup-actions">
            <button
              className="secondary"
              onClick={() => void runSync()}
              disabled={syncStatus === 'syncing'}
            >
              Sync now
            </button>
            <button className="secondary" onClick={() => void onSignOut()}>
              Sign out
            </button>
          </div>
        </div>
      ) : (
        <form className="panel-form" onSubmit={(e) => authenticate('in', e)}>
          {syncFailing && (
            <p className="form-error">
              We couldn’t reach the sync server to renew your sign-in, so nothing is syncing. Your
              data on this device is not affected.
            </p>
          )}
          <p className="muted">
            Sign in to sync your encrypted vault across devices. Your vault
            passphrase is separate and never leaves this device.
          </p>
          <label htmlFor="sync-email">Email</label>
          <input id="sync-email" type="email" autoComplete="email"
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="sync-password">Account password</label>
          <PassphraseInput id="sync-password" what="password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="muted">{notice}</p>}
          <div className="backup-actions">
            <button type="submit" className="btn-primary" disabled={busy}>Sign in</button>
            <button type="button" className="secondary" disabled={busy}
              onClick={(e) => void authenticate('up', e)}>
              Create account
            </button>
          </div>
        </form>
      )}
    </>
  );
}

/**
 * Shown when the synced copy has a different passphrase than this device. They can't
 * be merged without both, so the user picks one, seeing what each side holds.
 */
function ChooseCopy() {
  const openSyncedVault = useAppStore((s) => s.openSyncedVault);
  const keepThisDevice = useAppStore((s) => s.keepThisDevice);
  const updatedAt = useAppStore((s) => s.syncedCopy?.updatedAt);
  const count = useAppStore((s) => s.transactions?.length ?? 0);
  const [passphrase, setPassphrase] = useState('');
  const { error, fail, invalid } = useFieldError();
  const [busy, run] = useBusy();

  const here = `${count.toLocaleString()} transaction${count === 1 ? '' : 's'}`;
  const changed = updatedAt
    ? `last changed ${new Date(updatedAt).toLocaleDateString(undefined, { dateStyle: 'long' })}`
    : null;

  function onKeep() {
    const which = changed ? `The synced copy (${changed})` : 'The synced copy';
    if (
      window.confirm(
        `Replace the synced copy with the ${here} on this device? ${which} can’t be brought back.`,
      )
    ) {
      void run(keepThisDevice);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      count > 0 &&
      !window.confirm(
        `Replace the ${here} on this device with the synced copy? What is here now can be restored under Backup.`,
      )
    ) {
      return;
    }
    void run(async () => {
      try {
        await openSyncedVault(passphrase);
      } catch {
        fail('synced-passphrase', 'That passphrase does not open the synced copy.');
      }
    });
  }

  return (
    <>
      <p className="muted">
        This device and your synced copy have different passphrases, so they can’t be combined.
        Choose which one to keep.
      </p>
      <div className="copy-choice">
        <h4>This device</h4>
        <p className="muted">
          {here}. Keeping it uploads it in place of the synced copy. Your other devices will ask for
          this device’s passphrase.
        </p>
        <button type="button" className="secondary" disabled={busy} onClick={onKeep}>
          Keep this device’s data
        </button>
      </div>
      <form className="copy-choice" onSubmit={onSubmit}>
        <h4>Synced copy</h4>
        <p className="muted">
          {changed && `${changed[0].toUpperCase()}${changed.slice(1)}. `}Using it replaces what is on
          this device.
        </p>
        <label htmlFor="synced-passphrase">Passphrase of the synced copy</label>
        <PassphraseInput
          id="synced-passphrase"
          {...invalid('synced-passphrase')}
          autoComplete="off"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        <FieldError error={error} field="synced-passphrase" />
        <button type="submit" className="secondary" disabled={busy || passphrase === ''}>
          Use the synced copy
        </button>
      </form>
    </>
  );
}
