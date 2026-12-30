// The only module that reads/writes accounts and transactions. Callers pass
// and receive plaintext; envelope crypto happens here, using the session key
// (throws while the vault is locked, so nothing plaintext can ever be written).

import Dexie, { type Transaction as DbTransaction } from 'dexie';
import {
  decryptField,
  encryptField,
  fromBase64,
  toBase64,
  type Envelope,
} from '../crypto/envelope';
import {
  createKeycheck,
  deriveKey,
  generateSalt,
  KDF_ITERATIONS,
  verifyKeycheck,
} from '../crypto/keys';
import { getSessionKey, useAppStore } from '../store/useAppStore';
import type { ColumnMapping, DateOrder, DecimalStyle } from '../lib/csv/normalize';
import type { Encoding } from '../lib/csv/parse';
import { computeCatchUp, nextOccurrence } from '../lib/recurrence';
import { addDays, todayISO } from '../lib/dates';
import { mergeVaults, sameRow, sameVault, VAULT_TABLES, type Row, type VaultData } from '../sync/mergeVault';
import {
  db,
  type AccountRow,
  type CategoryRow,
  type AccountType,
  type CategoryType,
  type Frequency,
  type ImportPresetRow,
  type KdfParams,
  type RecurringRuleRow,
  type TransactionRow,
} from './db';
import { newId } from './ids';

/** Set on a transaction that moves rows as they are, so it is not taken for an edit. */
type VaultTransaction = DbTransaction & { keepStamps?: boolean };

// Mark the vault dirty on any data-table write so auto-sync knows to push, and give
// rows what merging needs: an id no other device hands out, and the time of the edit.
// Table hooks cover every mutation (manual, import, recurring, restore) without
// touching each function. touchData is just a counter bump — cheap and safe.
for (const name of VAULT_TABLES) {
  const table = db.table(name);
  const touch = () => useAppStore.getState().touchData();
  table.hook('creating', (id) => {
    touch();
    return id ?? newId();
  });
  table.hook('updating', (changes, _id, _row, tx: VaultTransaction) => {
    if (Object.keys(changes).length === 0) return undefined; // saved as it was
    touch();
    return tx.keepStamps ? undefined : { updatedAt: Date.now() };
  });
  table.hook('deleting', touch);
}

// Fields already decrypted under a session key, by ciphertext, so reloading the
// history only decrypts what changed. Goes away with the key when the app locks.
const opened = new WeakMap<CryptoKey, Map<string, string>>();

async function openField(key: CryptoKey, env: Envelope): Promise<string> {
  let fields = opened.get(key);
  if (!fields) opened.set(key, (fields = new Map()));
  const id = env.iv + env.ct;
  const known = fields.get(id);
  if (known !== undefined) return known;
  const plain = await decryptField(key, env);
  fields.set(id, plain);
  return plain;
}

/**
 * Encrypt a value that may not have changed. If it didn't, its envelope stays: a new
 * one always looks different, and sync would take that for an edit of this field.
 */
async function sealAgain(
  key: CryptoKey,
  stored: Envelope | null | undefined,
  plain: string,
): Promise<Envelope> {
  const current = stored && (await openField(key, stored).catch(() => null));
  return stored && current === plain ? stored : encryptField(key, plain);
}

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  /** ISO code; null = the main one, from Settings. */
  currency: string | null;
  startingBalance: number;
  /** The balance being saved towards, in minor units; null = none. */
  goal: number | null;
  goalBy: string | null;
  archived: boolean;
  createdAt: number;
}

export interface Transaction {
  id: number;
  date: string;
  accountId: number;
  categoryId: number | null;
  amount: number;
  note: string;
  transferGroupId: string | null;
  /** Logged by a CSV import or a recurring rule rather than typed in. */
  automatic: boolean;
  createdAt: number;
}

// --- accounts ---

export interface NewAccount {
  name: string;
  type: AccountType;
  startingBalance: number;
  currency?: string | null;
  goal?: number | null;
  goalBy?: string | null;
}

