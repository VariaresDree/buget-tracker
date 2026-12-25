// Three-way merge of two copies of the vault that grew apart since `base`, the
// last one both agreed on. Works on raw rows: encrypted fields are compared and
// moved as they are, never opened. Pure, and the same result on every device.

import { newId } from '../db/ids';
import type { MetaRow } from '../db/db';

export const VAULT_TABLES = [
  'accounts', 'categories', 'transactions', 'recurringRules', 'importPresets',
] as const;
type TableName = (typeof VAULT_TABLES)[number];

export interface Row {
  id: number;
  createdAt?: number;
  updatedAt?: number;
  [field: string]: unknown;
}

export interface VaultData {
  meta: MetaRow[];
  tables: Record<TableName, Row[]>;
}

/** Settings that follow the user. Every other meta row belongs to its device. */
const SHARED_META = ['settings', 'dailyBudget'];

/** Fields that hold the id of a row in another table. */
const LINKS: Partial<Record<TableName, Record<string, TableName>>> = {
  categories: { parentId: 'categories' },
  transactions: { accountId: 'accounts', categoryId: 'categories', recurringRuleId: 'recurringRules' },
  recurringRules: { accountId: 'accounts', categoryId: 'categories' },
};

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function fieldsOf(...rows: (object | undefined)[]): string[] {
  return [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))];
}

export function sameRow(a: Row | undefined, b: Row | undefined): boolean {
  return !!a && !!b && fieldsOf(a, b).every((field) => same(a[field], b[field]));
}

const byId = (rows: Row[]) => new Map(rows.map((row) => [row.id, row]));
const stamp = (row: Row) => row.updatedAt ?? row.createdAt ?? 0;

/** Each field from whichever side changed it; if both did, from the later edit. */
function mergeRow(base: Row | undefined, local: Row, remote: Row): Row {
  const later = stamp(local) > stamp(remote) ? local : remote;
  const row: Row = { id: remote.id };
  for (const field of fieldsOf(remote, local)) {
    const [b, l, r] = [base?.[field], local[field], remote[field]];
    let value = later[field];
    if (same(l, r) || (base && same(l, b))) value = r;
    else if (base && same(r, b)) value = l;
    // Both ran the schedule: the later date is the one that won't log a day twice.
    else if (field === 'nextRunDate') value = String(l) > String(r) ? l : r;
    if (value !== undefined) row[field] = value;
  }
  return row;
}

/** Ids were once handed out as 1, 2, 3 on each device, so an equal one proves nothing. */
const FIRST_UNIQUE_ID = 2 ** 40;

function isSameThing(local: Row, remote: Row): boolean {
  if (local.id >= FIRST_UNIQUE_ID || sameRow(local, remote)) return true;
  return local.createdAt !== undefined && local.createdAt === remote.createdAt;
}

/** Give local rows a new id where the server uses theirs for something else. */
function renumberClashes(base: VaultData, local: VaultData, remote: VaultData): VaultData {
  const renamed = {} as Record<TableName, Map<number, number>>;
  for (const table of VAULT_TABLES) {
    const [inBase, inRemote] = [byId(base.tables[table]), byId(remote.tables[table])];
    renamed[table] = new Map(
      local.tables[table]
        .filter(({ id }) => !inBase.has(id) && inRemote.has(id))
        .filter((row) => !isSameThing(row, inRemote.get(row.id)!))
        .map((row) => [row.id, newId()]),
    );
  }
  if (VAULT_TABLES.every((table) => renamed[table].size === 0)) return local;

  const tables = {} as VaultData['tables'];
  for (const table of VAULT_TABLES) {
    tables[table] = local.tables[table].map((old) => {
      const row: Row = { ...old, id: renamed[table].get(old.id) ?? old.id };
      for (const [field, target] of Object.entries(LINKS[table] ?? {})) {
        const id = renamed[target].get(old[field] as number);
        if (id !== undefined) row[field] = id;
      }
      return row;
    });
  }
  return { ...local, tables };
}

/** What both devices can log on their own: a rule's day, or a line of a statement. */
function twinKey(row: Row): string | null {
  if (row.recurringRuleId !== undefined) return `rule ${row.recurringRuleId} ${row.date}`;
  if (row.importHash !== undefined) return `import ${row.accountId} ${row.importHash}`;
  return null;
}

