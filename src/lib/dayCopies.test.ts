import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '../db/db';
import { addAccount, addTransaction, deleteAccount, listAccounts, listTransactions } from '../db/repo';
import { useAppStore } from '../store/useAppStore';
import { PASSPHRASE, resetApp, resetToLocked, unlockVault } from '../test/helpers';
import { clearCopies, goBackTo, keepDayCopy, listCopies } from './dayCopies';

const at = (day: string, time = '09:00') => vi.setSystemTime(new Date(`${day}T${time}`));

beforeEach(async () => {
  await resetApp();
  await unlockVault();
  vi.useFakeTimers({ toFake: ['Date'] });
  at('2026-12-28');
});
afterEach(() => void vi.useRealTimers());

const add = async (name = 'Wallet') => addAccount({ name, type: 'cash', startingBalance: 123456 });

describe('keeping copies', () => {
  test('one a day, newest first, with how many entries it holds', async () => {
    const accountId = await add();
    await keepDayCopy();
    await addTransaction({ date: '2026-12-28', accountId, amount: -100 });
    at('2026-12-28', '18:00');
    await keepDayCopy(); // later the same day: the morning's stays
    at('2026-12-29');
    await keepDayCopy();
    expect(await listCopies()).toEqual([
      expect.objectContaining({ day: '2026-12-29', entries: 1, earlierPassphrase: false }),
      expect.objectContaining({ day: '2026-12-28', entries: 0, earlierPassphrase: false }),
    ]);
  });

  test('a day on which nothing had changed takes no room', async () => {
    await add();
    await keepDayCopy();
    at('2026-12-29');
    await keepDayCopy();
    expect((await listCopies()).map((c) => c.day)).toEqual(['2026-12-28']);
  });

  test('the last fourteen; older ones go', async () => {
    for (let day = 1; day <= 16; day++) {
      at(`2027-01-${String(day).padStart(2, '0')}`);
      await add(`Account ${day}`);
      await keepDayCopy();
    }
    const days = (await listCopies()).map((c) => c.day);
    expect(days).toHaveLength(14);
    expect([days[0], days.at(-1)]).toEqual(['2027-01-16', '2027-01-03']);
  });

  test('amounts in them are encrypted, and they stay out of backups and syncing', async () => {
    await add();
    await keepDayCopy();
    const stored = await new Dexie('budget-tracker-copies').open();
    const [copy] = await stored.table('copies').toArray();
    stored.close();
    expect(copy.json).toContain('Wallet');
    expect(copy.json).not.toContain('123456');
    expect((await db.meta.toArray()).map((row) => row.key).join()).not.toMatch(/cop(y|ies)/);
  });

  test('unlocking keeps one, from before anything is logged or synced', async () => {
    await add();
    await resetToLocked();
    await useAppStore.getState().unlock(PASSPHRASE);
    await vi.waitFor(async () => expect(await listCopies()).toHaveLength(1));
  });
});

describe('going back', () => {
  test('undoes everything since, keeps where things were, and syncs as a change', async () => {
    const accountId = await add();
    await addTransaction({ date: '2026-12-28', accountId, amount: -100, note: 'Lunch' });
    await keepDayCopy();
    await db.meta.put({ key: 'sync', value: { version: 7 } });
    at('2026-12-29');
    await deleteAccount(accountId);
    await add('By mistake');

    const [copy] = await listCopies();
    await goBackTo(copy.at);
    expect(useAppStore.getState().lockStatus).toBe('locked');
    await useAppStore.getState().unlock(PASSPHRASE);
    expect((await listAccounts()).map((a) => a.name)).toEqual(['Wallet']);
    expect(await listTransactions()).toMatchObject([{ note: 'Lunch', amount: -100 }]);
    // The place in the sync history stays, so this uploads instead of being replaced.
    expect((await db.meta.get('sync'))?.value).toEqual({ version: 7 });

    const [before] = await listCopies();
    expect(before).toMatchObject({ day: '2026-12-29', entries: 0 });
    await goBackTo(before.at);
    await useAppStore.getState().unlock(PASSPHRASE);
    expect((await listAccounts()).map((a) => a.name)).toEqual(['By mistake']);
  });

  test('a copy made under an earlier passphrase says so', async () => {
    await add();
    await keepDayCopy();
    const kdf = (await db.meta.get('kdfParams'))!;
    await db.meta.put({ ...kdf, value: { ...(kdf.value as object), saltB64: 'another' } });
    expect(await listCopies()).toMatchObject([{ earlierPassphrase: true }]);
  });

  test('clearing leaves none', async () => {
    await add();
    await keepDayCopy();
    await clearCopies();
    expect(await listCopies()).toEqual([]);
  });
});