export async function addAccount(input: NewAccount): Promise<number> {
  const key = getSessionKey();
  return db.accounts.add({
    name: input.name,
    type: input.type,
    currency: input.currency ?? null,
    startingBalanceEnc: await encryptField(key, String(input.startingBalance)),
    goalEnc: input.goal == null ? null : await encryptField(key, String(input.goal)),
    goalBy: input.goalBy ?? null,
    archived: false,
    createdAt: Date.now(),
  });
}

export async function updateAccount(
  id: number,
  patch: Partial<NewAccount>,
): Promise<void> {
  const key = getSessionKey();
  const changes: Partial<AccountRow> = {};
  if (patch.name !== undefined) changes.name = patch.name;
  if (patch.type !== undefined) changes.type = patch.type;
  if (patch.currency !== undefined) changes.currency = patch.currency;
  if (patch.goalBy !== undefined) changes.goalBy = patch.goalBy;
  const stored = await db.accounts.get(id);
  if (patch.startingBalance !== undefined) {
    changes.startingBalanceEnc = await sealAgain(
      key, stored?.startingBalanceEnc, String(patch.startingBalance),
    );
  }
  if (patch.goal !== undefined) {
    changes.goalEnc =
      patch.goal === null ? null : await sealAgain(key, stored?.goalEnc, String(patch.goal));
  }
  await db.accounts.update(id, changes);
}

/**
 * Deletes the account, its transactions and recurring rules, and both legs of
 * any transfer touching it.
 */
export async function deleteAccount(id: number): Promise<void> {
  getSessionKey();
  await db.transaction('rw', db.accounts, db.transactions, db.recurringRules, async () => {
    await db.recurringRules.filter((r) => r.accountId === id).delete();
    const rows = await db.transactions.where('accountId').equals(id).toArray();
    const groupIds = rows
      .map((r) => r.transferGroupId)
      .filter((g): g is string => g !== null);
    await db.transactions.where('accountId').equals(id).delete();
    if (groupIds.length > 0) {
      await db.transactions.where('transferGroupId').anyOf(groupIds).delete();
    }
    await db.accounts.delete(id);
  });
}

export async function listAccounts(): Promise<Account[]> {
  const key = getSessionKey();
  const rows = await db.accounts.toArray();
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id!,
      name: row.name,
      type: row.type,
      currency: row.currency ?? null,
      startingBalance: Number(await decryptField(key, row.startingBalanceEnc)),
      // Unreadable if the passphrase was changed by a version without goals.
      goal: row.goalEnc ? await decryptField(key, row.goalEnc).then(Number, () => null) : null,
      goalBy: row.goalBy ?? null,
      archived: row.archived,
      createdAt: row.createdAt,
    })),
  );
}

// --- categories ---

export interface Category {
  id: number;
  name: string;
  type: CategoryType;
  monthlyCap: number | null;
  color: string;
  archived: boolean;
  /** The general category this one sits inside; null = it is a general one. */
  parentId: number | null;
  icon: string | null;
}

export interface NewCategory {
  name: string;
  type: CategoryType;
  monthlyCap: number | null;
  color: string;
  parentId?: number | null;
  icon?: string | null;
}

export async function addCategory(input: NewCategory): Promise<number> {
  const key = getSessionKey();
  return db.categories.add({
    name: input.name,
    type: input.type,
    monthlyCapEnc:
      input.monthlyCap === null ? null : await encryptField(key, String(input.monthlyCap)),
    color: input.color,
    archived: false,
    parentId: input.parentId ?? null,
    icon: input.icon ?? null,
  });
}

export async function updateCategory(
  id: number,
  patch: Partial<NewCategory>,
): Promise<void> {
  const key = getSessionKey();
  const changes: Partial<CategoryRow> = {};
  if (patch.name !== undefined) changes.name = patch.name;
  if (patch.type !== undefined) changes.type = patch.type;
  if (patch.color !== undefined) changes.color = patch.color;
  if (patch.parentId !== undefined) changes.parentId = patch.parentId;
  if (patch.icon !== undefined) changes.icon = patch.icon;
  if (patch.monthlyCap !== undefined) {
    const stored = (await db.categories.get(id))?.monthlyCapEnc;
    changes.monthlyCapEnc =
      patch.monthlyCap === null ? null : await sealAgain(key, stored, String(patch.monthlyCap));
  }
  await db.categories.update(id, changes);
}

