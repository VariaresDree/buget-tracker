// Pure chart-data transforms (no crypto, no Dexie, no Recharts).

// Neutral grays for the two synthetic slices; real categories carry their own
// user-chosen color, which follows the category everywhere it appears.
export const UNCATEGORIZED_COLOR = '#8b94a8';
export const OTHER_COLOR = '#5c6478';

export interface PieSlice {
  name: string;
  value: number;
  color: string;
}

interface CategoryLike {
  id: number;
  name: string;
  color: string;
}

const DEFAULT_MAX_SLICES = 6;

/**
 * Month's expense spend as pie slices, sorted descending. Spend beyond
 * `maxSlices` folds into a single "Other" slice — a pie stays readable only
 * with a handful of slices.
 */
export function pieData(
  categories: CategoryLike[],
  spend: Map<number | null, number>,
  opts: { maxSlices?: number } = {},
): PieSlice[] {
  const maxSlices = opts.maxSlices ?? DEFAULT_MAX_SLICES;
  const byId = new Map(categories.map((c) => [c.id, c]));

  const slices: PieSlice[] = [];
  for (const [categoryId, value] of spend) {
    if (value <= 0) continue;
    if (categoryId === null) {
      slices.push({ name: 'Uncategorized', value, color: UNCATEGORIZED_COLOR });
    } else {
      const category = byId.get(categoryId);
      if (category) {
        slices.push({ name: category.name, value, color: category.color });
      }
    }
  }
  slices.sort((a, b) => b.value - a.value);

  if (slices.length > maxSlices) {
    const folded = slices.splice(maxSlices - 1);
    slices.push({
      name: 'Other',
      value: folded.reduce((sum, s) => sum + s.value, 0),
      color: OTHER_COLOR,
    });
  }
  return slices;
}
