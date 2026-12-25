import type { Category, Transaction } from '../db/repo';

/**
 * The categories to offer first when adding: those used most among the latest
 * `sample` transactions, then the general ones in the order they were made (the
 * starter list begins with the most common).
 */
export function frequentCategories(
  transactions: Pick<Transaction, 'categoryId'>[],
  categories: Category[],
  type: Category['type'],
  max = 6,
  sample = 200,
): Category[] {
  const uses = new Map<number | null, number>();
  for (const { categoryId } of transactions.slice(0, sample)) {
    uses.set(categoryId, (uses.get(categoryId) ?? 0) + 1);
  }
  return categories
    .filter((c) => c.type === type && !c.archived)
    .sort(
      (a, b) =>
        (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) ||
        Number(a.parentId !== null) - Number(b.parentId !== null) ||
        a.id - b.id,
    )
    .slice(0, max);
}