/**
 * Deletes the category. Its transactions and recurring rules become
 * uncategorized; categories inside it stay, as general ones.
 */
export async function deleteCategory(id: number): Promise<void> {
  getSessionKey();
  await db.transaction('rw', db.categories, db.transactions, db.recurringRules, async () => {
    await db.transactions.where('categoryId').equals(id).modify({ categoryId: null });
    await db.recurringRules.filter((r) => r.categoryId === id).modify({ categoryId: null });
    await db.categories.filter((c) => c.parentId === id).modify({ parentId: null });
    await db.categories.delete(id);
  });
}

/**
 * Only a general category of the same type can hold others. Anything else (a
 * deleted parent, a loop, a third level) reads as "no parent", so every screen
 * can rely on exactly two levels.
 */
function validParentId(row: CategoryRow, byId: Map<number | undefined, CategoryRow>): number | null {
  const parent = row.parentId == null ? undefined : byId.get(row.parentId);
  return parent && parent.parentId == null && parent.type === row.type ? parent.id! : null;
}

/** How many transactions would lose their category if these were deleted. */
export function countTransactionsIn(categoryIds: number[]): Promise<number> {
  return db.transactions.where('categoryId').anyOf(categoryIds).count();
}

export async function listCategories(): Promise<Category[]> {
  const key = getSessionKey();
  const rows = await db.categories.toArray();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const categories = await Promise.all(
    rows.map(async (row) => ({
      id: row.id!,
      name: row.name,
      type: row.type,
      monthlyCap:
        row.monthlyCapEnc === null ? null : Number(await decryptField(key, row.monthlyCapEnc)),
      color: row.color,
      archived: row.archived,
      parentId: validParentId(row, byId),
      icon: row.icon ?? null,
    })),
  );
  return categories.sort((a, b) => a.name.localeCompare(b.name));
}

// --- transactions ---

export interface NewTransaction {
  date: string;
  accountId: number;
  categoryId?: number | null;
  amount: number;
  note?: string;
}

export async function addTransaction(input: NewTransaction): Promise<number> {
  const key = getSessionKey();
  return db.transactions.add({
    date: input.date,
    accountId: input.accountId,
    categoryId: input.categoryId ?? null,
    amountEnc: await encryptField(key, String(input.amount)),
    noteEnc: await encryptField(key, input.note ?? ''),
    transferGroupId: null,
    createdAt: Date.now(),
  });
}

/** False when there is no such transaction any more (deleted on another device). */
export async function updateTransaction(
  id: number,
  patch: Partial<NewTransaction>,
): Promise<boolean> {
  const key = getSessionKey();
  const stored = await db.transactions.get(id);
  if (!stored) return false;
  const changes: Partial<TransactionRow> = {};
  if (patch.date !== undefined) changes.date = patch.date;
  if (patch.accountId !== undefined) changes.accountId = patch.accountId;
  if (patch.categoryId !== undefined) changes.categoryId = patch.categoryId;
  if (patch.amount !== undefined) {
    changes.amountEnc = await sealAgain(key, stored.amountEnc, String(patch.amount));
  }
  if (patch.note !== undefined) {
    changes.noteEnc = await sealAgain(key, stored.noteEnc, patch.note);
  }
  await db.transactions.update(id, changes);
  return true;
}

/**
 * Deleting a transfer leg deletes its counterpart too. Returns how to take it back: the
 * same rows under the same ids, so other devices see an edit rather than new entries.
 */
export async function deleteTransaction(id: number): Promise<() => Promise<void>> {
  getSessionKey();
  const deleted = await db.transaction('rw', db.transactions, async () => {
    const row = await db.transactions.get(id);
    if (!row) return [];
    const rows =
      row.transferGroupId === null
        ? [row]
        : await db.transactions.where('transferGroupId').equals(row.transferGroupId).toArray();
    await db.transactions.bulkDelete(rows.map((r) => r.id!));
    return rows;
  });
  return async () => void (await db.transactions.bulkPut(deleted));
}

