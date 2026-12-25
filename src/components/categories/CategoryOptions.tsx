import type { CategoryType } from '../../db/db';
import type { Category } from '../../db/repo';
import { groupCategories } from '../../lib/categoryTree';

interface Props {
  categories: Category[];
  type: CategoryType;
  /** Whether to start with "Uncategorized". */
  withNone?: boolean;
}

/**
 * <option>s for a category <select>: each general category followed by its
 * specific ones, indented. Both can be chosen, which <optgroup> would not allow.
 */
export default function CategoryOptions({ categories, type, withNone = true }: Props) {
  return (
    <>
      {withNone && <option value="none">Uncategorized</option>}
      {groupCategories(categories.filter((c) => c.type === type && !c.archived)).flatMap(
        ({ category, children }) => [
          <option key={category.id} value={category.id}>
            {category.name}
          </option>,
          ...children.map((c) => (
            <option key={c.id} value={c.id}>
              {`\u2003${c.name}`}
            </option>
          )),
        ],
      )}
    </>
  );
}
