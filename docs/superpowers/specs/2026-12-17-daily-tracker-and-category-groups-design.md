# Daily tracker and general/specific categories: design

Status: waiting for approval. Date: 2026-12-17.

Items marked **(my call)** were decided by Claude, not by the owner.

## Intent

See, day by day, how much was spent and received, against a daily budget, so
overspending shows up the same day instead of at month's end (the "why" is
Claude's reading; the owner did not correct it). Categories should work at both
a general level (Food) and a specific one (Groceries). Polish the app around
those two.

## Goals

- Open Home and know within seconds: spent today, left today, how this week went.
- Log an expense to either a general or a specific category.
- A long ready-made category list that is available at any time.

## Non-goals

- Daily budgets per category, or a daily budget that recalculates itself.
- More than two category levels.
- Moving or renaming any category the owner already has.

## What would make this a failure

- Adding a transaction gets slower because the category list is long.
- The same spending is counted twice (in the general and the specific category).
- The daily budget is stored or synced unencrypted.

## Approaches considered

**Daily budget:** a fixed daily amount (chosen: works at once, easy to read); a
share of a monthly amount (helps last the month, but the figure moves daily); no
limit (cannot say when a day went over).

**Categories:** specific inside general, both real (chosen: the only one where
both levels can be logged to and capped); headings only (cannot log to or cap
"Food"); a longer flat list (slow to pick from).

## 1. General and specific categories

- A category can sit inside one general category of the same type. Two levels only.
- **Existing categories stay as they are**, at the top level. Nothing is migrated.
- **Form:** a new "Inside" field: "None (general category)" or a general category.
  Inside a group, the type follows the group. A category that has others inside it
  cannot itself be moved into a group or change type.
- **Picking a category** (transactions, recurring): the phone's own picker, with
  specific ones indented under their general one. Both can be chosen.
- **Caps:** a cap on Food counts Food plus everything inside it. A specific
  category can also have its own cap.
- **Home budgets:** one row per general category with the combined total, and the
  specific ones that have a cap or spending indented beneath it.
- **Donut:** one slice per general category, combined, so nothing counts twice.
- **Deleting a general category** keeps the ones inside it; they move to the top
  level. Its own transactions become uncategorized, as today. The confirmation
  says so.
- **Search and export:** searching "food" also finds Groceries. The CSV gains a
  "Group" column.
- **Icons (my call):** every category shows the same pie icon today, which is hard
  to scan in a long list. Categories get an icon from a small fixed set; specific
  ones use their group's icon unless they have their own.

### Ready-made list

| General | Specific |
|---|---|
| Food | Groceries, Eating out, Coffee & snacks, Food delivery |
| Transport | Commute, Fuel, Ride-hailing, Parking & tolls, Vehicle upkeep |
| Home | Rent, Household supplies, Repairs, Furniture & appliances |
| Bills | Electricity, Water, Internet, Mobile load, Cooking gas, Subscriptions |
| Health | Medicine, Check-ups, Dental & eye care, Fitness |
| Personal care | Clothing, Haircut & grooming, Laundry |
| Education | Tuition, Books & supplies, Courses |
| Family | Children, Family support, Gifts, Pets |
| Fun | Movies & games, Nights out, Travel, Hobbies, Gadgets |
| Money | Savings, Loan payments, Insurance, Bank fees, Taxes |
| Giving | Donations, Church |
| Work (income) | Salary, Overtime & bonus, Freelance |
| Other income | Business, Allowance, Remittance, Gifts received, Interest, Refunds |

- Opened from the first-run setup, and any time from Categories with "Add from list".
- Groups are collapsed. In first-run setup the general ones are ticked and the
  specific ones are not; from Categories nothing is ticked. Ticking a specific one
  ticks its group.
- Anything already present (same name and type) shows as "Added" and is skipped.
  If "Transport" already exists, new specific ones go inside the existing one.

## 2. Daily tracker

A card on Home, under the balance and accounts. It replaces "Spend over time".

```
 Daily tracker                 [ Week | Month ]
 Today
 P320 spent        P180 left of P500
 [ Spent | Received ]          < 14 - 20 Dec >

  P800 |        #
  P500 |- - - - # - - - - - -  daily budget
       |  #     #     #
       |  #  #  #  #  #
       +----------------------
          M  T  W  T  F  S  S
 Spent P2,140 · P428 a day · 1 day over
 -----------------------------------------
 Wed 16 Dec                    P800 · over
   Groceries                   P650
   Commute                     P150
```

- **Spent / Received** is a switch, because a salary on the same scale would
  flatten ordinary days.
- **Week** is the default, Monday to Sunday **(my call)**, with arrows for earlier
  weeks. **Month** follows the month chosen at the top of Home.
- **Tapping a day** shows that day's transactions under the graph. Today is
  selected at first. Previous/next-day arrows do the same, since month bars are
  narrow on a phone.
- **Over budget** is shown by colour and by the word "over", never colour alone.
- The average counts only days that have happened. Transfers are left out.
- **Setting the amount:** "Set a daily budget" on the card; tap the amount to change
  or remove it. Until it is set, the graph works without the line.
- The current amount applies to every day shown, past ones included; earlier
  amounts are not remembered.
- Stored encrypted like category caps, included in backups and sync, and
  re-encrypted when the passphrase changes.
- Screen readers get each day as a button, such as "Wednesday 16 December, 800
  pesos spent, over budget".

## 3. Polish in this round (my call)

- **Transaction rows:** titles are cut off on a phone ("Entertainm...") by the edit
  and delete buttons. Tapping the row opens it; Delete moves inside the form.
- **Wide screens:** line the header title up with the content.
- **Bug found while reading:** deleting a category leaves recurring transactions
  pointing at it, so their later spending goes missing from Home. Deleting will
  clear it there too.

## Constraints

- Works offline; every write goes to the device first. No new dependency.
- Money stays encrypted at rest; sync carries ciphertext only.
- The new category fields are optional, so older backups still restore.
- Contrast, 44px tap targets and light/dark checks hold, except month bars, which
  have the day arrows as the alternative.

## Delivery

Three pull requests, in order: categories, daily tracker, polish.

## Left to the builder

Chart drawing method, exact spacing, the icon set, and how the new fields are named.

## Suggested for later, not in this round

1. Edit a recurring transaction (today it can only be added, paused or deleted).
2. Undo after a delete, instead of only a confirmation.
3. Compare this month with last month, per category.
4. Savings goals with progress.
5. Merge edits from two devices instead of one device winning.
