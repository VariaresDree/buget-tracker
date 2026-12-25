// Download the encrypted vault as a JSON file and record when it happened, so
// both Settings and the first-run wizard trigger an identical backup and the
// "last backed up" nudge stays accurate.
import { exportBackup, importBackup } from '../db/repo';
import { db } from '../db/db';
import { showToast, useAppStore } from '../store/useAppStore';
import { todayISO } from './dates';

/** Hand the user a file to save; `name` gets today's date and the extension. */
export function saveFile(name: string, ext: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${todayISO()}.${ext}`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadBackup(): Promise<void> {
  saveFile('budget-backup', 'json', await exportBackup(), 'application/json');

  const at = Date.now();
  await db.meta.put({ key: 'lastBackupAt', value: at });
  useAppStore.setState({ lastBackupAt: at });
  showToast('Backup downloaded');
}

export interface SafetySnapshot {
  json: string;
  at: number;
}

/** The copy of this device's data saved just before a sync replaced it, if any. */
export async function getSafetySnapshot(): Promise<SafetySnapshot | null> {
  return ((await db.meta.get('sync-safety'))?.value as SafetySnapshot | undefined) ?? null;
}

/**
 * Replace everything with a backup and lock the app (it may have another
 * passphrase). This device's place in the sync history is kept and the vault is
 * marked unsynced, so the next sync uploads the restored data; otherwise the
 * older version number inside the backup would make sync pull straight over it.
 */
export async function restoreBackup(json: string): Promise<void> {
  const syncRows = await db.meta.bulkGet(['sync', 'sync-base']);
  await importBackup(json);
  await db.meta.bulkPut(syncRows.filter((row) => row !== undefined));
  await db.meta.put({ key: 'dirty', value: true });
  useAppStore.getState().lockNow();
}

/** Bring back this device's pre-sync data. */
export async function restoreSafetySnapshot(): Promise<void> {
  const snapshot = await getSafetySnapshot();
  if (snapshot) await restoreBackup(snapshot.json);
}
