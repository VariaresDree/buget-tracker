import { useState } from 'react';
import { Pencil, PieChart, Trash2 } from 'lucide-react';
import { deleteCategory, type Category } from '../../db/repo';
import { refreshCategories, useCategories } from '../../hooks/useCategories';
import { groupCategories } from '../../lib/categoryTree';
import { formatMoney } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import EmptyState from '../common/EmptyState';
import CategoryListPicker from '../onboarding/CategoryListPicker';
import CategoryAvatar from './CategoryAvatar';
import CategoryForm from './CategoryForm';
import { useBackClose } from '../../hooks/useBackClose';

type Mode = 'list' | 'add' | 'starter' | { editId: number };

export default function CategoriesScreen() {
  const categories = useCategories();
  // [] while still loading — don't flash the empty state before data arrives.
  const loaded = useAppStore((s) => s.categories !== null);
  const symbol = useAppStore((s) => s.settings.currencySymbol);
  const [mode, setMode] = useState<Mode>('list');
  useBackClose(mode !== 'list', () => setMode('list'));

  async function onDelete(category: Category) {
    const inside = categories.some((c) => c.parentId === category.id)
      ? ' The categories inside it stay, on their own.'
      : '';
    if (
      !window.confirm(`Delete ${category.name}? Its transactions become uncategorized.${inside}`)
    ) {
      return;
    }
    await deleteCategory(category.id);
    await refreshCategories();
    showToast('Category deleted');
  }

  // Each general category, then the specific ones inside it.
  const ordered = groupCategories(categories).flatMap((g) => [g.category, ...g.children]);

  if (mode === 'add') {
    return <CategoryForm onDone={() => setMode('list')} />;
  }
  if (mode === 'starter') {
    return (
      <CategoryListPicker onDone={() => setMode('list')} onBack={() => setMode('list')} />
    );
  }
  if (typeof mode === 'object') {
    return (
      <CategoryForm
        category={categories.find((c) => c.id === mode.editId)}
        onDone={() => setMode('list')}
      />
    );
  }

  return (
    <section>
      <div className="screen-head">
        <h2>Categories</h2>
        {categories.length > 0 && (
          <div className="screen-actions">
            <button className="btn-primary" onClick={() => setMode('add')}>
              Add category
            </button>
            <button className="secondary" onClick={() => setMode('starter')}>
              Add from list
            </button>
          </div>
        )}
      </div>
      {!loaded ? null : categories.length === 0 ? (
        <EmptyState
          icon={PieChart}
          title="No categories yet"
          hint="Add ones like Food, Transport, or Salary — expense categories can carry a monthly budget cap."
          actionLabel="Add category"
          onAction={() => setMode('add')}
          secondaryLabel="Add from list"
          onSecondary={() => setMode('starter')}
        />
      ) : (
        <ul className="card-list">
          {ordered.map((category) => (
            <li key={category.id} className={category.parentId === null ? undefined : 'sub-row'}>
              <div className="row-lead">
                <CategoryAvatar category={category} categories={categories} />
                <div className="row-main">
                  <strong>{category.name}</strong>
                  <span className="muted">
                    {category.type === 'income'
                      ? 'Income'
                      : category.monthlyCap === null
                        ? 'No cap'
                        : `Cap: ${formatMoney(category.monthlyCap, symbol)}/month`}
                  </span>
                </div>
              </div>
              <div className="row-side">
                <button
                  className="icon-btn"
                  aria-label={`Edit ${category.name}`}
                  onClick={() => setMode({ editId: category.id })}
                >
                  <Pencil size={18} aria-hidden="true" />
                </button>
                <button
                  className="icon-btn danger"
                  aria-label={`Delete ${category.name}`}
                  onClick={() => void onDelete(category)}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