function mergeTable(base: Row[], local: Row[], remote: Row[]): Row[] {
  const [inBase, inLocal, inRemote] = [byId(base), byId(local), byId(remote)];
  const merged = new Map<number, Row>();
  const twins = new Map<string, Row[]>();

  for (const row of remote) {
    const [was, mine] = [inBase.get(row.id), inLocal.get(row.id)];
    if (mine) merged.set(row.id, mergeRow(was, mine, row));
    // Deleted here, and not touched there since: stays deleted.
    else if (!sameRow(was, row)) merged.set(row.id, row);
    const key = twinKey(row);
    if (key && !was && !mine) twins.set(key, [...(twins.get(key) ?? []), row]);
  }
  for (const row of local) {
    if (inRemote.has(row.id) || sameRow(inBase.get(row.id), row)) continue;
    const twin = inBase.has(row.id) ? undefined : twins.get(twinKey(row) ?? '')?.shift();
    if (!twin) merged.set(row.id, row);
    else if (row.updatedAt !== undefined) {
      merged.set(twin.id, mergeRow(undefined, { ...row, id: twin.id }, twin));
    }
  }
  return [...merged.values()];
}

/** One device can delete what the other just used. Nothing may point at a missing row. */
function repairLinks(merged: VaultData, local: VaultData, remote: VaultData): void {
  const { accounts, categories, transactions, recurringRules } = merged.tables;
  const accountIds = new Set(accounts.map((a) => a.id));
  const categoryIds = new Set(categories.map((c) => c.id));
  const [localAccounts, remoteAccounts] = [byId(local.tables.accounts), byId(remote.tables.accounts)];

  for (const rows of [transactions, recurringRules]) {
    rows.forEach((row, i) => {
      const accountId = row.accountId as number;
      const account = remoteAccounts.get(accountId) ?? localAccounts.get(accountId);
      if (!accountIds.has(accountId) && account) {
        accounts.push(account);
        accountIds.add(accountId);
      }
      if (row.categoryId != null && !categoryIds.has(row.categoryId as number)) {
        rows[i] = { ...row, categoryId: null };
      }
    });
  }
}

function mergeMeta(base: MetaRow[], local: MetaRow[], remote: MetaRow[]): MetaRow[] {
  const merged = local.filter((row) => !SHARED_META.includes(row.key));
  for (const key of SHARED_META) {
    const [b, l, r] = [base, local, remote].map((rows) => rows.find((row) => row.key === key)?.value);
    let value = same(r, b) ? l : r; // both changed it: the server's stands
    if (key === 'settings' && l && r) {
      const [was, mine, theirs] = [b ?? {}, l, r] as Record<string, unknown>[];
      value = Object.fromEntries(
        fieldsOf(theirs, mine).map((f) => [f, same(theirs[f], was[f]) ? mine[f] : theirs[f]]),
      );
    }
    if (value !== undefined) merged.push({ key, value });
  }
  return merged;
}

export function mergeVaults(base: VaultData, mine: VaultData, remote: VaultData): VaultData {
  const local = renumberClashes(base, mine, remote);
  const tables = {} as VaultData['tables'];
  for (const table of VAULT_TABLES) {
    tables[table] = mergeTable(base.tables[table], local.tables[table], remote.tables[table]);
  }
  const merged = { meta: mergeMeta(base.meta, local.meta, remote.meta), tables };
  repairLinks(merged, local, remote);
  return merged;
}

/** Whether two copies hold the same data, leaving out what belongs to one device. */
export function sameVault(a: VaultData, b: VaultData): boolean {
  const meta = (v: VaultData, key: string) => v.meta.find((row) => row.key === key)?.value;
  return (
    SHARED_META.every((key) => {
      const [x, y] = [meta(a, key), meta(b, key)] as Record<string, unknown>[];
      return same(x, y) || (!!x && !!y && fieldsOf(x, y).every((f) => same(x[f], y[f])));
    }) &&
    VAULT_TABLES.every((table) => {
      const other = byId(b.tables[table]);
      return (
        a.tables[table].length === other.size &&
        a.tables[table].every((row) => sameRow(row, other.get(row.id)))
      );
    })
  );
}
