// End-to-end sync behaviour through the store, with an in-memory server.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '../db/db';
import { newId } from '../db/ids';
import {
  addAccount, addRecurringRule, addTransaction, changePassphrase, exportBackup, listAccounts, listTransactions,
  runDueRecurring, setDailyBudget, updateAccount, updateTransaction,
} from '../db/repo';
import { restoreBackup, restoreSafetySnapshot } from '../lib/backupFile';
import { toBase64 } from '../crypto/envelope';
import { deriveKey } from '../crypto/keys';
import { decryptVault, encryptVault } from '../sync/vaultCrypto';
import type { VaultData } from '../sync/mergeVault';
import type { RemoteVault } from '../sync/vaultSync';
import { useAppStore } from './useAppStore';

let remote: RemoteVault | null = null;
/** Runs while a push is on its way to the server. */
let duringPush: (() => Promise<unknown>) | null = null;
/** Why the saved sign-in can't be read, if it can't. */
let signInError: Error | null = null;

vi.mock('../sync/client', () => ({ isSyncConfigured: () => true }));
vi.mock('../sync/auth', () => ({
  currentEmail: async () => {
    if (signInError) throw signInError;
    return 'me@example.test';
  },
}));
vi.mock('../sync/gateway', () => ({
  supabaseGateway: () => ({
    head: async () => remote && { version: remote.version, saltB64: remote.kdf.saltB64 },
    fetch: async () => remote,
    push: async (row: RemoteVault) => {
      await duringPush?.();
      if (remote && row.version !== remote.version + 1) return { ok: false };
      remote = { ciphertext: row.ciphertext, kdf: row.kdf, version: row.version };
      return { ok: true };
    },
  }),
}));

const PASS = 'correct horse battery';
const initialState = useAppStore.getState();
const store = () => useAppStore.getState();
const names = async () => (await listAccounts()).map((a) => a.name).sort();

/** Simulate closing and reopening the app, then wait for the unlock-time sync. */
async function restartAndUnlock(pass = PASS) {
  useAppStore.setState(initialState, true);
  await store().init();
  expect(await store().unlock(pass)).toBe(true);
  await vi.waitFor(() => expect(store().lastSyncedAt).not.toBeNull());
  await vi.waitFor(() => expect(store().syncStatus).toBe('idle'));
}

beforeEach(async () => {
  remote = null;
  duringPush = null;
  signInError = null;
  useAppStore.setState(initialState, true);
  await db.delete();
  await db.open();
  await store().setupPassphrase(PASS);
  useAppStore.setState({ syncEmail: 'me@example.test' });
});

/** What the server holds, decrypted. */
async function onServer(): Promise<VaultData> {
  return JSON.parse(await decryptVault(store().sessionKey!, remote!.ciphertext));
}

/** Another device downloads the vault, changes it and uploads it. */
async function otherDevice(change: (vault: VaultData) => unknown) {
  const vault = await onServer();
  await change(vault);
  remote = {
    ...remote!,
    ciphertext: await encryptVault(store().sessionKey!, JSON.stringify(vault)),
    version: remote!.version + 1,
  };
}

