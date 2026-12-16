# Daily tracker and category groups: implementation plan

**Goal:** general categories with specific ones inside, a daily spend/received bar graph against a daily budget, and a polish pass.
**Spec:** `docs/superpowers/specs/2026-12-17-daily-tracker-and-category-groups-design.md`
**Execution:** inline in one session, one pull request per part.

## Global constraints
- No new dependency. Money encrypted at rest (the daily budget too). Sync carries ciphertext only.
- New category fields are optional on stored rows, so older backups restore; no Dexie version bump.
- Two category levels. 44px tap targets except month bars. "Over" is always a word, not only a colour.

## Review focus (each has a test)
1. A stored `parentId` that points nowhere, at itself, or at another nested category: treat as general.
2. Spending logged to a category that no longer exists: counts as Uncategorized, never vanishes.
3. Adding from the list twice, or when the group already exists: no duplicates, reuses the group.
4. Changing the passphrase keeps the daily budget readable.
5. A daily budget change reaches other devices (marks the vault unsynced) and shows after a sync pull.

## Part 1: categories (PR 1)
- `src/db/db.ts`: `CategoryRow.parentId?: number | null`, `icon?: string | null`.
- `src/db/repo.ts`: `Category.parentId: number | null`, `Category.icon: string | null`; optional on `NewCategory`.
  `listCategories` normalises bad parents to null. `deleteCategory` lifts children to the top level and clears
  `recurringRules.categoryId`.
- `src/lib/categoryTree.ts`: `groupCategories(cats) -> { category, children }[]`,
  `rollUpSpend(cats, spend) -> Map<number | null, number>` (unknown ids go to null).
- `src/lib/budgets.ts`: `BudgetRow.children: BudgetRow[]`; general rows include their children's spending.
- `src/lib/presets.ts`: `STARTER_GROUPS`, `seedCategories(picks: { group, items }[])`, skips existing by name + type.
- UI: `categoryIcons.ts`, `CategoryAvatar`, `CategoryOptions` (shared select options), `CategoryListPicker`
  (replaces the categories half of `StarterPicker`), form "Inside" and icon fields, grouped Categories list with
  "Add from list", grouped Home budgets, rolled-up donut, search by group, CSV "Group" column.

## Part 2: daily tracker (PR 2)
- `src/lib/dates.ts`: `addDays(dateISO, n)`, `weekDates(dateISO)` (Monday first), `monthDates(month)`.
- `src/lib/daily.ts`: `dailyTotals(txs, dates) -> { date, spent, received }[]`, transfers excluded.
- `src/db/repo.ts`: `getDailyBudget()`, `setDailyBudget(minor | null)` in encrypted meta row `dailyBudget`;
  `changePassphrase` re-encrypts it; writes call `touchData()`.
- Store `dailyBudget`, loaded on unlock and after a pull, wiped on lock.
- `src/components/dashboard/DailyTracker.tsx` replaces `SpendLine` (removed with `cumulativeSpendSeries`).

## Part 3: polish (PR 3)
- Transaction rows open on tap; Delete moves into the form. Transfers open a small detail with Delete.
- Header title lines up with the content on wide screens.

Each part: failing tests first, then code, then full suite, build, and a check in the running app at 375px in both themes.