export interface TransactionFilter {
  accountId?: number;
  month?: string; // YYYY-MM
}

export async function listTransactions(filter: TransactionFilter = {}): Promise<Transaction[]> {
  return (await readTransactions(filter)).transactions;
}

/**
 * Newest first. A transaction that doesn't decrypt (a damaged row) is left out
 * and counted, so one can't take the whole history down with it.
 */
export async function readTransactions(
  filter: TransactionFilter = {},
): Promise<{ transactions: Transaction[]; unreadable: number }> {
  const key = getSessionKey();
  const { accountId, month } = filter;

  let rows: TransactionRow[];
  if (accountId !== undefined && month !== undefined) {
    rows = await db.transactions
      .where('[accountId+date]')
      .between([accountId, `${month}-01`], [accountId, `${month}-99`])
      .toArray();
  } else if (accountId !== undefined) {
    rows = await db.transactions.where('accountId').equals(accountId).toArray();
  } else if (month !== undefined) {
    rows = await db.transactions.where('date').between(`${month}-01`, `${month}-99`).toArray();
  } else {
    rows = await db.transactions.toArray();
  }

  const settled = await Promise.allSettled(
    rows.map(async (row) => ({
      id: row.id!,
      date: row.date,
      accountId: row.accountId,
      categoryId: row.categoryId,
      amount: Number(await openField(key, row.amountEnc)),
      note: await openField(key, row.noteEnc),
      transferGroupId: row.transferGroupId,
      automatic: row.importHash !== undefined || row.recurringRuleId !== undefined,
      createdAt: row.createdAt,
    })),
  );
  const transactions = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  transactions.sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id - a.id,
  );
  return { transactions, unreadable: rows.length - transactions.length };
}

// --- CSV import ---

export interface ImportRow {
  date: string;
  amount: number;
  note: string;
  importHash: string;
  categoryId?: number | null;
}

/** Bulk-add imported transactions (amount/note encrypted, importHash plaintext). */
export async function commitImport(
  accountId: number,
  rows: ImportRow[],
): Promise<number> {
  const key = getSessionKey();
  const records: TransactionRow[] = await Promise.all(
    rows.map(async (row) => ({
      date: row.date,
      accountId,
      categoryId: row.categoryId ?? null,
      amountEnc: await encryptField(key, String(row.amount)),
      noteEnc: await encryptField(key, row.note),
      transferGroupId: null,
      importHash: row.importHash,
      createdAt: Date.now(),
    })),
  );
  await db.transactions.bulkAdd(records);
  return records.length;
}

/** How many transactions of an account came from each imported row, to spot duplicates. */
export async function existingImportHashes(accountId: number): Promise<Map<string, number>> {
  getSessionKey();
  const rows = await db.transactions.where('accountId').equals(accountId).toArray();
  const counts = new Map<string, number>();
  for (const { importHash } of rows) {
    if (importHash) counts.set(importHash, (counts.get(importHash) ?? 0) + 1);
  }
  return counts;
}

// --- recurring rules ---

export interface RecurringRule {
  id: number;
  accountId: number;
  categoryId: number | null;
  amount: number;
  note: string;
  freq: Frequency;
  interval: number;
  startDate: string;
  nextRunDate: string;
  endDate: string | null;
  active: boolean;
}

export interface NewRecurringRule {
  accountId: number;
  categoryId: number | null;
  amount: number;
  note: string;
  freq: Frequency;
  interval: number;
  startDate: string;
  nextRunDate: string;
  endDate: string | null;
}

export async function addRecurringRule(input: NewRecurringRule): Promise<number> {
  const key = getSessionKey();
  return db.recurringRules.add({
    accountId: input.accountId,
    categoryId: input.categoryId,
    amountEnc: await encryptField(key, String(input.amount)),
    noteEnc: await encryptField(key, input.note),
    freq: input.freq,
    interval: input.interval,
    startDate: input.startDate,
    nextRunDate: input.nextRunDate,
    endDate: input.endDate,
    active: true,
  });
}

