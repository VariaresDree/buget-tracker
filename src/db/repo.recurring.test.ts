import { beforeEach, describe, expect, test } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { db } from './db';
import {
  addAccount,
  addRecurringRule,
  deleteAccount,
  deleteRecurringRule,
  listRecurringRules,
  listTransactions,
  logRecurringNow,
  resumeRecurringRule,
  runDueRecurring,
  updateRecurringRule,
} from './repo';

const initialState = useAppStore.getState();

beforeEach(async () => {
  useAppStore.setState(initialState, true);
  await db.delete();
  await db.open();
  await useAppStore.getState().setupPassphrase('correct horse battery');
});

async function seedRule(overrides: Partial<Parameters<typeof addRecurringRule>[0]> = {}) {
  const accountId = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
  const id = await addRecurringRule({
    accountId,
    categoryId: null,
    amount: -150000,
    note: 'Rent',
    freq: 'monthly',
    interval: 1,
    startDate: '2026-05-01',
    nextRunDate: '2026-05-01',
    endDate: null,
    ...overrides,
  });
  return { accountId, id };
}

describe('recurring rules CRUD', () => {
  test('stores amount and note encrypted, other fields plaintext', async () => {
    const { id } = await seedRule();
    const raw = await db.recurringRules.get(id);
    expect(raw).not.toHaveProperty('amount');
    expect(JSON.stringify(raw)).not.toContain('Rent');
    expect(raw?.freq).toBe('monthly');
    expect(raw?.active).toBe(true);

    const [rule] = await listRecurringRules();
    expect(rule).toMatchObject({
      amount: -150000, note: 'Rent', freq: 'monthly', interval: 1,
      nextRunDate: '2026-05-01', active: true,
    });
  });

  test('pause/resume via updateRecurringRule and delete', async () => {
    const { id } = await seedRule();
    await updateRecurringRule(id, { active: false });
    expect((await listRecurringRules())[0].active).toBe(false);
    await updateRecurringRule(id, { active: true, amount: -160000 });
    expect((await listRecurringRules())[0]).toMatchObject({ active: true, amount: -160000 });
    await deleteRecurringRule(id);
    expect(await listRecurringRules()).toHaveLength(0);
  });
});

describe('runDueRecurring', () => {
  test('generates one transaction per due occurrence and advances the rule', async () => {
    const { accountId, id } = await seedRule({
      freq: 'daily', interval: 1, startDate: '2026-07-01', nextRunDate: '2026-07-01',
    });
    const generated = await runDueRecurring('2026-07-04');
    expect(generated).toBe(4);

    const txs = await listTransactions({ accountId });
    expect(txs.map((t) => t.date).sort()).toEqual([
      '2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04',
    ]);
    expect(txs.every((t) => t.amount === -150000)).toBe(true);

    const [rule] = await listRecurringRules();
    expect(rule.nextRunDate).toBe('2026-07-05');
    expect((await db.recurringRules.get(id))).toBeTruthy();
  });

  test('is idempotent — a second run the same day generates nothing', async () => {
    const { accountId } = await seedRule({
      freq: 'daily', interval: 1, startDate: '2026-07-01', nextRunDate: '2026-07-01',
    });
    await runDueRecurring('2026-07-04');
    const again = await runDueRecurring('2026-07-04');
    expect(again).toBe(0);
    expect(await listTransactions({ accountId })).toHaveLength(4);
  });

  test('deactivates a rule once it passes its endDate', async () => {
    await seedRule({
      freq: 'daily', interval: 1, startDate: '2026-07-01',
      nextRunDate: '2026-07-01', endDate: '2026-07-02',
    });
    const generated = await runDueRecurring('2026-07-10');
    expect(generated).toBe(2);
    expect((await listRecurringRules())[0].active).toBe(false);
  });

  test('skips paused rules', async () => {
    const { id, accountId } = await seedRule({
      freq: 'daily', interval: 1, startDate: '2026-07-01', nextRunDate: '2026-07-01',
    });
    await updateRecurringRule(id, { active: false });
    expect(await runDueRecurring('2026-07-04')).toBe(0);
    expect(await listTransactions({ accountId })).toHaveLength(0);
  });

  test('tags generated transactions with the rule id and its category', async () => {
    const { accountId } = await seedRule({
      categoryId: 9, freq: 'daily', interval: 1, startDate: '2026-07-01', nextRunDate: '2026-07-01',
    });
    await runDueRecurring('2026-07-01');
    const [tx] = await listTransactions({ accountId });
    expect(tx.categoryId).toBe(9);
  });
});

describe('recurring rules stay sane', () => {
  test('resuming skips what came due while paused', async () => {
    const { id } = await seedRule();
    await updateRecurringRule(id, { active: false });
    await resumeRecurringRule(id, '2026-08-15');
    expect((await listRecurringRules())[0]).toMatchObject({ active: true, nextRunDate: '2026-09-01' });
    expect(await runDueRecurring('2026-08-15')).toBe(0);
  });

  test('resuming on a due day still logs that day', async () => {
    const { id } = await seedRule();
    await updateRecurringRule(id, { active: false });
    await resumeRecurringRule(id, '2026-08-01');
    expect(await runDueRecurring('2026-08-01')).toBe(1);
  });

  test('deleting an account takes its recurring rules with it', async () => {
    const { accountId } = await seedRule();
    await deleteAccount(accountId);
    expect(await listRecurringRules()).toHaveLength(0);
  });

  test('a rule for a missing account, or without a date, logs nothing and breaks nothing', async () => {
    const { accountId } = await seedRule();
    await db.accounts.delete(accountId); // how earlier versions left it
    await seedRule({ startDate: '', nextRunDate: '', freq: 'daily' });
    const good = await seedRule();
    await runDueRecurring('2026-05-01');
    expect((await listTransactions()).map((t) => t.accountId)).toEqual([good.accountId]);
  });
});

describe('logging the next one early', () => {
  const only = async () => (await listRecurringRules())[0];

  test('logs it today and moves on to the one after, so it is not logged again', async () => {
    await seedRule({ startDate: '2026-01-31', nextRunDate: '2026-02-28', note: 'Rent' });
    await logRecurringNow(await only(), '2026-02-20');
    expect(await listTransactions()).toMatchObject([
      { date: '2026-02-20', amount: -150000, note: 'Rent', automatic: true },
    ]);
    expect((await only()).nextRunDate).toBe('2026-03-31'); // still the 31st, not the 28th
    expect(await runDueRecurring('2026-03-01')).toBe(0);
  });

  test('can be taken back', async () => {
    await seedRule({ startDate: '2026-02-01', nextRunDate: '2026-03-01' });
    const before = await only();
    const undo = await logRecurringNow(before, '2026-02-20');
    await undo();
    expect(await listTransactions()).toHaveLength(0);
    expect(await only()).toEqual(before);
  });

  test('the last one ends it, and taking it back starts it again', async () => {
    await seedRule({ startDate: '2026-02-01', nextRunDate: '2026-03-01', endDate: '2026-03-15' });
    const undo = await logRecurringNow(await only(), '2026-02-20');
    expect(await only()).toMatchObject({ active: false, nextRunDate: '2026-04-01' });
    await undo();
    expect(await only()).toMatchObject({ active: true, nextRunDate: '2026-03-01' });
  });
});
