import { useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { useBusy } from '../../hooks/useBusy';
import { useCategories } from '../../hooks/useCategories';
import { findByName, seedCategories, STARTER_GROUPS, type StarterGroup } from '../../lib/presets';
import { showToast } from '../../store/useAppStore';
import { CATEGORY_ICONS } from '../categories/categoryIcons';
import FormHeader from '../common/FormHeader';

interface Props {
  onDone: () => void;
  /** Set when opened from the Categories screen; absent in the first-run wizard. */
  onBack?: () => void;
}

// Names are unique per type (see presets.test.ts), so this identifies a row.
const keyOf = (group: StarterGroup, name: string) => `${group.type}:${name}`;

/** The ready-made list: general categories that open to show specific ones. */
export default function CategoryListPicker({ onDone, onBack }: Props) {
  const categories = useCategories();
  const [busy, run] = useBusy();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // First run starts with the general ones ticked; later, nothing is assumed.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(onBack ? [] : STARTER_GROUPS.map((g) => keyOf(g, g.name))),
  );

  const has = (group: StarterGroup, name: string) =>
    findByName(categories, group.type, name) !== undefined;
  const isTicked = (group: StarterGroup, name: string) => ticked.has(keyOf(group, name));

  function toggleGroup(group: StarterGroup) {
    const next = new Set(ticked);
    if (isTicked(group, group.name)) {
      // Specific ones can't be added without the general one they sit inside.
      for (const name of [group.name, ...group.items]) next.delete(keyOf(group, name));
    } else {
      next.add(keyOf(group, group.name));
    }
    setTicked(next);
  }

  function toggleItem(group: StarterGroup, name: string) {
    const next = new Set(ticked);
    if (!next.delete(keyOf(group, name))) {
      next.add(keyOf(group, name));
      if (!has(group, group.name)) next.add(keyOf(group, group.name));
    }
    setTicked(next);
  }

  function toggleOpen(group: StarterGroup) {
    const next = new Set(open);
    if (!next.delete(keyOf(group, group.name))) next.add(keyOf(group, group.name));
    setOpen(next);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const picks = STARTER_GROUPS.map((group) => ({
        group,
        items: group.items.filter((name) => isTicked(group, name)),
      })).filter(({ group, items }) => items.length > 0 || isTicked(group, group.name));
      const added = await seedCategories(picks);
      showToast(added === 1 ? 'Added 1 category' : `Added ${added} categories`);
      onDone();
    });
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title={onBack ? 'Add from list' : 'Starter categories'} onBack={onBack} />
      <p className="muted">
        Keep it general, like Food, or open a group to add specific ones, like Groceries. You can
        log to either.
      </p>
      <ul className="card-list starter-list">
        {STARTER_GROUPS.map((group) => {
          const key = keyOf(group, group.name);
          const Icon = CATEGORY_ICONS[group.icon];
          const groupAdded = has(group, group.name);
          const isOpen = open.has(key);
          const count = group.items.filter((name) => isTicked(group, name)).length;
          return (
            <li key={key} className="starter-group">
              <div className="starter-group-head">
                <label className="starter-row">
                  <input
                    type="checkbox"
                    checked={groupAdded || isTicked(group, group.name)}
                    disabled={groupAdded}
                    onChange={() => toggleGroup(group)}
                  />
                  <span
                    className="row-avatar"
                    aria-hidden="true"
                    style={{ background: `${group.color}22`, color: group.color }}
                  >
                    <Icon size={20} strokeWidth={1.75} />
                  </span>
                  <span className="row-main">
                    <strong>{group.name}</strong>
                    <span className="muted">
                      {groupAdded ? 'Added' : group.type === 'income' ? 'Income' : 'Expense'}
                      {count > 0 && ` · ${count} inside`}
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
                  {group.items.map((name) => {
                    const added = has(group, name);
                    return (
                      <li key={name}>
                        <label className="starter-row">
                          <input
                            type="checkbox"
                            checked={added || isTicked(group, name)}
                            disabled={added}
                            onChange={() => toggleItem(group, name)}
                          />
                          <span>{name}</span>
                          {added && <span className="muted">Added</span>}
                        </label>
                      </li>
                    );
                  })}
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
        <button type="submit" className="btn-primary" disabled={busy || ticked.size === 0}>
          {busy ? 'Adding…' : `Add selected (${ticked.size})`}
        </button>
      </div>
    </form>
  );
}
