import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  addAccount, addCategory, addTransaction, listCategories, listTransactions,
} from '../../db/repo';
import { openTab, renderApp, renderUnlocked, resetApp, unlockVault } from '../../test/helpers';

beforeEach(resetApp);

async function openCategoriesTab(user: ReturnType<typeof userEvent.setup>) {
  await openTab(user, 'Categories');
}

describe('CategoriesScreen', () => {
  test('adds an expense category with a monthly cap', async () => {
    const user = userEvent.setup();
    await renderUnlocked();
    await openCategoriesTab(user);

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Name'), 'Food');
    await user.type(screen.getByLabelText('Monthly cap'), '5,000');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Food', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/₱5,000\.00/)).toBeInTheDocument();

    const [category] = await listCategories();
    expect(category).toMatchObject({ name: 'Food', type: 'expense', monthlyCap: 500000 });
  });

  test('an empty cap field means no cap', async () => {
    const user = userEvent.setup();
    await renderUnlocked();
    await openCategoriesTab(user);

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Name'), 'Misc');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Misc', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('No cap')).toBeInTheDocument();
    expect((await listCategories())[0].monthlyCap).toBeNull();
  });

  test('income categories have no cap field', async () => {
    const user = userEvent.setup();
    await renderUnlocked();
    await openCategoriesTab(user);

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Name'), 'Salary');
    await user.click(screen.getByLabelText('Income'));
    expect(screen.queryByLabelText('Monthly cap')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Salary', { selector: 'strong' })).toBeInTheDocument();
    expect((await listCategories())[0]).toMatchObject({ type: 'income', monthlyCap: null });
  });

  test('preset swatches set the category color', async () => {
    const user = userEvent.setup();
    await renderUnlocked();
    await openCategoriesTab(user);

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Name'), 'Bills');
    await user.click(screen.getByRole('button', { name: 'Color option 3' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Bills', { selector: 'strong' });
    expect((await listCategories())[0].color).toBe('#c98500');
  });

  test('edits a category cap', async () => {
    await unlockVault();
    await addCategory({ name: 'Food', type: 'expense', monthlyCap: 500000, color: '#f97316' });
    const user = userEvent.setup();
    await renderApp();
    await openCategoriesTab(user);

    await user.click(await screen.findByRole('button', { name: /^Food/ }));
    const cap = screen.getByLabelText('Monthly cap');
    await user.clear(cap);
    await user.type(cap, '3,000');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/₱3,000\.00/)).toBeInTheDocument();
    expect((await listCategories())[0].monthlyCap).toBe(300000);
  });

  test('deletes a category after confirmation', async () => {
    await unlockVault();
    await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#f97316' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    await renderApp();
    await openCategoriesTab(user);

    await user.click(await screen.findByRole('button', { name: /^Food/ }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/no categories yet/i)).toBeInTheDocument();
    expect(await listCategories()).toHaveLength(0);
  });

  test('puts a specific category inside a general one', async () => {
    await unlockVault();
    const food = await addCategory({ name: 'Food', type: 'expense', monthlyCap: null, color: '#199e70' });
    await addCategory({ name: 'Salary', type: 'income', monthlyCap: null, color: '#3987e5' });
    const user = userEvent.setup();
    await renderApp();
    await openCategoriesTab(user);

    await user.click(await screen.findByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Name'), 'Groceries');
    const inside = screen.getByLabelText('Inside');
    // Only general categories of the same type can hold it.
    expect(within(inside).queryByRole('option', { name: 'Salary' })).not.toBeInTheDocument();
    await user.selectOptions(inside, 'Food');
    await user.click(screen.getByRole('button', { name: 'coffee' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Groceries', { selector: '.cat-name' });
    const added = (await listCategories()).find((c) => c.name === 'Groceries');
    expect(added).toMatchObject({ parentId: food, color: '#199e70', icon: 'coffee' });

    // Food now holds something, so it can't change type or move into a group.
    await user.click(screen.getByRole('button', { name: /^Food/ }));
    expect(screen.getByLabelText('Inside')).toBeDisabled();
    expect(screen.getByLabelText('Income')).toBeDisabled();
  });

  const plain = { type: 'expense', monthlyCap: null, color: '#199e70' } as const;

  test('adds a category inside a group from its plus button', async () => {
    await unlockVault();
    const food = await addCategory({ ...plain, name: 'Food' });
    const user = userEvent.setup();
    await renderApp();
    await openCategoriesTab(user);
    await user.click(await screen.findByRole('button', { name: 'Add a category inside Food' }));
    await user.type(screen.getByLabelText('Name'), 'Samgyup');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const inside = await screen.findByRole('list', { name: 'Inside Food' });
    expect(within(inside).getByText('Samgyup')).toBeInTheDocument();
    expect((await listCategories())[1]).toMatchObject({ parentId: food, color: '#199e70' });
  });

  test('deleting says what it costs, and declining keeps everything', async () => {
    await unlockVault();
    const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
    const food = await addCategory({ ...plain, name: 'Food', monthlyCap: 500000 });
    await addCategory({ ...plain, name: 'Groceries', parentId: food });
    await addTransaction({ date: '2026-07-01', accountId: acct, amount: -100, categoryId: food });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    await renderApp();
    await openCategoriesTab(user);
    await user.click(await screen.findByRole('button', { name: /^Food/ }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0][0]).toBe(
      'Remove Food?\n1 transaction stays but becomes uncategorized.\nIts monthly cap goes too.\nGroceries stays, on its own.',
    );
    expect(await listCategories()).toHaveLength(2);
  });

  describe('choosing from the list', () => {
    async function openList(user: ReturnType<typeof userEvent.setup>) {
      await renderApp();
      await openCategoriesTab(user);
      await user.click(await screen.findByRole('button', { name: 'Choose from list' }));
    }
    const box = (name: string | RegExp) => screen.getByRole('checkbox', { name });
    const expand = (name: string) =>
      screen.getByRole('button', { name: `Specific categories in ${name}` });

    test('adds general and specific ones', async () => {
      await unlockVault();
      await addCategory({ ...plain, name: 'Transport' });
      const user = userEvent.setup();
      await openList(user);
      expect(screen.getByRole('button', { name: 'No changes' })).toBeDisabled();
      expect(box(/^Transport/)).toBeChecked();

      // Ticking a specific one brings its group along; unticking the group drops both.
      await user.click(expand('Food'));
      await user.click(box('Groceries'));
      expect(box(/^Food\s*\d/)).toBeChecked();
      await user.click(box(/^Food\s*\d/));
      expect(box('Groceries')).not.toBeChecked();
      await user.click(box('Groceries'));
      await user.click(expand('Transport'));
      await user.click(box('Fuel'));
      await user.click(screen.getByRole('button', { name: 'Add 3' }));

      await screen.findByText('Fuel', { selector: '.cat-name' });
      const all = await listCategories();
      const id = (name: string) => all.find((c) => c.name === name)!.id;
      expect(all).toHaveLength(4);
      expect(all.find((c) => c.name === 'Fuel')!.parentId).toBe(id('Transport'));
      expect(all.find((c) => c.name === 'Groceries')!.parentId).toBe(id('Food'));
    });

    test('unticking one you have removes it, and can add another in one go', async () => {
      await unlockVault();
      const acct = await addAccount({ name: 'W', type: 'cash', startingBalance: 0 });
      const food = await addCategory({ ...plain, name: 'Food' });
      const groceries = await addCategory({ ...plain, name: 'Groceries', parentId: food });
      await addTransaction({ date: '2026-07-01', accountId: acct, amount: -100, categoryId: groceries });
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const user = userEvent.setup();
      await openList(user);
      await user.click(expand('Food'));
      await user.click(box('Groceries'));
      await user.click(box('Eating out'));

      // Declining leaves both the data and the ticks alone.
      await user.click(screen.getByRole('button', { name: 'Add 1, remove 1' }));
      await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
      expect(await listCategories()).toHaveLength(2);
      expect(box('Groceries')).not.toBeChecked();

      confirm.mockReturnValue(true);
      await user.click(screen.getByRole('button', { name: 'Add 1, remove 1' }));
      expect(await screen.findByText('Added 1, removed 1')).toBeInTheDocument();
      expect((await listCategories()).map((c) => c.name)).toEqual(['Eating out', 'Food']);
      // The transaction itself is never deleted.
      expect(await listTransactions()).toMatchObject([{ amount: -100, categoryId: null }]);
    });

    test('unticking a group takes what is inside it, not the same name kept elsewhere', async () => {
      await unlockVault();
      const food = await addCategory({ ...plain, name: 'Food' });
      await addCategory({ ...plain, name: 'Eating out', parentId: food });
      await addCategory({ ...plain, name: 'Samgyup', parentId: food }); // their own
      await addCategory({ ...plain, name: 'Groceries' }); // on its own
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const user = userEvent.setup();
      await openList(user);
      await user.click(box(/^Food\s*\d/));
      await user.click(screen.getByRole('button', { name: 'Remove 2' }));
      await screen.findByText('Removed 2');
      expect(await listCategories()).toMatchObject([
        { name: 'Groceries', parentId: null },
        { name: 'Samgyup', parentId: null },
      ]);
    });
  });
});