export async function updateRecurringRule(
  id: number,
  patch: Partial<NewRecurringRule & { active: boolean }>,
): Promise<void> {
  const key = getSessionKey();
  const changes: Partial<RecurringRuleRow> = {};
  for (const field of ['accountId', 'categoryId', 'freq', 'interval', 'startDate', 'nextRunDate', 'endDate', 'active'] as const) {
    if (patch[field] !== undefined) (changes as Record<string, unknown>)[field] = patch[field];
  }
  const stored = await db.recurringRules.get(id);
  if (patch.amount !== undefined) {
    changes.amountEnc = await sealAgain(key, stored?.amountEnc, String(patch.amount));
  }
  if (patch.note !== undefined) {
    changes.noteEnc = await sealAgain(key, stored?.noteEnc, patch.note);
  }
  await db.recurringRules.update(id, changes);
}

/** Turn a paused rule back on from today; what it missed while paused stays missed. */
export async function resumeRecurringRule(id: number, today: string = todayISO()): Promise<void> {
  getSessionKey();
  const row = await db.recurringRules.get(id);
  if (!row) return;
  const { nextRunDate } = computeCatchUp(row, addDays(today, -1));
  await db.recurringRules.update(id, { active: true, nextRunDate });
}

export function deleteRecurringRule(id: number): Promise<void> {
  return db.recurringRules.delete(id);
}

export async function listRecurringRules(): Promise<RecurringRule[]> {
  const key = getSessionKey();
  const rows = await db.recurringRules.toArray();
  const rules = await Promise.all(
    rows.map(async (row) => ({
      id: row.id!,
      accountId: row.accountId,
      categoryId: row.categoryId,
      amount: Number(await decryptField(key, row.amountEnc)),
      note: await decryptField(key, row.noteEnc),
      freq: row.freq,
      interval: row.interval,
      startDate: row.startDate,
      nextRunDate: row.nextRunDate,
      endDate: row.endDate,
      active: row.active,
    })),
  );
  return rules.sort((a, b) => a.nextRunDate.localeCompare(b.nextRunDate));
}

/** The transaction a rule logs on `date`. */
async function fromRule(
  rule: Pick<RecurringRule, 'id' | 'accountId' | 'categoryId' | 'amount' | 'note'>,
  date: string,
): Promise<TransactionRow> {
  const key = getSessionKey();
  return {
    date,
    accountId: rule.accountId,
    categoryId: rule.categoryId,
    amountEnc: await encryptField(key, String(rule.amount)),
    noteEnc: await encryptField(key, rule.note),
    transferGroupId: null,
    recurringRuleId: rule.id,
    createdAt: Date.now(),
  };
}

/**
 * Log a rule's next transaction today, for a bill paid before its date, and move on to
 * the one after so it isn't logged again. Returns how to take that back.
 */
export async function logRecurringNow(
  rule: RecurringRule,
  today: string = todayISO(),
): Promise<() => Promise<void>> {
  const record = await fromRule(rule, today);
  const anchorDay = Number(rule.startDate.slice(8, 10));
  const nextRunDate = nextOccurrence(rule.nextRunDate, rule.freq, rule.interval, anchorDay);
  const active = rule.endDate === null || nextRunDate <= rule.endDate;
  const id = await db.transaction('rw', db.transactions, db.recurringRules, async () => {
    await db.recurringRules.update(rule.id, { nextRunDate, active });
    return db.transactions.add(record);
  });
  return () =>
    db.transaction('rw', db.transactions, db.recurringRules, async () => {
      await db.transactions.delete(id);
      await db.recurringRules.update(rule.id, { nextRunDate: rule.nextRunDate, active: rule.active });
    });
}

/**
 * Generate any recurring transactions due on or before `today`, advancing each
 * rule's nextRunDate. Idempotent — safe to call on every unlock. Returns the
 * number of transactions created.
 */
