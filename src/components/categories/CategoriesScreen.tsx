import { useState } from 'react';
import { ChevronRight, PieChart, Plus } from 'lucide-react';
import { deleteCategory, type Category } from '../../db/repo';
import { useBackClose } from '../../hooks/useBackClose';
import { refreshCategories, useCategories } from '../../hooks/useCategories';
import { groupCategories } from '../../lib/categoryTree';
import { formatMoney } from '../../lib/money';
import { showToast, useAppStore } from '../../store/useAppStore';
import EmptyState from '../common/EmptyState';
import CategoryListPicker from '../onboarding/CategoryListPicker';
import CategoryAvatar from './CategoryAvatar';
import CategoryForm from './CategoryForm';
import { confirmDelete } from './confirmDelete';

type Mode = 'list' | 'choose' | { kind: 'add'; inside?: Category } | { kind: 'edit'; id: number };

const SECTIONS = [
  ['expense', 'Expenses'],
  ['income', 'Income'],
] as const;

export default function CategoriesScreen() {
  const categories = useCategories();
  // [] while still loading — don't flash the empty state before data arrives.
  const loaded = useAppStore((s) => s.categories !== null);
  const symbol = useAppStore((s) => s.settings.currencySymbol);
  const [mode, setMode] = useState<Mode>('list');
  const close = () => setMode('list');
  useBackClose(mode !== 'list', close);

  async function onDelete(category: Category) {
    if (!(await confirmDelete([category], categories))) return;
    await deleteCategory(category.id);
    await refreshCategories();
    close();
    showToast('Category deleted');
  }

  if (mode === 'choose') return <CategoryListPicker onDone={close} onBack={close} />;
  if (mode !== 'list' && mode.kind === 'add') {
    return <CategoryForm inside={mode.inside} onDone={close} />;
  }
  if (mode !== 'list') {
    const category = categories.find((c) => c.id === mode.id);
    // Gone (a sync can remove it): fall through to the list, not a blank form.
    if (category) {
      return (
        <CategoryForm
          category={category}
          onDone={close}
          onDelete={() => void onDelete(category)}
        />
      );
    }
  }

  const capText = (c: Category) =>
    c.monthlyCap === null ? null : `${formatMoney(c.monthlyCap, symbol)} a month`;

  return (
    <section>
      <div className="screen-head" data-kicker="Expenditure Paths">
        <h2>Categories</h2>
        {categories.length > 0 && (
          <div className="screen-actions">
            <button className="btn-primary" onClick={() => setMode({ kind: 'add' })}>
              Add category
            </button>
            <button className="secondary" onClick={() => setMode('choose')}>
              Choose from list
            </button>
          </div>
        )}
      </div>

      {!loaded ? null : categories.length === 0 ? (
        <EmptyState
          icon={PieChart}
          title="No categories yet"
          hint="Pick from a ready-made list, like Food with Groceries inside it, or make your own."
          actionLabel="Choose from list"
          onAction={() => setMode('choose')}
          secondaryLabel="Add category"
          onSecondary={() => setMode({ kind: 'add' })}
        />
      ) : (
        SECTIONS.map(([type, title]) => {
          const groups = groupCategories(categories.filter((c) => c.type === type));
          if (groups.length === 0) return null;
          return (
            <section key={type}>
              <h3 className="day-header">{title}</h3>
              <ul className="card-list">
                {groups.map(({ category, children }) => (
                  <li key={category.id} className="cat-group">
                    <div className="cat-row">
                      <button
                        type="button"
                        onClick={() => setMode({ kind: 'edit', id: category.id })}
                      >
                        <CategoryAvatar category={category} categories={categories} />
                        <span className="row-main">
                          <strong>{category.name}</strong>
                          <span className="muted">
                            {capText(category) ?? (type === 'expense' ? 'No cap' : 'Income')}
                          </span>
                        </span>
                        <ChevronRight size={18} className="row-chevron" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Add a category inside ${category.name}`}
                        onClick={() => setMode({ kind: 'add', inside: category })}
                      >
                        <Plus size={20} aria-hidden="true" />
                      </button>
                    </div>
                    {children.length > 0 && (
                      <ul className="cat-items" aria-label={`Inside ${category.name}`}>
                        {children.map((child) => (
                          <li key={child.id}>
                            <button
                              type="button"
                              onClick={() => setMode({ kind: 'edit', id: child.id })}
                            >
                              <span
                                className="color-dot"
                                style={{ background: child.color }}
                                aria-hidden="true"
                              />
                              <span className="cat-name">{child.name}</span>
                              {capText(child) && <span className="muted">{capText(child)}</span>}
                              <ChevronRight size={18} className="row-chevron" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </section>
  );
}
