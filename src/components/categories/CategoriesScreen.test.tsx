import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { addCategory, listCategories } from '../../db/repo';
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

    await user.click(await screen.findByRole('button', { name: 'Edit Food' }));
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

    await user.click(await screen.findByRole('button', { name: 'Delete Food' }));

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

    await screen.findByText('Groceries', { selector: 'strong' });
    const added = (await listCategories()).find((c) => c.name === 'Groceries');
    expect(added).toMatchObject({ parentId: food, color: '#199e70', icon: 'coffee' });

    // Food now holds something, so it can't change type or move into a group.
    await user.click(screen.getByRole('button', { name: 'Edit Food' }));
    expect(screen.getByLabelText('Inside')).toBeDisabled();
    expect(screen.getByLabelText('Income')).toBeDisabled();
  });

  test('adds specific categories from the list at any time', async () => {
    await unlockVault();
    await addCategory({ name: 'Transport', type: 'expense', monthlyCap: null, color: '#199e70' });
    const user = userEvent.setup();
    await renderApp();
    await openCategoriesTab(user);

    await user.click(await screen.findByRole('button', { name: 'Add from list' }));
    expect(screen.getByRole('button', { name: 'Add selected (0)' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Transport/ })).toBeDisabled();

    // Ticking a specific one brings its group along; unticking the group drops both.
    await user.click(screen.getByRole('button', { name: 'Specific categories in Food' }));
    await user.click(screen.getByRole('checkbox', { name: 'Groceries' }));
    expect(screen.getByRole('checkbox', { name: /^Food\s*Expense/ })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /^Food\s*Expense/ }));
    expect(screen.getByRole('checkbox', { name: 'Groceries' })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Groceries' }));

    await user.click(screen.getByRole('button', { name: 'Specific categories in Transport' }));
    await user.click(screen.getByRole('checkbox', { name: 'Fuel' }));
    await user.click(screen.getByRole('button', { name: 'Add selected (3)' }));

    await screen.findByText('Fuel', { selector: 'strong' });
    const all = await listCategories();
    const id = (name: string) => all.find((c) => c.name === name)!.id;
    expect(all).toHaveLength(4);
    expect(all.find((c) => c.name === 'Fuel')!.parentId).toBe(id('Transport'));
    expect(all.find((c) => c.name === 'Groceries')!.parentId).toBe(id('Food'));
  });
});