describe('two devices that changed things while apart', () => {
  test('keep both changes, on this device and on the server', async () => {
    const shared = await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await otherDevice((v) => v.tables.accounts.push({ ...v.tables.accounts[0], id: newId(), name: 'Other' }));
    await updateAccount(shared, { name: 'Renamed' });
    await addAccount({ name: 'Mine', type: 'ewallet', startingBalance: 0 });
    await store().runSync();

    expect(await names()).toEqual(['Mine', 'Other', 'Renamed']);
    expect(remote?.version).toBe(3);
    expect((await onServer()).tables.accounts.map((a) => a.name).sort()).toEqual(['Mine', 'Other', 'Renamed']);
    expect(store().syncReplacedEdits).toBe(false);
    expect(await db.meta.get('dirty')).toBeUndefined();
    // Local bookkeeping never travels.
    expect(JSON.stringify(await onServer())).not.toContain('sync-base');
  });

  test('one fixes the note, the other the amount: the transaction gets both', async () => {
    const accountId = await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    const saved = { date: '2026-07-01', accountId, categoryId: null, amount: -15000, note: 'lunch' };
    const id = await addTransaction(saved);
    await store().runSync();
    const before = await db.transactions.get(id);
    // What the form does: it saves every field, whichever was typed in.
    await updateTransaction(id, { ...saved, amount: -17500 });
    const theirs = await db.transactions.get(id);
    await db.transactions.put(before!);
    await otherDevice((v) => { v.tables.transactions = [theirs as never]; });
    await updateTransaction(id, { ...saved, note: 'lunch with Ana' });
    await store().runSync();
    expect(await listTransactions()).toMatchObject([{ amount: -17500, note: 'lunch with Ana' }]);
  });

  test('edits made just before the app closed are merged on the next unlock', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await otherDevice((v) => v.tables.accounts.push({ ...v.tables.accounts[0], id: newId(), name: 'Other' }));
    await addAccount({ name: 'Mine', type: 'ewallet', startingBalance: 0 });
    await vi.waitFor(async () => expect(await db.meta.get('dirty')).toBeDefined());

    await restartAndUnlock();
    expect(await names()).toEqual(['Mine', 'Other', 'Shared']);
    expect(remote?.version).toBe(3);
  });

  test('a bill that logged itself on both is there once', async () => {
    const accountId = await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await addRecurringRule({
      accountId, categoryId: null, amount: -100, note: 'Rent', freq: 'monthly', interval: 1,
      startDate: '2026-01-31', nextRunDate: '2026-01-31', endDate: null,
    });
    await store().runSync();
    await otherDevice(async (v) => {
      const [rule] = v.tables.recurringRules;
      v.tables.transactions.push({
        id: newId(), date: '2026-01-31', accountId, categoryId: null, amountEnc: rule.amountEnc,
        noteEnc: rule.noteEnc, transferGroupId: null, recurringRuleId: rule.id, createdAt: 1,
      });
      rule.nextRunDate = '2026-02-28';
    });
    await runDueRecurring('2026-02-01');
    await store().runSync();
    expect(await listTransactions()).toHaveLength(1);
  });

  test('screens keep their data while a sync brings more in', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    useAppStore.setState({ accounts: await listAccounts(), categories: [], transactions: [] });
    await otherDevice((v) => v.tables.accounts.push({ ...v.tables.accounts[0], id: newId(), name: 'Other' }));
    const seen: (number | undefined)[] = [];
    const stop = useAppStore.subscribe((s) => seen.push(s.accounts?.length));
    await store().runSync();
    stop();
    expect(seen).not.toContain(undefined); // never blank
    expect(store().accounts).toHaveLength(2);
  });
});

describe('sync that replaces unsynced edits', () => {
  test('without a common copy to merge from, warns and keeps a snapshot', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await otherDevice((v) => v.tables.accounts.push({ ...v.tables.accounts[0], id: newId(), name: 'Other' }));
    await db.meta.delete('sync-base'); // last synced by a version that kept none
    await addAccount({ name: 'Mine', type: 'ewallet', startingBalance: 0 });
    await vi.waitFor(async () => expect(await db.meta.get('dirty')).toBeDefined());

    await restartAndUnlock();

    // The pull replaced the unsynced edit, said so, and kept a snapshot of it.
    expect(await names()).toEqual(['Other', 'Shared']);
    expect(store().syncReplacedEdits).toBe(true);
    const snapshot = (await db.meta.get('sync-safety'))?.value as { json: string };
    expect(snapshot.json).toContain('"Mine"');
    // Snapshots never nest inside backups or the synced blob.
    expect(await exportBackup()).not.toContain('sync-safety');

    // Undo: this device's data comes back and is uploaded on the next sync.
    await restoreSafetySnapshot();
    expect(store().lockStatus).toBe('locked');
    await restartAndUnlock();
    expect(await names()).toEqual(['Mine', 'Shared']);
    expect(remote?.version).toBe(3);
    expect((await onServer()).tables.accounts.map((a) => a.name).sort()).toEqual(['Mine', 'Shared']);
    expect(store().syncReplacedEdits).toBe(false);
  });

  test('a device that synced before merging existed can merge after one quiet sync', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await db.meta.delete('sync-base');
    await store().runSync(); // nothing to do, but it now remembers the common copy
    await otherDevice((v) => v.tables.accounts.push({ ...v.tables.accounts[0], id: newId(), name: 'Other' }));
    await addAccount({ name: 'Mine', type: 'ewallet', startingBalance: 0 });
    await store().runSync();
    expect(await names()).toEqual(['Mine', 'Other', 'Shared']);
  });

  test('a pull with nothing unsynced stays quiet', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    remote = { ...remote!, version: 2 };

    await restartAndUnlock();

    expect(store().syncVersion).toBe(2);
    expect(store().syncReplacedEdits).toBe(false);
  });

  test('unsynced edits from a previous session are pushed after a restart', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await addAccount({ name: 'Offline edit', type: 'cash', startingBalance: 0 });
    await vi.waitFor(async () => expect(await db.meta.get('dirty')).toBeDefined());

    await restartAndUnlock();

    expect(remote?.version).toBe(2);
    expect(await decryptVault(store().sessionKey!, remote!.ciphertext)).toContain('Offline edit');
  });

  test('a daily budget set on one device reaches another', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    const asOfVersion1 = await db.meta.bulkGet(['sync', 'sync-base']);
    await setDailyBudget(50000);
    await store().runSync();
    expect(remote?.version).toBe(2); // the change alone was worth a push

    // A second device that has not seen it yet.
    await db.meta.delete('dailyBudget');
    await db.meta.bulkPut(asOfVersion1.map((row) => row!));
    await restartAndUnlock();
    expect(store().dailyBudget).toBe(50000);

    store().lockNow();
    expect(store().dailyBudget).toBeNull();
  });
});

