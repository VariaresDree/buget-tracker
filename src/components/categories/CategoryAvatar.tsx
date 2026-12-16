import { Receipt } from 'lucide-react';
import type { Category } from '../../db/repo';
import { categoryIcon } from './categoryIcons';

interface Props {
  /** Undefined = uncategorized. */
  category?: Category;
  categories: Category[];
}

/** Round colored icon for a category; a specific one borrows its group's icon. */
export default function CategoryAvatar({ category, categories }: Props) {
  const group = categories.find((c) => c.id === category?.parentId);
  const Icon = category ? categoryIcon(category, group) : Receipt;
  return (
    <span
      className="row-avatar"
      aria-hidden="true"
      style={category && { background: `${category.color}22`, color: category.color }}
    >
      <Icon size={20} strokeWidth={1.75} />
    </span>
  );
}
