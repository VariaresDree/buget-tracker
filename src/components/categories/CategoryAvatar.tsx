import type { CSSProperties } from 'react';
import { Receipt } from 'lucide-react';
import type { Category } from '../../db/repo';
import { categoryIcon } from './categoryIcons';

interface Props {
  /** Undefined = uncategorized. */
  category?: Category;
  categories: Category[];
}

/** A category's sigil, in its own colour; a specific one borrows its group's icon. */
export default function CategoryAvatar({ category, categories }: Props) {
  const group = categories.find((c) => c.id === category?.parentId);
  const Icon = category ? categoryIcon(category, group) : Receipt;
  return (
    <span
      className="row-avatar"
      aria-hidden="true"
      style={category && ({ '--sigil': category.color } as CSSProperties)}
    >
      <Icon size={20} strokeWidth={1.75} />
    </span>
  );
}