export async function runDueRecurring(today: string = todayISO()): Promise<number> {
  const key = getSessionKey();
  const accountIds = new Set(await db.accounts.toCollection().primaryKeys());
  // Earlier versions could leave a rule without its account or without a date.
  const rows = (await db.recurringRules.toArray()).filter(
    (r) => r.active && r.nextRunDate !== '' && accountIds.has(r.accountId),
  );
  let created = 0;

  for (const row of rows) {
    const { dates, nextRunDate, deactivate } = computeCatchUp(
      { startDate: row.startDate, nextRunDate: row.nextRunDate, freq: row.freq, interval: row.interval, endDate: row.endDate },
      today,
    );
    if (dates.length === 0 && !deactivate) continue;

    const rule = {
      id: row.id!,
      accountId: row.accountId,
      categoryId: row.categoryId,
      amount: Number(await decryptField(key, row.amountEnc)),
      note: await decryptField(key, row.noteEnc),
    };
    const records = await Promise.all(dates.map((date) => fromRule(rule, date)));
    await db.transaction('rw', db.transactions, db.recurringRules, async () => {
      if (records.length > 0) await db.transactions.bulkAdd(records);
      await db.recurringRules.update(row.id!, { nextRunDate, active: !deactivate });
    });
    created += records.length;
  }
  return created;
}

// --- import presets ---

export interface ImportPreset {
  id: number;
  name: string;
  mapping: ColumnMapping;
  dateOrder: DateOrder;
  decimal: DecimalStyle | null;
  encoding: Encoding;
}

export type NewImportPreset = Omit<ImportPreset, 'id'>;

export function addImportPreset(input: NewImportPreset): Promise<number> {
  return db.importPresets.add(input as ImportPresetRow);
}

export async function listImportPresets(): Promise<ImportPreset[]> {
  const rows = await db.importPresets.toArray();
  return rows.map((row) => ({
    id: row.id!,
    name: row.name,
    mapping: row.mapping as ColumnMapping,
    dateOrder: row.dateOrder as DateOrder,
    decimal: row.decimal as DecimalStyle | null,
    encoding: row.encoding as Encoding,
  }));
}

export function deleteImportPreset(id: number): Promise<void> {
  return db.importPresets.delete(id);
}

// --- daily budget ---

/**
 * The amount each day's spending is measured against; null = none set. Also null
 * when it can't be decrypted: an app version from before this existed changes the
 * passphrase without re-encrypting it, and that must never block unlocking.
 */
export async function getDailyBudget(): Promise<number | null> {
  const key = getSessionKey();
  const row = await db.meta.get('dailyBudget');
  if (!row) return null;
  return decryptField(key, row.value as Envelope).then(Number, () => null);
}

export async function setDailyBudget(amount: number | null): Promise<void> {
  const key = getSessionKey();
  if (amount === null) await db.meta.delete('dailyBudget');
  else await db.meta.put({ key: 'dailyBudget', value: await encryptField(key, String(amount)) });
  useAppStore.setState({ dailyBudget: amount });
  // `meta` has no change hook, so tell sync about this one by hand.
  useAppStore.getState().touchData();
}

// --- encrypted backup ---

const BACKUP_FORMAT = 'budget-tracker-backup';

/**
 * Full snapshot as JSON. Financial fields stay AES-GCM envelopes, so the backup
 * is only usable with the original passphrase — the kdf params and keycheck are
 * included so the same passphrase unlocks it after a restore. No session key
 * needed: this copies raw rows without decrypting.
 */
export async function exportBackup(): Promise<string> {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    schemaVersion: db.verno, // Dexie's live schema version, not the stale meta row
    exportedAt: new Date().toISOString(),
    ...(await readVault()),
  });
}

async function readVault(): Promise<VaultData> {
  const [meta, ...rows] = await Promise.all([
    // Device-local bookkeeping stays out: the snapshot would otherwise nest a
    // full copy of the previous vault inside every backup and synced blob.
    db.meta.where('key').noneOf(['sync-safety', 'sync-base', 'dirty']).toArray(),
    ...VAULT_TABLES.map((name) => db.table<Row>(name).toArray()),
  ]);
  return { meta, tables: tablesFrom((_name, i) => rows[i]) };
}

function tablesFrom(rowsOf: (name: (typeof VAULT_TABLES)[number], i: number) => Row[]) {
  return Object.fromEntries(
    VAULT_TABLES.map((name, i) => [name, rowsOf(name, i)]),
  ) as VaultData['tables'];
}

