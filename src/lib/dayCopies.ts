// Copies of the whole vault from earlier days, kept on this device. Syncing carries a
// mistake to every device within seconds and the server holds only the latest version, so
// these are the way back. They hold the same encrypted rows as a backup file, in a
// database of their own: restoring clears the main one, and backups must not contain them.

import Dexie, { type Table } from 'dexie';
import { db, type KdfParams } from '../db/db';
import { exportBackup } from '../db/repo';
import { restoreBackup } from './backupFile';
import { todayISO } from './dates';

const KEPT = 14;

export interface DayCopy {
  /** Epoch ms; also its id. */
  at: number;
  day: string;
  /** How many transactions it holds, to tell copies apart. */
  entries: number;
  /** Made under a passphrase that has been changed since. */
  earlierPassphrase: boolean;
}

interface CopyRow {
  at: number;
  day: string;
  entries: number;
  saltB64: string;
  json: string;
}

class CopiesDB extends Dexie {
  copies!: Table<CopyRow, number>;

  constructor() {
    super('budget-tracker-copies');
    this.version(1).stores({ copies: 'at, day' });
  }
}

const { copies } = new CopiesDB();

const currentSalt = async () =>
  ((await db.meta.get('kdfParams'))?.value as KdfParams | undefined)?.saltB64 ?? '';

/** The same data exported at another moment is the same copy. */
const withoutMoment = (json?: string) => json?.replace(/"exportedAt":"[^"]*"/, '');

async function keepCopy(day: string): Promise<void> {
  const [json, entries, saltB64, newest] = await Promise.all([
    exportBackup(),
    db.transactions.count(),
    currentSalt(),
    copies.orderBy('at').last(),
  ]);
  if (withoutMoment(newest?.json) === withoutMoment(json)) return;
  await copies.put({ at: Date.now(), day, entries, saltB64, json });
  const all = await copies.orderBy('at').primaryKeys();
  await copies.bulkDelete(all.slice(0, -KEPT));
}

/** Once a day, on the first unlock. A day on which nothing had changed needs none. */
export async function keepDayCopy(day: string = todayISO()): Promise<void> {
  if ((await copies.where('day').equals(day).count()) === 0) await keepCopy(day);
}

/** Newest first. */
export async function listCopies(): Promise<DayCopy[]> {
  const [rows, salt] = await Promise.all([copies.orderBy('at').reverse().toArray(), currentSalt()]);
  return rows.map(({ at, day, entries, saltB64 }) => ({
    at,
    day,
    entries,
    earlierPassphrase: saltB64 !== salt,
  }));
}

/** Replace everything with that copy, and lock. Keeps one of how things are now first. */
export async function goBackTo(at: number): Promise<void> {
  const copy = await copies.get(at);
  if (!copy) return;
  await keepCopy(todayISO());
  await restoreBackup(copy.json);
}

export async function clearCopies(): Promise<void> {
  await copies.clear();
}
