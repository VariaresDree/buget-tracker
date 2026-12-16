// Two-level categories: a general one (Food) with specific ones inside it
// (Groceries). `listCategories` already turns broken parent links into null.

interface Node {
  id: number;
  parentId: number | null;
}

export interface CategoryGroup<T> {
  category: T;
  children: T[];
}

/** General categories with their specific ones, both in the order given. */
export function groupCategories<T extends Node>(categories: T[]): CategoryGroup<T>[] {
  const ids = new Set(categories.map((c) => c.id));
  // A parent filtered out of the list must not take its children with it.
  const isGeneral = (c: T) => c.parentId === null || !ids.has(c.parentId);
  return categories.filter(isGeneral).map((category) => ({
    category,
    children: categories.filter((c) => c.parentId === category.id),
  }));
}

/**
 * Spending per general category, specific ones included, so nothing counts
 * twice. Spending on a category that no longer exists joins the null key.
 */
export function rollUpSpend(
  categories: Node[],
  spend: Map<number | null, number>,
): Map<number | null, number> {
  const generalId = new Map<number | null, number>();
  for (const { category, children } of groupCategories(categories)) {
    for (const c of [category, ...children]) generalId.set(c.id, category.id);
  }
  const rolled = new Map<number | null, number>();
  for (const [id, value] of spend) {
    const key = generalId.get(id) ?? null;
    rolled.set(key, (rolled.get(key) ?? 0) + value);
  }
  return rolled;
}
