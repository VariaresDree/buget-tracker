import { useState, type FormEvent, type CSSProperties } from 'react';
import { ChevronDown } from 'lucide-react';
import { deleteCategory } from '../../db/repo';
import { useBusy } from '../../hooks/useBusy';
import { useCategories } from '../../hooks/useCategories';
import { findByName, seedCategories, STARTER_GROUPS, type StarterGroup } from '../../lib/presets';
import { showToast } from '../../store/useAppStore';
import { CATEGORY_ICONS } from '../categories/categoryIcons';
import { confirmDelete } from '../categories/confirmDelete';
import FormHeader from '../common/FormHeader';

interface Props {
  onDone: () => void;
  /** Set when opened from the Categories screen; absent in the first-run wizard. */
  onBack?: () => void;
}

// Names are unique per type (see presets.test.ts), so this identifies a row.
const keyOf = (group: StarterGroup, name: string) => `${group.type}:${name}`;

/**
 * The ready-made list: general categories that open to show specific ones.
 * A tick means "I have this": ticking adds it, unticking removes it, on save.
 */
export default function CategoryListPicker({ onDone, onBack }: Props) {
  const categories = useCategories();
  const [busy, run] = useBusy();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // Rows the user flipped from how they started, so the starting state can
  // follow the stored categories.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());

  const existing = (group: StarterGroup, name: string) => findByName(categories, group.type, name);
  // First run starts with the general ones ticked.
  const startsTicked = (group: StarterGroup, name: string) =>
    existing(group, name) !== undefined || (!onBack && name === group.name);
  const isTicked = (group: StarterGroup, name: string) =>
    startsTicked(group, name) !== flipped.has(keyOf(group, name));

  function setTicks(group: StarterGroup, names: string[], ticked: boolean) {
    const next = new Set(flipped);
    for (const name of names) {
      if (startsTicked(group, name) === ticked) next.delete(keyOf(group, name));
      else next.add(keyOf(group, name));
    }
    setFlipped(next);
  }

  function toggleGroup(group: StarterGroup) {
    if (!isTicked(group, group.name)) {
      setTicks(group, [group.name], true);
      return;
    }
    // Takes along what sits inside it, but not a same-named one kept elsewhere.
    const groupId = existing(group, group.name)?.id;
    const inside = group.items.filter((name) => {
      const category = existing(group, name);
      return category === undefined || category.parentId === groupId;
    });
    setTicks(group, [group.name, ...inside], false);
  }

  function toggleItem(group: StarterGroup, name: string) {
    if (isTicked(group, name)) {
      setTicks(group, [name], false);
    } else {
      // A new one needs its group to sit in; one already kept on its own doesn't.
      const alone = existing(group, name) && !existing(group, group.name);
      setTicks(group, alone ? [name] : [group.name, name], true);
    }
  }

  function toggleOpen(group: StarterGroup) {
    const next = new Set(open);
    if (!next.delete(keyOf(group, group.name))) next.add(keyOf(group, group.name));
    setOpen(next);
  }

  const rows = STARTER_GROUPS.flatMap((group) =>
    [group.name, ...group.items].map((name) => ({ group, name })),
  );
  const toAdd = rows.filter(({ group, name }) => isTicked(group, name) && !existing(group, name));
  const toRemove = rows.flatMap(({ group, name }) => {
    const category = existing(group, name);
    return category && !isTicked(group, name) ? [category] : [];
  });

  /** "Add 3, remove 1", or just the part that applies. */
  function describe(add: string, remove: string) {
    const parts = [];
    if (toAdd.length > 0) parts.push(`${add} ${toAdd.length}`);
    if (toRemove.length > 0) parts.push(`${remove} ${toRemove.length}`);
    const text = parts.join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      if (toRemove.length > 0 && !(await confirmDelete(toRemove, categories))) return;
      for (const category of toRemove) await deleteCategory(category.id);
      await seedCategories(
        STARTER_GROUPS.map((group) => ({
          group,
          items: toAdd.filter((r) => r.group === group && r.name !== group.name).map((r) => r.name),
        })).filter(
          ({ group, items }) =>
            items.length > 0 || toAdd.some((r) => r.group === group && r.name === group.name),
        ),
      );
      showToast(describe('Added', 'removed'));
      onDone();
    });
  }

  const changes = describe('Add', 'remove');

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title={onBack ? 'Choose categories' : 'Starter categories'} onBack={onBack} />
      <p className="muted">
        Tick what you want to use and untick what you don&rsquo;t. Open a group for specific ones,
        like Groceries inside Food.
      </p>
      <ul className="card-list starter-list">
        {STARTER_GROUPS.map((group) => {
          const key = keyOf(group, group.name);
          const Icon = CATEGORY_ICONS[group.icon];
          const isOpen = open.has(key);
          const count = group.items.filter((name) => isTicked(group, name)).length;
          return (
            <li key={key} className="starter-group">
              <div className="starter-group-head">
                <label className="starter-row">
                  <input
                    type="checkbox"
                    checked={isTicked(group, group.name)}
                    onChange={() => toggleGroup(group)}
                  />
                  <span
                    className="row-avatar"
                    aria-hidden="true"
                    style={{ '--sigil': group.color } as CSSProperties}
                  >
                    <Icon size={20} strokeWidth={1.75} />
                  </span>
                  <span className="row-main">
                    <strong>{group.name}</strong>
                    <span className="muted">
                      {group.type === 'income' && 'Income · '}
                      {count} of {group.items.length} inside
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  className={isOpen ? 'icon-btn open' : 'icon-btn'}
                  aria-expanded={isOpen}
                  aria-label={`Specific categories in ${group.name}`}
                  onClick={() => toggleOpen(group)}
                >
                  <ChevronDown size={20} aria-hidden="true" />
                </button>
              </div>
              {isOpen && (
                <ul className="starter-items">
                  {group.items.map((name) => (
                    <li key={name}>
                      <label className="starter-row">
                        <input
                          type="checkbox"
                          checked={isTicked(group, name)}
                          onChange={() => toggleItem(group, name)}
                        />
                        <span>{name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <div className="form-actions sticky-actions">
        <button type="button" className="secondary" onClick={onDone}>
          {onBack ? 'Cancel' : 'Skip'}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || changes === ''}>
          {busy ? 'Saving…' : changes || 'No changes'}
        </button>
      </div>
    </form>
  );
}
