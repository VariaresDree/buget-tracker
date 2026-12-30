import { useState, type FormEvent } from 'react';
import { useBusy } from '../../hooks/useBusy';
import type { CategoryType } from '../../db/db';
import { addCategory, updateCategory, type Category } from '../../db/repo';
import { refreshCategories, useCategories } from '../../hooks/useCategories';
import { parseAmountInput } from '../../lib/money';
import { CATEGORY_ICONS, categoryIcon } from './categoryIcons';
import { PRESET_COLORS } from './presetColors';
import FormHeader from '../common/FormHeader';
import FieldError, { useFieldError } from '../common/FieldError';
import { showToast } from '../../store/useAppStore';

const DEFAULT_COLOR = PRESET_COLORS[0];

interface Props {
  category?: Category;
  /** Start a new one inside this general category. */
  inside?: Category;
  onDone: () => void;
  /** Offered when editing. */
  onDelete?: () => void;
}

export default function CategoryForm({ category, inside, onDone, onDelete }: Props) {
  const [name, setName] = useState(category?.name ?? '');
  const [type, setType] = useState<CategoryType>(category?.type ?? inside?.type ?? 'expense');
  const [capInput, setCapInput] = useState(
    category?.monthlyCap != null ? (category.monthlyCap / 100).toFixed(2) : '',
  );
  const [color, setColor] = useState(category?.color ?? inside?.color ?? DEFAULT_COLOR);
  const [parentId, setParentId] = useState<number | null>(
    category?.parentId ?? inside?.id ?? null,
  );
  const [icon, setIcon] = useState<string | null>(category?.icon ?? null);
  const categories = useCategories();
  const isGroup = category !== undefined && categories.some((c) => c.parentId === category.id);
  const generals = categories.filter(
    (c) => c.parentId === null && c.type === type && c.id !== category?.id,
  );
  const { error, fail, invalid } = useFieldError();
  const [busy, run] = useBusy();

  function changeType(next: CategoryType) {
    setType(next);
    setParentId(null); // a group only holds categories of its own type
  }

  function changeParent(value: string) {
    const parent = generals.find((c) => String(c.id) === value);
    setParentId(parent?.id ?? null);
    if (parent && !category) setColor(parent.color); // new ones start out matching
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(save);
  }

  async function save() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      fail('category-name', 'Name is required.');
      return;
    }
    let monthlyCap: number | null = null;
    if (type === 'expense' && capInput.trim() !== '') {
      monthlyCap = parseAmountInput(capInput);
      if (monthlyCap === null || monthlyCap <= 0) {
        fail('category-cap', 'Enter a valid monthly cap, or leave it empty for no cap.');
        return;
      }
    }
    if (category) {
      await updateCategory(category.id, { name: trimmedName, type, monthlyCap, color, parentId, icon });
    } else {
      await addCategory({ name: trimmedName, type, monthlyCap, color, parentId, icon });
    }
    await refreshCategories();
    showToast(category ? 'Category updated' : 'Category saved');
    onDone();
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <FormHeader title={category ? 'Edit category' : 'Add category'} onBack={onDone} />
      <label htmlFor="category-name">Name</label>
      <input
        id="category-name" {...invalid('category-name')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <FieldError error={error} field="category-name" />
      <fieldset className="kind-toggle">
        <label>
          <input
            type="radio"
            name="category-type"
            checked={type === 'expense'}
            disabled={isGroup}
            onChange={() => changeType('expense')}
          />
          Expense
        </label>
        <label>
          <input
            type="radio"
            name="category-type"
            checked={type === 'income'}
            disabled={isGroup}
            onChange={() => changeType('income')}
          />
          Income
        </label>
      </fieldset>
      <label htmlFor="category-parent">Inside</label>
      <select
        id="category-parent"
        aria-describedby="category-parent-hint"
        value={parentId ?? ''}
        disabled={isGroup}
        onChange={(e) => changeParent(e.target.value)}
      >
        <option value="">None (general category)</option>
        {generals.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <p className="helper-text" id="category-parent-hint">
        {isGroup
          ? 'This one has categories inside it, so it stays general and keeps its type.'
          : 'Put a specific category, like Groceries, inside a general one, like Food.'}
      </p>
      {type === 'expense' && (
        <>
          <label htmlFor="category-cap">Monthly cap</label>
          <input
            id="category-cap" {...invalid('category-cap')}
            inputMode="decimal"
            placeholder="No cap"
            value={capInput}
            onChange={(e) => setCapInput(e.target.value)}
          />
          <FieldError error={error} field="category-cap" />
          {parentId === null && (
            <p className="helper-text">Counts spending in the categories inside it too.</p>
          )}
        </>
      )}
      <label htmlFor="category-color">Color</label>
      <div className="swatch-row">
        {PRESET_COLORS.map((preset, i) => (
          <button
            key={preset}
            type="button"
            className={preset === color ? 'swatch selected' : 'swatch'}
            style={{ '--swatch-color': preset } as React.CSSProperties}
            aria-label={`Color option ${i + 1}`}
            aria-pressed={preset === color}
            onClick={() => setColor(preset)}
          />
        ))}
      </div>
      <input
        id="category-color"
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
      />
      <fieldset className="icon-picker">
        <legend>Icon</legend>
        <div className="swatch-row">
          {[null, ...Object.keys(CATEGORY_ICONS)].map((key) => {
            const Icon = categoryIcon({ icon: key }, generals.find((c) => c.id === parentId));
            return (
              <button
                key={key ?? 'default'}
                type="button"
                className={key === icon ? 'icon-choice selected' : 'icon-choice'}
                aria-label={key ?? (parentId === null ? 'Default icon' : 'Same as group')}
                aria-pressed={key === icon}
                onClick={() => setIcon(key)}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="form-actions sticky-actions">
        {onDelete && (
          <button type="button" className="danger push-start" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        )}
        <button type="button" className="secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
