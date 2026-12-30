import Dexie from 'dexie';
import { create } from 'zustand';
import { fromBase64, toBase64, type Envelope } from '../crypto/envelope';
import {
  createKeycheck,
  deriveKey,
  generateSalt,
  KDF_ITERATIONS,
  verifyKeycheck,
} from '../crypto/keys';
import { db, type KdfParams } from '../db/db';
import { requestPersistentStorage } from '../lib/persistence';
// Type-only import: repo.ts imports getSessionKey from this module at runtime,
// so the runtime dependency must stay one-directional (repo → store).
import type { Account, Category, Transaction } from '../db/repo';
import type { RemoteVault } from '../sync/vaultSync';

export interface Settings {
  currencyCode: string;
  currencySymbol: string;
  theme: 'light' | 'dark' | 'system';
  autoLockMinutes: number;
}

export const DEFAULT_SETTINGS: Settings = {
  currencyCode: 'PHP',
  currencySymbol: '₱',
  theme: 'system',
  autoLockMinutes: 5,
};

export type LockStatus = 'loading' | 'uninitialized' | 'locked' | 'unlocked';

/** 'passphrase' = the synced data is locked with a different passphrase. */
export type SyncStatus = 'idle' | 'syncing' | 'error' | 'passphrase';

/** A new transaction being typed, as the form's fields hold it. */
export interface TransactionDraft {
  kind: 'expense' | 'income' | 'transfer';
  amountInput: string;
  accountId: number;
  /** Transfers only. What arrived is asked when the currencies differ. */
  fromAccountId: number;
  toAccountId: number;
  receivedInput: string;
  categoryId: number | 'none';
  date: string;
  note: string;
}

export type TabId =
  | 'dashboard'
  | 'transactions'
  | 'accounts'
  | 'categories'
  | 'more'
  | 'recurring'
  | 'import'
  | 'settings';

interface AppState {
  lockStatus: LockStatus;
  sessionKey: CryptoKey | null;
  settings: Settings;
  /** Decrypted caches; null = not loaded. Wiped on lock. */
  accounts: Account[] | null;
  categories: Category[] | null;
  /** Newest first. Kept current by useTransactionLoader. */
  transactions: Transaction[] | null;
  transactionsEpoch: number; // dataEpoch that `transactions` reflects; -1 = reload
  /** Minor units; null = none set. Loaded on unlock, wiped on lock. */
  dailyBudget: number | null;
  activeTab: TabId;
  /** True only right after a fresh setup, so the starter wizard shows once. */
  needsOnboarding: boolean;
  /** Epoch ms of the last backup download; null = never. Plaintext meta. */
  lastBackupAt: number | null;
  // --- sync slice ---
  syncEmail: string | null;
  syncStatus: SyncStatus;
  /** The last attempt failed though the device was online: nothing is backed up by sync. */
  syncFailing: boolean;
  /** The server's copy, while `syncStatus` is 'passphrase' and the user has to choose. */
  syncedCopy: Pick<RemoteVault, 'version' | 'updatedAt' | 'kdf'> | null;
  lastSyncedAt: number | null;
  syncVersion: number; // last reconciled server version
  dataEpoch: number; // bumped on every local write
  lastSyncedEpoch: number; // dataEpoch captured at last successful sync
  /** The 'dirty' meta row is written, so unsynced edits survive a restart. */
  dirtyMarked: boolean;
  /** A sync just replaced edits on this device that had not synced yet. */
  syncReplacedEdits: boolean;
  dismissSyncNotice: () => void;
  /** Brief confirmation shown by <Toast>; null = nothing showing. */
  toast: string | null;
  /** Takes back what the toast reports; null = that can't be. */
  toastUndo: (() => Promise<void>) | null;
  /** What went wrong with the last action; stays up until dismissed or retried. */
  error: string | null;
  /** What an open form holds that leaving would drop, e.g. 'budgets'; null = nothing. */
  unsaved: string | null;
  /** Saved data could not be read; clearing this tries again. */
  loadFailed: boolean;
  /** Transactions left out of `transactions` because they don't decrypt. */
  unreadable: number;
  init: () => Promise<void>;
  setupPassphrase: (passphrase: string) => Promise<void>;
  unlock: (passphrase: string) => Promise<boolean>;
  /** Lock as the user asks for it, sending unsynced edits on the way out. */
  lock: () => void;
  /** Wipe the key and everything decrypted. Also after replacing the whole vault. */
  lockNow: () => void;
  setAccounts: (accounts: Account[]) => void;
  setCategories: (categories: Category[]) => void;
  setActiveTab: (tab: TabId) => void;
  finishOnboarding: () => void;
  /** The add-transaction form is open, over whichever screen is active. */
  quickAddOpen: boolean;
  /** Set when it was opened for a transfer; otherwise the form decides. */
  quickAddKind: 'transfer' | null;
  /** Survives switching tabs. Memory only, and wiped on lock like saved data. */
  txDraft: TransactionDraft | null;
  openQuickAdd: (kind?: 'transfer') => void;
  /** Saved or cancelled: the draft is done with. */
  closeQuickAdd: () => void;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  touchData: () => void;
  refreshSyncEmail: () => Promise<void>;
  runSync: () => Promise<void>;
  restoreFromSync: (email: string, password: string, passphrase: string) => Promise<void>;
  /** Replace this device's data with the synced data; rejects on a wrong passphrase. */
  openSyncedVault: (passphrase: string) => Promise<void>;
  /** The other way round: replace the synced data with this device's. */
  keepThisDevice: () => Promise<void>;
}