function parseVault(json: string): VaultData {
  const parsed = JSON.parse(json);
  if (parsed?.format !== BACKUP_FORMAT || !parsed.tables || !parsed.meta) {
    throw new Error('Not a valid budget-tracker backup file.');
  }
  // Older backups lack the tables added since.
  return { meta: parsed.meta, tables: tablesFrom((name) => parsed.tables[name] ?? []) };
}

/** Replace all data with a backup's contents. The app must re-lock afterward. */
export async function importBackup(json: string): Promise<void> {
  const { meta, tables } = parseVault(json);
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()));
    await db.meta.bulkPut(meta);
    for (const name of VAULT_TABLES) await db.table<Row>(name).bulkPut(tables[name]);
  });
}

/**
 * Bring in the server's copy without losing what changed here since `baseJson`, the
 * last copy both agreed on. True if this device now has something the server lacks.
 */
export async function mergeBackup(remoteJson: string, baseJson: string): Promise<boolean> {
  const remote = parseVault(remoteJson);
  const base = parseVault(baseJson);
  // One transaction, so nothing saved meanwhile can slip between reading and writing.
  return db.transaction('rw', db.tables, async () => {
    (Dexie.currentTransaction as VaultTransaction).keepStamps = true;
    const local = await readVault();
    const merged = mergeVaults(base, local, remote);
    for (const name of VAULT_TABLES) {
      const table = db.table<Row>(name);
      const before = new Map(local.tables[name].map((row) => [row.id, row]));
      const after = new Set(merged.tables[name].map((row) => row.id));
      await table.bulkDelete([...before.keys()].filter((id) => !after.has(id)));
      await table.bulkPut(merged.tables[name].filter((row) => !sameRow(before.get(row.id), row)));
    }
    const kept = new Set(merged.meta.map((row) => row.key));
    await db.meta.bulkDelete(local.meta.map((row) => row.key).filter((key) => !kept.has(key)));
    await db.meta.bulkPut(merged.meta);
    return !sameVault(merged, remote);
  });
}

// --- change passphrase ---

function reEncrypt(oldKey: CryptoKey, newKey: CryptoKey, env: Envelope): Promise<Envelope> {
  return decryptField(oldKey, env).then((plain) => encryptField(newKey, plain));
}

/**
 * Re-encrypt every stored envelope under a new passphrase and swap the session
 * key. All Web Crypto runs OUTSIDE the Dexie transaction (awaiting a non-Dexie
 * promise inside one auto-commits it); only the final writes are transactional.
 */