describe('nothing is lost between devices', () => {
  test('restoring an older backup is not undone by the next sync', async () => {
    await addAccount({ name: 'Old', type: 'cash', startingBalance: 0 });
    await store().runSync();
    const backup = await exportBackup();
    await addAccount({ name: 'Newer', type: 'cash', startingBalance: 0 });
    await store().runSync();
    expect(remote?.version).toBe(2);

    await restoreBackup(backup);
    expect(store().lockStatus).toBe('locked');
    await restartAndUnlock();

    expect(await names()).toEqual(['Old']);
    expect(remote?.version).toBe(3);
    expect(await decryptVault(store().sessionKey!, remote!.ciphertext)).not.toContain('Newer');
  });

  test('an edit made while a sync is uploading still counts as unsynced', async () => {
    await addAccount({ name: 'First', type: 'cash', startingBalance: 0 });
    duringPush = () => addAccount({ name: 'Late', type: 'cash', startingBalance: 0 });
    await store().runSync();
    duringPush = null;

    expect(store().dataEpoch).not.toBe(store().lastSyncedEpoch);
    expect(await db.meta.get('dirty')).toBeDefined();
    await store().runSync();
    expect(await decryptVault(store().sessionKey!, remote!.ciphertext)).toContain('Late');
  });

  test('a changed setting is uploaded', async () => {
    await store().runSync();
    await store().saveSettings({ currencySymbol: '$' });
    await store().runSync();
    expect(remote?.version).toBe(2);
  });

  test('data locked with another passphrase can be opened with that passphrase', async () => {
    await addAccount({ name: 'Computer', type: 'bank', startingBalance: 0 });
    await store().runSync();

    // A phone set up on its own, with its own passphrase, then signed in.
    await db.delete();
    await db.open();
    useAppStore.setState(initialState, true);
    await store().setupPassphrase('phone passphrase');
    await addAccount({ name: 'Phone', type: 'cash', startingBalance: 0 });
    useAppStore.setState({ syncEmail: 'me@example.test' });
    await store().runSync();
    expect(store().syncStatus).toBe('passphrase');
    expect(await names()).toEqual(['Phone']); // untouched
    expect(remote?.version).toBe(1);

    await expect(store().openSyncedVault('not the one')).rejects.toThrow();
    expect(await names()).toEqual(['Phone']);

    await store().openSyncedVault(PASS);
    await vi.waitFor(() => expect(store().syncStatus).toBe('idle'));
    expect(await names()).toEqual(['Computer']);
    // The phone's own data can still be brought back.
    const snapshot = (await db.meta.get('sync-safety'))?.value as { json: string };
    expect(snapshot.json).toContain('"Phone"');
  }, 20_000);

  test('an upload that fails after changing the passphrase here is just retried', async () => {
    await addAccount({ name: 'Mine', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await changePassphrase(PASS, 'a newer passphrase');
    duringPush = () => Promise.reject(new Error('offline'));
    await store().runSync();
    expect(store().syncStatus).toBe('error');

    duringPush = null;
    await store().runSync();
    expect(store().syncStatus).toBe('idle');
    expect(await decryptVault(store().sessionKey!, remote!.ciphertext)).toContain('Mine');
  }, 15_000);
});

describe('a sync that is not working', () => {
  const unreachable = () => Promise.reject(new Error('Failed to fetch'));

  test('is flagged until one succeeds', async () => {
    duringPush = unreachable;
    await addAccount({ name: 'Mine', type: 'cash', startingBalance: 0 });
    await store().runSync();
    expect(store().syncFailing).toBe(true);

    duringPush = null;
    await store().runSync();
    expect(store().syncFailing).toBe(false);
  });

  test('is not flagged while the device is simply offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    duringPush = unreachable;
    await addAccount({ name: 'Mine', type: 'cash', startingBalance: 0 });
    await store().runSync();
    expect(store().syncStatus).toBe('error');
    expect(store().syncFailing).toBe(false);
  });

  test('is flagged when the sign-in cannot be renewed, which looks like signed out', async () => {
    signInError = new Error('Failed to fetch');
    await store().refreshSyncEmail();
    expect(store().syncEmail).toBeNull();
    expect(store().syncFailing).toBe(true);
  });
});

describe('a synced copy under another passphrase', () => {
  /** A phone with its own data and passphrase signs in to an account that has a copy. */
  async function phoneMeetsOtherCopy() {
    await addAccount({ name: 'Computer', type: 'bank', startingBalance: 0 });
    await store().runSync();
    remote = { ...remote!, updatedAt: '2026-07-19T16:51:09Z' };
    await db.delete();
    await db.open();
    useAppStore.setState(initialState, true);
    await store().setupPassphrase('phone passphrase');
    await addAccount({ name: 'Phone', type: 'cash', startingBalance: 0 });
    useAppStore.setState({ syncEmail: 'me@example.test' });
    await store().runSync();
  }

  test('says when that copy was last changed', async () => {
    await phoneMeetsOtherCopy();
    expect(store().syncStatus).toBe('passphrase');
    expect(store().syncedCopy).toMatchObject({ version: 1, updatedAt: '2026-07-19T16:51:09Z' });
  });

  test('can be replaced with what is on this device', async () => {
    await phoneMeetsOtherCopy();
    await store().keepThisDevice();
    expect(store().syncStatus).toBe('idle');
    expect(store().syncedCopy).toBeNull();
    expect(remote?.version).toBe(2);
    expect((await onServer()).tables.accounts.map((a) => a.name)).toEqual(['Phone']);
    expect(await names()).toEqual(['Phone']);
  });

  test('is not replaced if it changed after the question was asked', async () => {
    await phoneMeetsOtherCopy();
    remote = { ...remote!, version: 2, updatedAt: '2026-12-26T00:00:00Z' };
    const newer = remote;
    await store().keepThisDevice();
    expect(remote).toBe(newer);
    expect(store().syncStatus).toBe('passphrase');
    expect(store().syncedCopy).toMatchObject({ version: 2, updatedAt: '2026-12-26T00:00:00Z' });
  });

  test('is still replaced after a restart, if the upload had failed', async () => {
    await phoneMeetsOtherCopy();
    duringPush = () => Promise.reject(new Error('connection lost'));
    await store().keepThisDevice();
    expect(store().syncStatus).toBe('error');
    duringPush = null;
    await restartAndUnlock('phone passphrase');
    expect((await onServer()).tables.accounts.map((a) => a.name)).toEqual(['Phone']);
  });
});

describe('an old device, after the synced copy was deleted and another device made a new one', () => {
  /** Synced as version 1 long ago; the server now has a different vault, also version 1. */
  async function oldDevice(edited: boolean) {
    await addAccount({ name: 'Old', type: 'cash', startingBalance: 0 });
    await store().runSync();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey('the phone passphrase', salt);
    remote = {
      ciphertext: await encryptVault(key, await exportBackup()),
      kdf: { ...remote!.kdf, saltB64: toBase64(salt) },
      version: 1,
      updatedAt: '2026-12-25T16:53:04Z',
    };
    if (edited) await addAccount({ name: 'Edited later', type: 'cash', startingBalance: 0 });
    return remote;
  }

  test.each([[true], [false]])('asks instead of overwriting it (edited since: %s)', async (edited) => {
    const phones = await oldDevice(edited);
    await store().runSync();
    expect(remote).toBe(phones);
    expect(store().syncStatus).toBe('passphrase');
    expect(store().syncedCopy).toMatchObject({ version: 1, updatedAt: '2026-12-25T16:53:04Z' });
  });

  test('also when it last synced with a version that kept neither copy nor passphrase setup', async () => {
    const phones = await oldDevice(true);
    await db.meta.put({ key: 'sync', value: { version: 1 } });
    await db.meta.delete('sync-base');
    await store().runSync();
    expect(remote).toBe(phones);
    expect(store().syncStatus).toBe('passphrase');
  });

  test('devices that synced before this was checked carry on as they were', async () => {
    await addAccount({ name: 'Mine', type: 'cash', startingBalance: 0 });
    await store().runSync();
    await db.meta.put({ key: 'sync', value: { version: 1 } }); // as it was written until now
    await store().runSync();
    expect(store().syncStatus).toBe('idle');
    expect(remote?.version).toBe(1);

    await changePassphrase(PASS, 'a newer passphrase');
    await store().runSync();
    expect(store().syncStatus).toBe('idle');
    expect(remote?.version).toBe(2);
  });

  test('can still replace it, if that is what is chosen', async () => {
    await oldDevice(true);
    await store().runSync();
    await store().keepThisDevice();
    expect(store().syncStatus).toBe('idle');
    expect(remote?.version).toBe(2);
    expect((await onServer()).tables.accounts.map((a) => a.name).sort()).toEqual(['Edited later', 'Old']);
  });
});

describe('locking right after saving', () => {
  test('still uploads the entry, and leaves nothing decrypted behind', async () => {
    await addAccount({ name: 'First', type: 'cash', startingBalance: 0 });
    await store().runSync();
    const key = store().sessionKey!;
    await addAccount({ name: 'Just saved', type: 'cash', startingBalance: 0 });
    useAppStore.setState({ accounts: await listAccounts() });

    store().lock();
    expect(store().lockStatus).toBe('locked');
    expect(store().sessionKey).toBeNull();
    await vi.waitFor(() => expect(remote?.version).toBe(2));
    expect(await decryptVault(key, remote!.ciphertext)).toContain('Just saved');
    await vi.waitFor(() => expect(store().syncStatus).toBe('idle'));
    expect(store().accounts).toBeNull();
    expect(store().transactions).toBeNull();
    expect(await db.meta.get('dirty')).toBeUndefined();
  });

  test('while another device has uploaded too, still merges without unlocking', async () => {
    await addAccount({ name: 'Shared', type: 'cash', startingBalance: 0 });
    await store().runSync();
    const key = store().sessionKey!;
    await otherDevice((v) => v.tables.accounts.push({ ...v.tables.accounts[0], id: newId(), name: 'Other' }));
    await addAccount({ name: 'Mine', type: 'cash', startingBalance: 0 });
    store().lock();
    await vi.waitFor(() => expect(remote?.version).toBe(3));
    await vi.waitFor(() => expect(store().syncStatus).toBe('idle'));
    const merged = JSON.parse(await decryptVault(key, remote!.ciphertext)) as VaultData;
    expect(merged.tables.accounts.map((a) => a.name).sort()).toEqual(['Mine', 'Other', 'Shared']);
    expect(store().accounts).toBeNull();
    expect(store().sessionKey).toBeNull();
  });

  test('sends nothing when nothing is waiting, or without sync', async () => {
    await addAccount({ name: 'First', type: 'cash', startingBalance: 0 });
    await store().runSync();
    const before = remote;
    store().lock();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(remote).toBe(before);
    expect(store().lockStatus).toBe('locked');
  });
});