// One sync at a time; a request made during one runs right after it.
let syncRunning = false;
let syncAgain = false;

/** Which copy on the server this device last agreed with; kept in the 'sync' meta row. */
interface SyncMark {
  version: number;
  saltB64?: string; // absent when written by an older version
}

/** The salt that copy was locked with, or this device's own if it never synced. */
async function agreedSaltOf(kdf: KdfParams): Promise<string> {
  const mark = (await db.meta.get('sync'))?.value as SyncMark | undefined;
  if (mark?.saltB64) return mark.saltB64;
  const base = await db.meta.get('sync-base');
  const vault = base && JSON.parse((base.value as { json: string }).json);
  const row = vault?.meta?.find((m: { key: string }) => m.key === 'kdfParams');
  return (row?.value as KdfParams | undefined)?.saltB64 ?? kdf.saltB64;
}

export const useAppStore = create<AppState>()((set) => ({
  lockStatus: 'loading',
  sessionKey: null,
  settings: DEFAULT_SETTINGS,
  accounts: null,
  categories: null,
  transactions: null,
  transactionsEpoch: -1,
  dailyBudget: null,
  activeTab: 'dashboard',
  needsOnboarding: false,
  lastBackupAt: null,
  quickAddOpen: false,
  quickAddKind: null,
  txDraft: null,
  syncEmail: null,
  syncStatus: 'idle',
  syncFailing: false,
  syncedCopy: null,
  lastSyncedAt: null,
  syncVersion: 0,
  dataEpoch: 0,
  lastSyncedEpoch: 0,
  dirtyMarked: false,
  syncReplacedEdits: false,
  toast: null,
  toastUndo: null,
  error: null,
  unsaved: null,
  loadFailed: false,
  unreadable: 0,

  async init() {
    const [kdf, settingsRow, backupRow] = await Promise.all([
      db.meta.get('kdfParams'),
      db.meta.get('settings'),
      db.meta.get('lastBackupAt'),
    ]);
    // Load persisted settings (plaintext in meta) so the theme is right on the
    // lock screen, before any passphrase is entered.
    set({
      lockStatus: kdf ? 'locked' : 'uninitialized',
      settings: (settingsRow?.value as Settings) ?? DEFAULT_SETTINGS,
      lastBackupAt: (backupRow?.value as number) ?? null,
    });
  },

  async setupPassphrase(passphrase) {
    const salt = generateSalt();
    const key = await deriveKey(passphrase, salt);
    const keycheck = await createKeycheck(key);
    const kdfParams: KdfParams = {
      saltB64: toBase64(salt),
      iterations: KDF_ITERATIONS,
      hash: 'SHA-256',
    };
    await db.meta.bulkPut([
      { key: 'kdfParams', value: kdfParams },
      { key: 'keycheck', value: keycheck },
      { key: 'settings', value: DEFAULT_SETTINGS },
      { key: 'schemaVersion', value: 1 },
    ]);
    set({ sessionKey: key, lockStatus: 'unlocked', settings: DEFAULT_SETTINGS, needsOnboarding: true });
    // Ask the browser to keep the DB durable (best-effort, never blocks a write).
    void requestPersistentStorage();
  },

  async unlock(passphrase) {
    const kdfRow = await db.meta.get('kdfParams');
    const keycheckRow = await db.meta.get('keycheck');
    if (!kdfRow || !keycheckRow) return false;

    const kdf = kdfRow.value as KdfParams;
    const key = await deriveKey(passphrase, fromBase64(kdf.saltB64), kdf.iterations);
    if (!(await verifyKeycheck(key, keycheckRow.value as Envelope))) {
      return false;
    }

    const settingsRow = await db.meta.get('settings');
    set({
      sessionKey: key,
      lockStatus: 'unlocked',
      settings: (settingsRow?.value as Settings) ?? DEFAULT_SETTINGS,
    });
    // Ask the browser to keep the DB durable (best-effort, never blocks a write).
    void requestPersistentStorage();

    // Auto-log any recurring transactions that came due while away. Dynamic
    // import keeps the store→repo dependency one-directional at module load.
    // Edits that never synced before the app last closed are still unsynced.
    const wasDirty = Boolean(await db.meta.get('dirty'));
    const { getDailyBudget, runDueRecurring } = await import('../db/repo');
    // The user can lock again while this is still running; then just stop.
    const lockedAgain = () => useAppStore.getState().sessionKey !== key;
    if (lockedAgain()) return true;
    const dailyBudget = await getDailyBudget();
    if (lockedAgain()) return true;
    set({ dailyBudget });
    // Before anything is logged or synced in. Never worth holding up a sync for long.
    const { keepDayCopy } = await import('../lib/dayCopies');
    const copied = Promise.race([
      keepDayCopy().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
    await runDueRecurring();
    // Rows auto-generated just now are not user edits; don't let them mark the vault dirty.
    if (!wasDirty) await db.meta.delete('dirty');

    // Load sync bookkeeping.
    const syncRow = await db.meta.get('sync');
    const syncVersion = (syncRow?.value as { version: number } | undefined)?.version ?? 0;
    set({
      syncVersion,
      lastSyncedEpoch: wasDirty ? -1 : useAppStore.getState().dataEpoch,
      dirtyMarked: wasDirty,
    });
    // Pull any updates made on other devices (non-blocking, offline-safe).
    void copied
      .then(() => useAppStore.getState().refreshSyncEmail())
      .then(() => useAppStore.getState().runSync());
    return true;
  },

  lock() {
    const { dataEpoch, lastSyncedEpoch, runSync, lockNow } = useAppStore.getState();
    // It takes its own hold of the key first, and lets go once the upload is done.
    if (dataEpoch !== lastSyncedEpoch) void runSync();
    lockNow();
  },

  lockNow() {
    // Locking never waits for an answer, so say afterwards what it cost.
    const { unsaved } = useAppStore.getState();
    // Wipe every decrypted cache along with the key.
    set({
      sessionKey: null,
      lockStatus: 'locked',
      accounts: null,
      categories: null,
      transactions: null,
      transactionsEpoch: -1,
      dailyBudget: null,
      syncReplacedEdits: false,
      toast: null,
      toastUndo: null,
      error: unsaved && `The app locked before your ${unsaved} were saved, so those changes are gone.`,
      unsaved: null,
      loadFailed: false,
      unreadable: 0,
      quickAddOpen: false,
      txDraft: null,
    });
  },

  setAccounts(accounts) {
    set({ accounts });
  },

  setCategories(categories) {
    set({ categories });
  },

  setActiveTab(tab) {
    const formOpen = (history.state as { overlay?: boolean } | null)?.overlay;
    if (tab === useAppStore.getState().activeTab) {
      // Back to the screen itself. A half-typed new entry is kept for later.
      if (useAppStore.getState().quickAddOpen) set({ quickAddOpen: false });
      else if (formOpen) history.back();
      return;
    }
    if (!mayLeave()) return;
    // One history entry per screen so the phone's back button walks back
    // through them. A tab tapped while a form is open replaces the form's entry.
    const state = { tab };
    if (formOpen) history.replaceState(state, '');
    else history.pushState(state, '');
    set({ activeTab: tab, quickAddOpen: false });
  },

  finishOnboarding() {
    set({ needsOnboarding: false });
  },

  openQuickAdd(kind) {
    set({ quickAddOpen: true, quickAddKind: kind ?? null });
  },

  closeQuickAdd() {
    set({ quickAddOpen: false, txDraft: null });
  },

  async saveSettings(patch) {
    const settings = { ...useAppStore.getState().settings, ...patch };
    await db.meta.put({ key: 'settings', value: settings });
    set({ settings });
    // `meta` has no change hook, so tell sync about this one by hand.
    useAppStore.getState().touchData();
  },

  touchData() {
    const first = !useAppStore.getState().dirtyMarked;
    set((s) => ({ dataEpoch: s.dataEpoch + 1, dirtyMarked: true }));
    // Persist the dirty flag once so a restart can't forget unsynced edits. This
    // runs inside table hooks, so step outside whatever transaction is open.
    if (first) {
      void Dexie.ignoreTransaction(() => db.meta.put({ key: 'dirty', value: true })).catch(
        () => {},
      );
    }
  },

  dismissSyncNotice() {
    set({ syncReplacedEdits: false });
  },

  async refreshSyncEmail() {
    const { isSyncConfigured } = await import('../sync/client');
    if (!isSyncConfigured()) return;
    const { currentEmail } = await import('../sync/auth');
    try {
      const syncEmail = await currentEmail();
      set(syncEmail ? { syncEmail } : { syncEmail, syncFailing: false });
    } catch {
      // The sign-in ran out and the server couldn't renew it.
      set({ syncEmail: null, syncFailing: navigator.onLine });
    }
  },

  async runSync() {
    // Read before the first await: locking wipes the key right after calling this.
    const { syncEmail, sessionKey, dataEpoch, lastSyncedEpoch } = useAppStore.getState();
    const { isSyncConfigured } = await import('../sync/client');
    if (!isSyncConfigured() || !syncEmail || !sessionKey) return;
    if (syncRunning) {
      syncAgain = true;
      return;
    }
    syncRunning = true;

    const dirty = dataEpoch !== lastSyncedEpoch;
    // A routine check that finds nothing new shouldn't flash "syncing".
    if (dirty) set({ syncStatus: 'syncing' });
    const kdf = (await db.meta.get('kdfParams'))?.value as KdfParams;
    let remote: RemoteVault | null = null;
    let agreedSalt = kdf.saltB64;
    try {
      agreedSalt = await agreedSaltOf(kdf);
      const { supabaseGateway } = await import('../sync/gateway');
      const { syncNow } = await import('../sync/vaultSync');
      const repo = await import('../db/repo');
      const { getDeviceId } = await import('../sync/deviceId');

      // The edits a sync covers are those made before it copied the data. Any
      // made while it runs must still count as unsynced afterwards.
      let coveredEpoch = dataEpoch;
      let replacedEdits = false;
      let pulled = false;
      const gateway = supabaseGateway();
      const { action, version } = await syncNow({
        gateway: {
          ...gateway,
          fetch: async () => {
            remote = await gateway.fetch();
            return remote;
          },
        },
        sessionKey,
        kdf,
        deviceId: getDeviceId(),
        localVersion: useAppStore.getState().syncVersion,
        agreedSalt,
        dirty,
        exportBackup: () => {
          coveredEpoch = useAppStore.getState().dataEpoch;
          return repo.exportBackup();
        },
        applyRemote: async (json) => {
          set({ syncStatus: 'syncing' });
          pulled = true;
          const snapshot = await repo.exportBackup();
          const base = (await db.meta.get('sync-base'))?.value as { json: string } | undefined;
          let ahead = false;
          if (base) {
            ahead = await repo.mergeBackup(json, base.json);
          } else {
            // Last synced by a version that kept no common copy: the server's wins.
            replacedEdits = dirty;
            await repo.importBackup(json);
          }
          coveredEpoch = useAppStore.getState().dataEpoch;
          // After the import, which replaces the whole meta table.
          await db.meta.put({ key: 'sync-safety', value: { json: snapshot, at: Date.now() } });
          return ahead;
        },
        onVersion: async (version, json, { saltB64 }, ahead) => {
          await db.meta.bulkPut([
            { key: 'sync', value: { version, saltB64 } satisfies SyncMark },
            { key: 'sync-base', value: { json } },
          ]);
          set({ syncVersion: version });
          if (ahead) return;
          set({ lastSyncedEpoch: coveredEpoch });
          if (useAppStore.getState().dataEpoch === coveredEpoch) {
            set({ dirtyMarked: false });
            await db.meta.delete('dirty');
          }
        },
      });

      // Synced by a version that kept no common copy: remember one from now on.
      if (action === 'noop' && (await db.meta.where('key').equals('sync-base').count()) === 0) {
        const vault = await gateway.fetch();
        if (vault?.version === version) {
          const { decryptVault } = await import('../sync/vaultCrypto');
          const json = await decryptVault(sessionKey, vault.ciphertext);
          await db.meta.put({ key: 'sync-base', value: { json } });
        }
      }

      // Local data changed: replace the decrypted copies in one go, so no screen
      // goes blank or shows one device's accounts with another's transactions.
      if (pulled && useAppStore.getState().sessionKey === sessionKey) {
        const transactionsEpoch = useAppStore.getState().dataEpoch;
        const [accounts, categories, history, dailyBudget, settingsRow] = await Promise.all([
          repo.listAccounts(),
          repo.listCategories(),
          repo.readTransactions(),
          repo.getDailyBudget(),
          db.meta.get('settings'),
        ]);
        // Locked in the meantime: nothing decrypted may reach the store.
        if (useAppStore.getState().sessionKey === sessionKey) {
          set({
            accounts,
            categories,
            ...history,
            transactionsEpoch,
            dailyBudget,
            settings: (settingsRow?.value as Settings) ?? DEFAULT_SETTINGS,
          });
        }
        if (replacedEdits) set({ syncReplacedEdits: true });
      }
      set({ syncStatus: 'idle', syncFailing: false, syncedCopy: null, lastSyncedAt: Date.now() });
    } catch {
      // Another passphrase (changed elsewhere, or a device set up on its own)
      // will fail every time, so it needs the user rather than a retry.
      // Only when there is something to bring in: after changing the passphrase
      // here, the server differs too, until the upload gets through.
      const incoming = remote as RemoteVault | null; // set inside the callback above
      const locked =
        incoming !== null &&
        incoming.kdf.saltB64 !== kdf.saltB64 &&
        (incoming.version > useAppStore.getState().syncVersion ||
          incoming.kdf.saltB64 !== agreedSalt);
      set({
        syncStatus: locked ? 'passphrase' : 'error',
        syncFailing: navigator.onLine,
        syncedCopy: locked
          ? { version: incoming.version, updatedAt: incoming.updatedAt, kdf: incoming.kdf }
          : null,
      });
    } finally {
      syncRunning = false;
      if (syncAgain) {
        syncAgain = false;
        void useAppStore.getState().runSync();
      }
    }
  },

  async restoreFromSync(email, password, passphrase) {
    const { signIn } = await import('../sync/auth');
    await signIn(email, password);
    await useAppStore.getState().openSyncedVault(passphrase);
  },

  async keepThisDevice() {
    // Count the copy they were asked about as seen, and everything here as unsynced,
    // so the next sync uploads over it. A newer one is not covered: that asks again.
    const copy = useAppStore.getState().syncedCopy;
    const version = copy?.version ?? 0;
    await db.meta.bulkPut([
      { key: 'sync', value: { version, saltB64: copy?.kdf.saltB64 } satisfies SyncMark },
      { key: 'dirty', value: true },
    ]);
    await db.meta.delete('sync-base');
    set({ syncVersion: version, lastSyncedEpoch: -1, dirtyMarked: true, syncStatus: 'idle' });
    await useAppStore.getState().runSync();
  },

  async openSyncedVault(passphrase) {
    const { supabaseGateway } = await import('../sync/gateway');
    const { decryptVault } = await import('../sync/vaultCrypto');
    const { exportBackup, importBackup } = await import('../db/repo');

    const remote = await supabaseGateway().fetch();
    if (!remote) throw new Error('No synced vault found for this account.');

    // Derive the key from the *remote* kdf so a fresh device can decrypt.
    const key = await deriveKey(passphrase, fromBase64(remote.kdf.saltB64), remote.kdf.iterations);
    const json = await decryptVault(key, remote.ciphertext); // throws on wrong passphrase

    // Keep what this device had, if anything, restorable from Settings.
    const hadVault = Boolean(await db.meta.get('kdfParams'));
    const snapshot = hadVault ? await exportBackup() : null;
    await importBackup(json);
    await db.meta.bulkPut([
      { key: 'sync', value: { version: remote.version, saltB64: remote.kdf.saltB64 } satisfies SyncMark },
      { key: 'sync-base', value: { json } },
    ]);
    await db.meta.delete('dirty');
    if (snapshot !== null) {
      await db.meta.put({ key: 'sync-safety', value: { json: snapshot, at: Date.now() } });
    }

    // Boot into the restored vault.
    useAppStore.getState().lockNow();
    set({ syncStatus: 'idle', syncedCopy: null });
    await useAppStore.getState().init();
    await useAppStore.getState().unlock(passphrase);
  },
}));

/** Confirm a completed action (saved, deleted, exported) without interrupting. */
export function showToast(message: string, undo: (() => Promise<void>) | null = null): void {
  useAppStore.setState({ toast: message, toastUndo: undo, error: null });
}

/** Say that an action didn't go through. */
export function showError(err: unknown): void {
  const { name, inner } = (err ?? {}) as { name?: string; inner?: { name?: string } };
  const full = [name, inner?.name].includes('QuotaExceededError'); // Dexie wraps some
  useAppStore.setState({
    toast: null,
    toastUndo: null,
    error: full
      ? 'That wasn’t saved: this device is out of storage. Free up some space, then try again.'
      : 'Something went wrong and that didn’t finish. Please try again.',
  });
}

/** Before leaving a form: asks first if that would drop something. */
export function mayLeave(): boolean {
  const { unsaved } = useAppStore.getState();
  if (unsaved && !window.confirm(`Your ${unsaved} aren’t saved yet. Leave without saving?`)) {
    return false;
  }
  useAppStore.setState({ unsaved: null });
  return true;
}

/** For a failed read of saved data. One cut short by locking is not a failure. */
export function reportLoadFailure(): void {
  if (useAppStore.getState().lockStatus !== 'locked') useAppStore.setState({ loadFailed: true });
}

// Data-layer accessor (repo.ts in Phase 2): encrypt/decrypt without components
// ever touching the key. Throws instead of silently working on a locked vault.
export function getSessionKey(): CryptoKey {
  const key = useAppStore.getState().sessionKey;
  if (!key) throw new Error('Vault is locked: no session key in memory');
  return key;
}