export async function changePassphrase(
  currentPassphrase: string,
  newPassphrase: string,
): Promise<void> {
  const kdfRow = await db.meta.get('kdfParams');
  const keycheckRow = await db.meta.get('keycheck');
  if (!kdfRow || !keycheckRow) throw new Error('Vault is not initialized.');

  const kdf = kdfRow.value as KdfParams;
  const oldKey = await deriveKey(currentPassphrase, fromBase64(kdf.saltB64), kdf.iterations);
  if (!(await verifyKeycheck(oldKey, keycheckRow.value as Envelope))) {
    throw new Error('Current passphrase is incorrect.');
  }

  const newSalt = generateSalt();
  const newKey = await deriveKey(newPassphrase, newSalt);

  const [accounts, categories, transactions, rules] = await Promise.all([
    db.accounts.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.recurringRules.toArray(),
  ]);
  for (const a of accounts) {
    a.startingBalanceEnc = await reEncrypt(oldKey, newKey, a.startingBalanceEnc);
    // Unreadable (see listAccounts)? It already reads as "none", so make it that.
    if (a.goalEnc) a.goalEnc = await reEncrypt(oldKey, newKey, a.goalEnc).catch(() => null);
  }
  for (const c of categories) {
    if (c.monthlyCapEnc) c.monthlyCapEnc = await reEncrypt(oldKey, newKey, c.monthlyCapEnc);
  }
  for (const t of transactions) {
    t.amountEnc = await reEncrypt(oldKey, newKey, t.amountEnc);
    t.noteEnc = await reEncrypt(oldKey, newKey, t.noteEnc);
  }
  for (const r of rules) {
    r.amountEnc = await reEncrypt(oldKey, newKey, r.amountEnc);
    r.noteEnc = await reEncrypt(oldKey, newKey, r.noteEnc);
  }
  const dailyBudget = await db.meta.get('dailyBudget');
  if (dailyBudget) {
    // Unreadable (see getDailyBudget)? Leave it; it already reads as "none set".
    dailyBudget.value = await reEncrypt(oldKey, newKey, dailyBudget.value as Envelope).catch(
      () => dailyBudget.value,
    );
  }
  const newKeycheck = await createKeycheck(newKey);
  const newKdf: KdfParams = { saltB64: toBase64(newSalt), iterations: KDF_ITERATIONS, hash: 'SHA-256' };

  await db.transaction(
    'rw',
    [db.accounts, db.categories, db.transactions, db.recurringRules, db.meta],
    async () => {
      (Dexie.currentTransaction as VaultTransaction).keepStamps = true;
      await db.accounts.bulkPut(accounts);
      await db.categories.bulkPut(categories);
      await db.transactions.bulkPut(transactions);
      await db.recurringRules.bulkPut(rules);
      await db.meta.put({ key: 'kdfParams', value: newKdf });
      await db.meta.put({ key: 'keycheck', value: newKeycheck });
      if (dailyBudget) await db.meta.put(dailyBudget);
    },
  );

  useAppStore.setState({ sessionKey: newKey });
  // Upload under the new key even if the vault holds no rows to trip the hooks.
  useAppStore.getState().touchData();
}

// --- transfers ---

export interface NewTransfer {
  fromAccountId: number;
  toAccountId: number;
  amount: number; // positive minor units
  /** What arrived, when the two accounts are in different currencies. */
  receivedAmount?: number;
  date: string;
  note?: string;
}

type StoredPair = [sent: TransactionRow, received: TransactionRow];

/** What the two entries of a transfer hold. `stored` = the ones being changed, if any. */
function transferSides(input: NewTransfer, stored?: StoredPair) {
  const key = getSessionKey();
  const side = async (accountId: number, amount: number, row?: TransactionRow) => ({
    date: input.date,
    accountId,
    amountEnc: await sealAgain(key, row?.amountEnc, String(amount)),
    noteEnc: await sealAgain(key, row?.noteEnc, input.note ?? ''),
  });
  return Promise.all([
    side(input.fromAccountId, -input.amount, stored?.[0]),
    side(input.toAccountId, input.receivedAmount ?? input.amount, stored?.[1]),
  ]);
}

export async function addTransfer(
  input: NewTransfer,
  transferGroupId: string = crypto.randomUUID(),
): Promise<string> {
  const createdAt = Date.now();
  const sides = await transferSides(input);
  await db.transactions.bulkAdd(
    sides.map((side) => ({ ...side, categoryId: null, transferGroupId, createdAt })),
  );
  return transferGroupId;
}

/**
 * Change both sides of a transfer. If it isn't a whole pair any more (a side is
 * damaged, or it was deleted on another device), it is written afresh.
 */
export async function updateTransfer(transferGroupId: string, input: NewTransfer): Promise<void> {
  const key = getSessionKey();
  const rows = await db.transactions.where('transferGroupId').equals(transferGroupId).toArray();
  const amounts = await Promise.all(
    rows.map((row) => openField(key, row.amountEnc).then(Number, () => 0)),
  );
  const sent = rows.find((_row, i) => amounts[i] < 0);
  const received = rows.find((_row, i) => amounts[i] > 0);
  if (rows.length !== 2 || !sent || !received) {
    await db.transactions.bulkDelete(rows.map((row) => row.id!));
    await addTransfer(input, transferGroupId);
    return;
  }
  const [out, back] = await transferSides(input, [sent, received]);
  await db.transaction('rw', db.transactions, async () => {
    await db.transactions.update(sent.id!, out);
    await db.transactions.update(received.id!, back);
  });
}
