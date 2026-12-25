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
  kind: 'expense' | 'income';
  amountInput: string;
  accountId: number;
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
  /** What went wrong with the last action; stays up until dismissed or retried. */
  error: string | null;
  /** Saved data could not be read; clearing this tries again. */
  loadFailed: boolean;
  /** Transactions left out of `transactions` because they don't decrypt. */
  unreadable: number;
  init: () => Promise<void>;
  setupPassphrase: (passphrase: string) => Promise<void>;
  unlock: (passphrase: string) => Promise<boolean>;
  lockNow: () => void;
  setAccounts: (accounts: Account[]) => void;
  setCategories: (categories: Category[]) => void;
  setActiveTab: (tab: TabId) => void;
  finishOnboarding: () => void;
  /** The add-transaction form is open, over whichever screen is active. */
  quickAddOpen: boolean;
  /** Survives switching tabs. Memory only, and wiped on lock like saved data. */
  txDraft: TransactionDraft | null;
  openQuickAdd: () => void;
  /** Saved or cancelled: the draft is done with. */
  closeQuickAdd: () => void;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  touchData: () => void;
  refreshSyncEmail: () => Promise<void>;
  runSync: () => Promise<void>;
  restoreFromSync: (email: string, password: string, passphrase: string) => Promise<void>;
  /** Replace this device's data with the synced data; rejects on a wrong passphrase. */
  openSyncedVault: (passphrase: string) => Promise<void>;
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
  txDraft: null,
  syncEmail: null,
  syncStatus: 'idle',
  lastSyncedAt: null,
  syncVersion: 0,
  dataEpoch: 0,
  lastSyncedEpoch: 0,
  dirtyMarked: false,
  syncReplacedEdits: false,
  toast: null,
  error: null,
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
    void useAppStore.getState().refreshSyncEmail().then(() => useAppStore.getState().runSync());
    return true;
  },

  lockNow() {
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
      error: null,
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
    if (tab === useAppStore.getState().activeTab) {
      set({ quickAddOpen: false });
      return;
    }
    // One history entry per screen so the phone's back button walks back
    // through them. A tab tapped while a form is open replaces the form's entry.
    const state = { tab };
    if ((history.state as { overlay?: boolean } | null)?.overlay) history.replaceState(state, '');
    else history.pushState(state, '');
    set({ activeTab: tab, quickAddOpen: false });
  },

  finishOnboarding() {
    set({ needsOnboarding: false });
  },

  openQuickAdd() {
    set({ quickAddOpen: true });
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
      set({ syncEmail: await currentEmail() });
    } catch {
      set({ syncEmail: null });
    }
  },

  async runSync() {
    const state = useAppStore.getState();
    const { isSyncConfigured } = await import('../sync/client');
    if (!isSyncConfigured() || !state.syncEmail || !state.sessionKey) return;
    if (state.syncStatus === 'syncing') return;

    set({ syncStatus: 'syncing' });
    const kdf = (await db.meta.get('kdfParams'))?.value as KdfParams;
    let remote: RemoteVault | null = null;
    try {
      const { supabaseGateway } = await import('../sync/gateway');
      const { syncNow } = await import('../sync/vaultSync');
      const { exportBackup, getDailyBudget, importBackup } = await import('../db/repo');
      const { getDeviceId } = await import('../sync/deviceId');

      // The edits a sync covers are those made before it copied the data. Any
      // made while it runs must still count as unsynced afterwards.
      let coveredEpoch = useAppStore.getState().dataEpoch;
      const gateway = supabaseGateway();
      const dirty = useAppStore.getState().dataEpoch !== useAppStore.getState().lastSyncedEpoch;
      let safetyJson: string | null = null;
      const result = await syncNow({
        gateway: {
          ...gateway,
          fetch: async () => {
            remote = await gateway.fetch();
            return remote;
          },
        },
        sessionKey: state.sessionKey,
        kdf,
        deviceId: getDeviceId(),
        localVersion: useAppStore.getState().syncVersion,
        dirty,
        exportBackup: () => {
          coveredEpoch = useAppStore.getState().dataEpoch;
          return exportBackup();
        },
        importBackup: async (json) => {
          await importBackup(json);
          coveredEpoch = useAppStore.getState().dataEpoch;
        },
        // Held in memory: the pull's import replaces the whole meta table, so
        // the snapshot is written after it (below), not before.
        saveSafetyBackup: (json) => {
          safetyJson = json;
        },
        onVersion: async (version) => {
          await db.meta.put({ key: 'sync', value: { version } });
          set({ syncVersion: version, lastSyncedEpoch: coveredEpoch });
          if (useAppStore.getState().dataEpoch === coveredEpoch) {
            set({ dirtyMarked: false });
            await db.meta.delete('dirty');
          }
        },
      });

      // A pull replaced local data — reload decrypted caches + settings.
      if (result.action === 'pull') {
        if (safetyJson !== null) {
          await db.meta.put({ key: 'sync-safety', value: { json: safetyJson, at: Date.now() } });
        }
        const settingsRow = await db.meta.get('settings');
        set({
          syncReplacedEdits: dirty,
          accounts: null,
          categories: null,
          transactions: null,
          transactionsEpoch: -1,
          dailyBudget: await getDailyBudget(),
          settings: (settingsRow?.value as Settings) ?? DEFAULT_SETTINGS,
        });
      }
      set({ syncStatus: 'idle', lastSyncedAt: Date.now() });
    } catch {
      // Another passphrase (changed elsewhere, or a device set up on its own)
      // will fail every time, so it needs the user rather than a retry.
      // Only when there is something to bring in: after changing the passphrase
      // here, the server differs too, until the upload gets through.
      const incoming = remote as RemoteVault | null; // set inside the callback above
      const locked =
        incoming !== null &&
        incoming.version > useAppStore.getState().syncVersion &&
        incoming.kdf.saltB64 !== kdf.saltB64;
      set({ syncStatus: locked ? 'passphrase' : 'error' });
    }
  },

  async restoreFromSync(email, password, passphrase) {
    const { signIn } = await import('../sync/auth');
    await signIn(email, password);
    await useAppStore.getState().openSyncedVault(passphrase);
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
    await db.meta.put({ key: 'sync', value: { version: remote.version } });
    await db.meta.delete('dirty');
    if (snapshot !== null) {
      await db.meta.put({ key: 'sync-safety', value: { json: snapshot, at: Date.now() } });
    }

    // Boot into the restored vault.
    useAppStore.getState().lockNow();
    set({ syncStatus: 'idle' });
    await useAppStore.getState().init();
    await useAppStore.getState().unlock(passphrase);
  },
}));

/** Confirm a completed action (saved, deleted, exported) without interrupting. */
export function showToast(message: string): void {
  useAppStore.setState({ toast: message, error: null });
}

/** Say that an action didn't go through. */
export function showError(err: unknown): void {
  const { name, inner } = (err ?? {}) as { name?: string; inner?: { name?: string } };
  const full = [name, inner?.name].includes('QuotaExceededError'); // Dexie wraps some
  useAppStore.setState({
    toast: null,
    error: full
      ? 'That wasn’t saved: this device is out of storage. Free up some space, then try again.'
      : 'Something went wrong and that didn’t finish. Please try again.',
  });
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
