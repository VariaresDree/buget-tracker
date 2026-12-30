import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  changePassphrase,
  listAccounts,
  listCategories,
  listTransactions,
} from '../../db/repo';
import {
  downloadBackup,
  getSafetySnapshot,
  restoreBackup,
  restoreSafetySnapshot,
  saveFile,
  type SafetySnapshot,
} from '../../lib/backupFile';
import { formatDay } from '../../lib/dates';
import { clearCopies, goBackTo, listCopies, type DayCopy } from '../../lib/dayCopies';
import { transactionsCsv } from '../../lib/exportCsv';
import { storageStatus } from '../../lib/persistence';
import { showToast, useAppStore, type Settings } from '../../store/useAppStore';
import SyncSection from './SyncSection';
import FieldError, { useFieldError } from '../common/FieldError';
import PassphraseInput from '../common/PassphraseInput';

const THEMES: [Settings['theme'], string][] = [
  ['system', 'Match this device'],
  ['dark', 'Astral Vault (dark)'],
  ['light', 'Liyue Golden Treasury (light)'],
];

/** "Mon, 28 Dec, 9:14 AM" */
const copyTime = ({ at, day }: DayCopy) =>
  `${formatDay(day)}, ${new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;

/** Read a File as text; prefers Blob.text, falls back to FileReader (jsdom). */
function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export default function SettingsScreen() {
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);

  const [symbol, setSymbol] = useState(settings.currencySymbol);
  const [code, setCode] = useState(settings.currencyCode);
  const [autoLock, setAutoLock] = useState(String(settings.autoLockMinutes));
  const [saved, setSaved] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Change-passphrase form
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const { error: passError, fail: failPass, clear: clearPass, invalid } = useFieldError();
  const [passDone, setPassDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSave() {
    await saveSettings({
      currencySymbol: symbol.trim() || '₱',
      currencyCode: code.trim() || 'PHP',
      autoLockMinutes: Math.max(1, Number(autoLock) || 5),
    });
    setSaved(true);
  }

  function onExport() {
    void downloadBackup();
  }

  async function onExportCsv() {
    const [transactions, accounts, categories] = await Promise.all([
      listTransactions(),
      listAccounts(),
      listCategories(),
    ]);
    saveFile(
      'budget-transactions',
      'csv',
      transactionsCsv(transactions, accounts, categories, settings.currencyCode),
      'text/csv',
    );
    const { unreadable } = useAppStore.getState();
    showToast(
      unreadable > 0
        ? `Exported, without the ${unreadable} that can’t be read`
        : 'Transactions exported',
    );
  }

  const lastBackupAt = useAppStore((s) => s.lastBackupAt);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [safety, setSafety] = useState<SafetySnapshot | null>(null);
  const [copies, setCopies] = useState<DayCopy[]>([]);
  const syncs = useAppStore((s) => s.syncEmail !== null);

  useEffect(() => {
    void storageStatus().then((s) => setPersisted(s.persisted));
    void getSafetySnapshot().then(setSafety);
    void listCopies().then(setCopies);
  }, []);

  async function onGoBack(copy: DayCopy) {
    if (
      !window.confirm(
        `Go back to ${copyTime(copy)}? Everything added or changed since then is undone${
          syncs ? ', on your synced devices too' : ''
        }, and the app locks. A copy of how things are now is kept first.${
          copy.earlierPassphrase ? ' It opens with the passphrase you used then.' : ''
        }`,
      )
    ) {
      return;
    }
    await goBackTo(copy.at);
  }

  async function onRestoreSafety() {
    if (!safety) return;
    if (
      !window.confirm(
        'Restore the copy saved before the last sync replaced this device’s data? This replaces all current data and locks the app.',
      )
    ) {
      return;
    }
    await restoreSafetySnapshot();
  }

  async function onChangePassphrase(e: FormEvent) {
    e.preventDefault();
    clearPass();
    setPassDone(false);
    if (next.length < 8) {
      failPass('pp-new', 'New passphrase must be at least 8 characters.');
      return;
    }
    if (next !== confirm) {
      failPass('pp-confirm', 'New passphrases do not match.');
      return;
    }
    setBusy(true);
    try {
      await changePassphrase(current, next);
      // The old passphrase would still open these.
      await clearCopies();
      setCopies([]);
      setPassDone(true);
      setShowPassphrase(false);
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (err) {
      failPass('pp-current', err instanceof Error ? err.message : 'Could not change passphrase.');
    } finally {
      setBusy(false);
    }
  }

  async function onRestore(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!window.confirm('Restoring replaces all current data and locks the app. Continue?')) return;
    try {
      await restoreBackup(await readText(file));
    } catch {
      setRestoreError('That file is not a valid backup.');
    }
  }

  return (
    <section className="settings">
      <div className="screen-head" data-kicker="Vault Keeping">
        <h2>Settings</h2>
      </div>

      <div className="settings-card">
        <h3 className="section-title">Appearance</h3>
        <fieldset className="theme-picker">
          <legend>Theme</legend>
          {THEMES.map(([theme, name]) => (
            <label key={theme}>
              <input
                type="radio"
                name="theme"
                checked={settings.theme === theme}
                onChange={() => void saveSettings({ theme })}
              />
              <span className={`theme-swatch ${theme}`} aria-hidden="true" />
              {name}
            </label>
          ))}
        </fieldset>
      </div>

      <div className="settings-card">
        <h3 className="section-title">Currency</h3>
        <label htmlFor="set-symbol">Currency symbol</label>
        <input id="set-symbol" value={symbol} onChange={(e) => { setSymbol(e.target.value); setSaved(false); }} />
        <label htmlFor="set-code">Currency code</label>
        <input id="set-code" value={code} onChange={(e) => { setCode(e.target.value); setSaved(false); }} />

        <label htmlFor="set-autolock">Auto-lock after (minutes)</label>
        <input
          id="set-autolock"
          inputMode="numeric"
          value={autoLock}
          onChange={(e) => { setAutoLock(e.target.value); setSaved(false); }}
        />
        <p className="helper-text">The vault locks itself after this much inactivity.</p>

        <div className="form-actions">
          <button className="btn-primary" onClick={() => void onSave()}>
            Save settings
          </button>
          {saved && <span className="muted">Settings saved.</span>}
        </div>
      </div>

      <div className="settings-card">
        <h3 className="section-title">Security</h3>
        {passDone && <p className="muted">Passphrase changed.</p>}
        {!showPassphrase ? (
          <>
            <p className="helper-text">
              Changing it re-encrypts everything on this device.
            </p>
            <div className="form-actions">
              <button
                className="secondary"
                onClick={() => { setShowPassphrase(true); setPassDone(false); }}
              >
                Change passphrase
              </button>
            </div>
          </>
        ) : (
          <form className="panel-form" onSubmit={onChangePassphrase}>
            <label htmlFor="pp-current">Current passphrase</label>
            <PassphraseInput id="pp-current" {...invalid('pp-current')} autoComplete="current-password"
              value={current} onChange={(e) => setCurrent(e.target.value)} />
            <FieldError error={passError} field="pp-current" />
            <label htmlFor="pp-new">New passphrase</label>
            <PassphraseInput id="pp-new" {...invalid('pp-new')} autoComplete="new-password"
              value={next} onChange={(e) => setNext(e.target.value)} />
            <FieldError error={passError} field="pp-new" />
            <label htmlFor="pp-confirm">Confirm new passphrase</label>
            <PassphraseInput id="pp-confirm" {...invalid('pp-confirm')} autoComplete="new-password"
              value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <FieldError error={passError} field="pp-confirm" />
            <div className="form-actions">
              <button type="button" className="secondary" onClick={() => setShowPassphrase(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Updating…' : 'Update passphrase'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="settings-card">
        <h3 className="section-title">Backup</h3>
        <p className="helper-text">
          Your backup stays encrypted and only opens with your current passphrase.
        </p>
        <div className="backup-actions">
          <button className="secondary" onClick={onExport}>Export backup</button>
          <label htmlFor="set-restore" className="file-button">Restore from backup</label>
          <input
            id="set-restore"
            type="file"
            accept="application/json,.json"
            onChange={(e) => void onRestore(e)}
          />
        </div>
        {restoreError && <p className="form-error">{restoreError}</p>}
        <p className="helper-text">
          Last backup:{' '}
          {lastBackupAt ? new Date(lastBackupAt).toLocaleDateString() : 'never'}
          {persisted !== null && (
            <>
              {' · '}Offline storage:{' '}
              {persisted ? 'protected' : 'best-effort (the browser may clear it — keep a backup)'}
            </>
          )}
        </p>
        {copies.length > 0 && (
          <details className="more-filters">
            <summary>Earlier copies ({copies.length})</summary>
            <p className="helper-text">
              Kept each day you open the app, for the last 14 days with changes. They are encrypted
              and only on this device, so still export a backup now and then.
            </p>
            <ul className="day-rows" aria-label="Earlier copies">
              {copies.map((copy) => (
                <li key={copy.at}>
                  <span className="row-main">
                    <strong>{copyTime(copy)}</strong>
                    <span className="muted">
                      {copy.entries} {copy.entries === 1 ? 'entry' : 'entries'}
                      {copy.earlierPassphrase && ' · earlier passphrase'}
                    </span>
                  </span>
                  <button
                    className="secondary"
                    aria-label={`Go back to ${copyTime(copy)}`}
                    onClick={() => void onGoBack(copy)}
                  >
                    Go back
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="backup-actions">
          <button className="secondary" onClick={() => void onExportCsv()}>
            Export transactions (CSV)
          </button>
        </div>
        <p className="helper-text">
          A readable spreadsheet of every transaction. This file is not encrypted — keep it
          somewhere private.
        </p>
        {safety && (
          <div className="backup-actions">
            <button className="secondary" onClick={() => void onRestoreSafety()}>
              Restore pre-sync snapshot ({new Date(safety.at).toLocaleDateString()})
            </button>
          </div>
        )}
      </div>

      <div className="settings-card">
        <SyncSection />
      </div>

      {__APP_VERSION__ && <p className="muted">App version {__APP_VERSION__}</p>}
    </section>
  );
}
