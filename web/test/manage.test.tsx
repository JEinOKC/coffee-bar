import { screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { backend } from './harness';

describe('shelf', () => {
  it('flags what needs restocking and hides drinks when something runs out', async () => {
    const b = backend();
    await b.open('barista', '/shelf');
    const restock = await screen.findByRole('region', { name: 'Needs restocking' });
    // Fixtures: drip maker and whole milk out, ground coffee and vanilla low.
    expect(within(restock).getByText('4 need restocking')).toBeTruthy();
    expect(within(restock).getByText('Drip coffee maker')).toBeTruthy();

    const beans = screen.getByRole('group', { name: 'Espresso beans level' });
    await userEvent.click(within(beans).getByRole('button', { name: 'Out' }));
    await waitFor(async () => expect((await b.store.listShelf()).find((i) => i.itemId === 'beans')?.level).toBe('out'));
    // The drip maker already hid drip coffee; now the beans hide the latte too.
    await waitFor(() => expect(screen.getAllByText('Hides 1 drink')).toHaveLength(2));
    cleanup();

    await b.open('both', '/menu');
    expect(await screen.findByText('Nothing can be made right now. A barista can restock the shelf.')).toBeTruthy();
  });

  it('switches a machine back on and adds a supply', async () => {
    const b = backend();
    await b.open('barista', '/shelf');
    const drip = await screen.findByRole('group', { name: 'Drip coffee maker state' });
    await userEvent.click(within(drip).getByRole('button', { name: 'Working' }));
    await waitFor(async () => expect((await b.store.listShelf()).find((i) => i.itemId === 'drip-maker')?.state).toBe('working'));

    const add = screen.getByRole('form', { name: 'Add to the shelf' });
    await userEvent.type(within(add).getByLabelText('Name'), 'Caramel syrup');
    await userEvent.type(within(add).getByLabelText('Group'), 'Syrup');
    await userEvent.click(within(add).getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Caramel syrup')).toBeTruthy();
  });

  it('says which drinks still use an item it was asked to remove', async () => {
    const b = backend();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await b.open('barista', '/shelf');
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Oat milk' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Drinks still use this item: Vanilla oat latte/);
  });
});

describe('drinks', () => {
  it('lists every drink with why it is off the menu', async () => {
    const b = backend();
    await b.open('barista', '/drinks');
    expect(await screen.findByText('Off the menu: Drip coffee maker out')).toBeTruthy();
    expect(screen.getByText('On the menu')).toBeTruthy();
  });

  it('designs a new drink that then shows on the menu', async () => {
    const b = backend();
    await b.open('both', '/drinks/new');
    await userEvent.type(await screen.findByLabelText('Name'), 'Cortado');
    await userEvent.click(screen.getByRole('button', { name: 'Espresso machine' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add an ingredient' }));
    await userEvent.selectOptions(screen.getByLabelText('Ingredient 1'), 'beans');
    await userEvent.type(screen.getByLabelText('Amount for ingredient 1'), '18');
    await userEvent.type(screen.getByLabelText('Units for ingredient 1'), 'g');
    await userEvent.type(screen.getByLabelText('Step 1'), 'Pull a double shot.');
    await userEvent.type(screen.getByLabelText('Timer seconds for step 1'), '28');
    await userEvent.click(screen.getByRole('button', { name: 'Add a step' }));
    await userEvent.type(screen.getByLabelText('Step 2'), 'Add an equal amount of steamed milk.');
    await userEvent.click(screen.getByRole('button', { name: 'Add a choice' }));
    await userEvent.type(screen.getByLabelText('Choice 1 name'), 'milk');
    await userEvent.type(screen.getByLabelText('Option 1 of choice 1'), 'Oat');
    await userEvent.selectOptions(screen.getByLabelText('Shelf item for option 1 of choice 1'), 'oat');
    await userEvent.click(screen.getByRole('button', { name: 'Save to the menu' }));

    await waitFor(() => expect(window.location.hash).toBe('#/drinks'));
    const saved = [...b.store.drinks.values()].find((d) => d.name === 'Cortado')!;
    expect(saved.steps).toEqual([{ action: 'Pull a double shot.', timerSeconds: 28 }, { action: 'Add an equal amount of steamed milk.' }]);
    expect(saved.needs.sort()).toEqual(['beans', 'espresso-machine']);
    expect(saved.choices).toEqual([{ group: 'milk', options: [{ label: 'Oat', itemId: 'oat' }] }]);
    cleanup();

    await b.open('both', '/menu');
    expect(await screen.findByRole('button', { name: /Cortado/ })).toBeTruthy();
  });

  it('edits a drink and shows what the API refuses', async () => {
    const b = backend();
    await b.open('barista', '/drinks/latte/edit');
    const name = (await screen.findByLabelText('Name')) as HTMLInputElement;
    expect(name.value).toBe('Vanilla oat latte');
    await userEvent.clear(name);
    await userEvent.type(name, 'Drip coffee');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already a drink called Drip coffee/);
    await userEvent.clear(name);
    await userEvent.type(name, 'Oat latte');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(b.store.drinks.get('latte')?.name).toBe('Oat latte'));
    // Choices kept, including the option that is out of stock right now.
    expect(b.store.drinks.get('latte')?.choices[0].options.map((o) => o.label)).toEqual(['Whole', 'Oat']);
  });

  it('copies a drink to start a variation', async () => {
    const b = backend();
    await b.open('barista', '/drinks');
    await userEvent.click(await screen.findByRole('button', { name: 'Copy Vanilla oat latte' }));
    expect(((await screen.findByLabelText('Name')) as HTMLInputElement).value).toBe('Vanilla oat latte copy');
  });
});

describe('people', () => {
  it('adds a person with roles and keeps at least one barista', async () => {
    const b = backend();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await b.open('barista', '/people');
    const add = await screen.findByRole('form', { name: 'Add a person' });
    await userEvent.type(within(add).getByLabelText('Email'), 'new@example.com');
    await userEvent.type(within(add).getByLabelText('Name'), 'New Person');
    await userEvent.click(within(add).getByRole('button', { name: 'Barista' }));
    await userEvent.click(within(add).getByRole('button', { name: 'Add' }));
    await screen.findByText('new@example.com');
    expect((await b.store.getPerson('new@example.com'))?.roles).toEqual(['barista', 'guest']);

    // Take the barista role away from everyone but one, then try the last.
    for (const email of ['barista2@example.com', 'both@example.com', 'new@example.com']) {
      await userEvent.click(screen.getByRole('button', { name: `Remove ${(await b.store.getPerson(email))!.name}` }));
      await waitFor(async () => expect(await b.store.getPerson(email)).toBeUndefined());
    }
    await userEvent.click(screen.getByRole('button', { name: 'Remove Barista One' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/needs at least one barista/);
  });

  it('changes someone’s roles', async () => {
    const b = backend();
    await b.open('barista', '/people');
    const roles = await screen.findByRole('group', { name: 'Roles for Guest One' });
    await userEvent.click(within(roles).getByRole('button', { name: 'Barista' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Guest One' }));
    await waitFor(async () => expect((await b.store.getPerson('guest@example.com'))?.roles).toEqual(['barista', 'guest']));
  });
});
