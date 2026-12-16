// Ready-made data: one account per type, and general categories with specific
// ones inside (no monthly caps — the user sets their own budgets later). Seeding
// reuses the same addAccount/addCategory + refresh path the forms use, so the
// rest of the app needs no special handling.
import type { CategoryType } from '../db/db';
import { addAccount, addCategory, listCategories, type NewAccount } from '../db/repo';
import { refreshAccounts } from '../hooks/useAccounts';
import { refreshCategories } from '../hooks/useCategories';
import { PRESET_COLORS } from '../components/categories/presetColors';

export const STARTER_ACCOUNTS: readonly NewAccount[] = [
  { name: 'Cash', type: 'cash', startingBalance: 0 },
  { name: 'Bank Account', type: 'bank', startingBalance: 0 },
  { name: 'E-Wallet', type: 'ewallet', startingBalance: 0 },
  { name: 'Credit Card', type: 'credit', startingBalance: 0 },
];

/** A general category and the specific ones offered inside it. */
export interface StarterGroup {
  name: string;
  type: CategoryType;
  icon: string; // key into CATEGORY_ICONS
  color: string;
  items: string[];
}

// [name, icon, specific categories]
const EXPENSE_GROUPS: [string, string, string[]][] = [
  ['Food', 'food', ['Groceries', 'Eating out', 'Coffee & snacks', 'Food delivery']],
  ['Transport', 'transport', ['Commute', 'Fuel', 'Ride-hailing', 'Parking & tolls', 'Vehicle upkeep']],
  ['Home', 'home', ['Rent', 'Household supplies', 'Repairs', 'Furniture & appliances']],
  ['Bills', 'bills', ['Electricity', 'Water', 'Internet', 'Mobile load', 'Cooking gas', 'Subscriptions']],
  ['Health', 'health', ['Medicine', 'Check-ups', 'Dental & eye care', 'Fitness']],
  ['Personal care', 'clothing', ['Clothing', 'Haircut & grooming', 'Laundry']],
  ['Education', 'education', ['Tuition', 'Books & supplies', 'Courses']],
  ['Family', 'family', ['Children', 'Family support', 'Gifts', 'Pets']],
  ['Fun', 'fun', ['Movies & games', 'Nights out', 'Travel', 'Hobbies', 'Gadgets']],
  ['Money', 'savings', ['Savings', 'Loan payments', 'Insurance', 'Bank fees', 'Taxes']],
  ['Giving', 'giving', ['Donations', 'Church']],
];
const INCOME_GROUPS: [string, string, string[]][] = [
  ['Work', 'work', ['Salary', 'Overtime & bonus', 'Freelance']],
  ['Other income', 'income', ['Business', 'Allowance', 'Remittance', 'Gifts received', 'Interest', 'Refunds']],
];

// Colors cycle PRESET_COLORS (order is CVD-safety-significant — see presetColors).
const toGroups = (groups: [string, string, string[]][], type: CategoryType): StarterGroup[] =>
  groups.map(([name, icon, items], i) => ({
    name, type, icon, items, color: PRESET_COLORS[i % PRESET_COLORS.length],
  }));

export const STARTER_GROUPS: readonly StarterGroup[] = [
  ...toGroups(EXPENSE_GROUPS, 'expense'),
  ...toGroups(INCOME_GROUPS, 'income'),
];

/** An existing category with this name, at either level. */
export function findByName<T extends { name: string; type: CategoryType }>(
  categories: T[],
  type: CategoryType,
  name: string,
): T | undefined {
  return categories.find(
    (c) => c.type === type && c.name.trim().toLowerCase() === name.toLowerCase(),
  );
}

// shortcut: each row is its own Dexie transaction (non-atomic) — a mid-loop
// failure leaves partial data. For categories, adding again fills the gaps.
export async function seedAccounts(items: readonly NewAccount[]): Promise<void> {
  if (items.length === 0) return;
  for (const item of items) await addAccount(item);
  await refreshAccounts();
}

export interface StarterPick {
  group: StarterGroup;
  items: string[];
}

/**
 * Add the picked groups with their specific categories. Anything already there
 * (same name and type) is left alone, and a group that exists is reused as the
 * parent. Returns how many were added.
 */
export async function seedCategories(picks: readonly StarterPick[]): Promise<number> {
  const existing = await listCategories();
  let added = 0;
  for (const { group, items } of picks) {
    const found = findByName(existing, group.type, group.name);
    const base = { type: group.type, monthlyCap: null, color: found?.color ?? group.color };
    let parentId: number;
    if (found) {
      parentId = found.parentId ?? found.id;
    } else {
      parentId = await addCategory({ ...base, name: group.name, icon: group.icon });
      added++;
    }
    for (const name of items) {
      if (findByName(existing, group.type, name)) continue;
      await addCategory({ ...base, name, parentId });
      added++;
    }
  }
  await refreshCategories();
  return added;
}
