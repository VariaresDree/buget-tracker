import { countTransactionsIn, type Category } from '../../db/repo';

/**
 * Ask before deleting categories, saying what it costs: how many transactions
 * lose their category, and which other categories come out of their group.
 */
export async function confirmDelete(doomed: Category[], all: Category[]): Promise<boolean> {
  const ids = doomed.map((c) => c.id);
  const count = await countTransactionsIn(ids);
  const freed = all.filter((c) => c.parentId !== null && ids.includes(c.parentId) && !ids.includes(c.id));

  const lines = [`Remove ${doomed.map((c) => c.name).join(', ')}?`];
  if (count > 0) {
    lines.push(
      `${count} ${count === 1 ? 'transaction stays but becomes' : 'transactions stay but become'} uncategorized.`,
    );
  }
  const capped = doomed.filter((c) => c.monthlyCap !== null).length;
  if (capped > 0) lines.push(capped === 1 ? 'Its monthly cap goes too.' : 'Their monthly caps go too.');
  if (freed.length > 0) {
    const names = freed.map((c) => c.name).join(', ');
    lines.push(`${names} ${freed.length === 1 ? 'stays, on its own' : 'stay, on their own'}.`);
  }
  return window.confirm(lines.join('\n'));
}
